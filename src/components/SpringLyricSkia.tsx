/* eslint-disable react-native/no-inline-styles */
import React, {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  GestureResponderEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  View,
} from "react-native";
// No direct Skia package imports in this file (not even type-only): the
// module is loaded at runtime by `loadSkia()` (v3 `react-native-skia`
// first, then v2 `@shopify/react-native-skia`), and the few types needed
// below are derived from that module type so v3-only apps typecheck.
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import {
  LrcLine,
  AUTO_SCROLL_AFTER_USER_SCROLL,
  KaraokeMode,
  calcKaraokePercentage,
} from "../constant";
import useCurrentIndex from "./useCurrentIndex";
import { DefaultLineRenderer } from "./LrcLine";
import SpringLyricReanimated from "./SpringLyricReanimated";
import type {
  SpringLyricProps as Props,
  SpringLyricRef,
} from "./SpringLyricProps";
import { getPosYSpringConfig, getStaggerDelayMs } from "../util/spring";
import { loadSkia, type SkiaModule } from "../util/skia";

type SkiaApi = NonNullable<SkiaModule>;
type SkiaParagraphBuilder = ReturnType<
  SkiaApi["Skia"]["ParagraphBuilder"]["Make"]
>;
type SkParagraph = ReturnType<SkiaParagraphBuilder["build"]>;
type SkPaint = ReturnType<SkiaApi["Skia"]["Paint"]>;
type SkiaFontWeight = NonNullable<
  Parameters<SkiaParagraphBuilder["pushStyle"]>[0]["fontStyle"]
>["weight"];
type SkiaTileMode = Parameters<
  SkiaApi["Skia"]["Shader"]["MakeLinearGradient"]
>[4];

interface BuiltParagraph {
  paragraph: SkParagraph;
  height: number;
  /** Advance width of the longest laid-out line, including trailing whitespace. */
  width: number;
  lineCount: number;
}

interface ParagraphStyleOptions {
  fontSize: number;
  /** Target row height; enforced via a strut so `getHeight()` is exact. */
  rowHeight: number;
  align: "left" | "center" | "right";
  color: string;
  fontFamily?: string;
  fontWeight?: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

const getLineText = (lrcLine: LrcLine): string =>
  lrcLine.karaokeLines
    ? lrcLine.karaokeLines.map((k) => k.content).join("")
    : lrcLine.content;

function createLaidOutParagraph(
  skia: SkiaApi,
  text: string,
  opts: ParagraphStyleOptions,
  layoutWidth: number,
  foregroundPaint?: SkPaint,
): SkParagraph {
  const textAlign =
    opts.align === "left"
      ? (skia.TextAlign?.Left ?? 0)
      : opts.align === "right"
        ? (skia.TextAlign?.Right ?? 1)
        : (skia.TextAlign?.Center ?? 2);

  const paragraphStyle = {
    textAlign,
    // Force every line to exactly `rowHeight` tall. Without a strut the
    // paragraph height is font-metric based (~1.35em) and does not match
    // the `lineHeight`/`activeLineHeight` slot model, so wrapped lines
    // overlap the following line.
    strutStyle: {
      strutEnabled: true,
      fontSize: opts.fontSize,
      heightMultiplier: opts.rowHeight / opts.fontSize,
      forceStrutHeight: true,
    },
    textStyle: {
      color: skia.Skia.Color(opts.color),
      fontSize: opts.fontSize,
      ...(opts.fontFamily ? { fontFamilies: [opts.fontFamily] } : {}),
      // Only force a font style when the caller asked for one; otherwise
      // the paragraph uses the platform default face/weight untouched.
      ...(opts.fontWeight != null
        ? { fontStyle: { weight: opts.fontWeight as SkiaFontWeight } }
        : {}),
    },
  };

  const builder = skia.Skia.ParagraphBuilder.Make(paragraphStyle);
  if (foregroundPaint) {
    builder.pushStyle(paragraphStyle.textStyle, foregroundPaint);
  } else {
    builder.pushStyle(paragraphStyle.textStyle);
  }
  builder.addText(text);
  const paragraph = builder.build();
  paragraph.layout(layoutWidth);
  return paragraph;
}

const spaceAdvanceCache = new Map<string, number>();

/**
 * Advance width of a single space for the given font options, measured
 * from probe paragraphs ("a a" vs "aa") and cached per font key. Needed
 * because `getLongestLine()` excludes trailing whitespace.
 */
function measureSpaceAdvance(
  skia: SkiaApi,
  opts: ParagraphStyleOptions,
): number {
  const key = `${opts.fontSize}|${opts.fontFamily ?? ""}|${opts.fontWeight ?? 400}`;
  const cached = spaceAdvanceCache.get(key);
  if (cached !== undefined) return cached;

  let advance = 0;
  try {
    const probeOpts = { ...opts, align: "left" as const };
    const withSpace = createLaidOutParagraph(skia, "a a", probeOpts, 10000);
    const withoutSpace = createLaidOutParagraph(skia, "aa", probeOpts, 10000);
    advance = Math.max(0, withSpace.getLongestLine() - withoutSpace.getLongestLine());
  } catch {
    advance = 0;
  }
  spaceAdvanceCache.set(key, advance);
  return advance;
}

function buildParagraph(
  skia: SkiaApi,
  text: string,
  opts: ParagraphStyleOptions,
  layoutWidth: number,
  foregroundPaint?: SkPaint,
): BuiltParagraph {
  const paragraph = createLaidOutParagraph(
    skia,
    text,
    opts,
    layoutWidth,
    foregroundPaint,
  );

  const height = paragraph.getHeight();

  let lineCount = 1;
  try {
    lineCount = paragraph.getLineMetrics().length;
  } catch {
    lineCount = 0;
  }
  if (!lineCount || lineCount < 1) {
    // Fall back to the strut-derived height (exactly lines * rowHeight).
    lineCount = Math.max(1, Math.round(height / opts.rowHeight) || 1);
  }

  // Advance width. `getLongestLine()` excludes trailing whitespace, which
  // would collapse the gap after karaoke words like "We " (YRC/KRC put
  // the space at the end of the preceding segment). For single-line
  // paragraphs `getMaxIntrinsicWidth()` includes it; for wrapped ones we
  // add the final line's trailing spaces back via a measured space width.
  let width = paragraph.getLongestLine();
  if (lineCount <= 1) {
    try {
      width = Math.max(width, paragraph.getMaxIntrinsicWidth());
    } catch {
      // keep longestLine
    }
  } else {
    const trailingSpaces = text.match(/ +$/)?.[0].length ?? 0;
    if (trailingSpaces > 0) {
      width += trailingSpaces * measureSpaceAdvance(skia, opts);
    }
  }

  return {
    paragraph,
    height,
    width,
    lineCount,
  };
}

/**
 * Foreground paint for a karaoke sweep: a linear gradient in
 * paragraph-local coordinates along the text extent `[startX, endX]`.
 * The sung region is the on color, the unsung region the off color,
 * and around the progress edge there is a wide blend band topped with
 * a bright highlight (the on color lightened toward white) so the
 * sweep reads as a glowing comet edge rather than a hard switch.
 * Passed to `pushStyle` as the foreground paint, which is the paint
 * paragraphs actually use (a shader child on the paragraph node or a
 * paragraph used as a Mask does not take effect).
 *
 * `band` is the half-width of the blend/highlight zone as a fraction
 * of the text extent; increase it for a softer, wider sweep. The band
 * and highlight fade out as progress approaches 0 or 1, so the sweep
 * is fully solid off before the line starts and fully solid on once
 * the last word has finished (no lingering gradient on the tail).
 */
function makeKaraokeGradientPaint(
  skia: SkiaApi,
  startX: number,
  endX: number,
  progress: number,
  karaokeOnColor: string,
  karaokeOffColor: string,
  band = 0.22,
): SkPaint {
  const p = clamp01(progress);
  const paint = skia.Skia.Paint();
  paint.setAntiAlias(true);
  const tileMode = ((skia.TileMode as unknown as Record<string, number> | undefined)
    ?.Clamp ?? 0) as SkiaTileMode;

  // Fade the band/highlight to nothing at both ends: at p=0 the stops
  // collapse so everything past the origin is off-color, and at p=1
  // everything before the end is on-color (fully solid either way,
  // with no pop — the glow ramps in/out over one band width).
  const fade = band > 0 ? clamp01(Math.min(p, 1 - p) / band) : 1;
  const b = band * fade;

  const on = skia.Skia.Color(karaokeOnColor);
  // Lighten the on color toward white for the leading-edge highlight.
  // If the on color is already near-white the highlight collapses to
  // the on color and only the wide blend band remains visible.
  const highlightAmount = 0.55 * fade;
  const highlight = Float32Array.of(
    on[0] + (1 - on[0]) * highlightAmount,
    on[1] + (1 - on[1]) * highlightAmount,
    on[2] + (1 - on[2]) * highlightAmount,
    on[3] ?? 1,
  );

  paint.setShader(
    skia.Skia.Shader.MakeLinearGradient(
      { x: startX, y: 0 },
      { x: endX, y: 0 },
      [
        on,
        on,
        highlight,
        skia.Skia.Color(karaokeOffColor),
        skia.Skia.Color(karaokeOffColor),
      ],
      [0, clamp01(p - b), p, clamp01(p + b), 1],
      tileMode,
    ),
  );
  return paint;
}

/** Whole-line progress for fake karaoke, mirroring `FakeKLrcLine`. */
const fakeKaraokeProgress = (
  currentTime: number,
  lrcLine: LrcLine,
): number => {
  if (!lrcLine.duration) return 1;
  return clamp01((currentTime - lrcLine.millisecond) / lrcLine.duration);
};

let warnedCustomLineRenderer = false;

/**
 * One karaoke word of a real-karaoke line. The gradient is line-wide:
 * every word in a row uses the same edge position (`rowProgress` over
 * the row extent), with the shader offset into row coordinates
 * (`gradientOffsetX`/`gradientExtent`), so a single highlight band
 * travels across the whole row instead of restarting per word. The
 * paragraph is rebuilt only when the quantized edge step changes
 * (64 steps per row), so steady-state playback does not rebuild
 * paragraphs every tick.
 *
 * The paragraph sits at the origin of a translated group and is
 * rendered at its layout width (`layoutWidth`), never at the word's
 * measured width: the Paragraph node re-lays-out at its `width` prop,
 * and a narrower width would re-wrap tall words.
 */
const SkiaKaraokeWord = ({
  skia,
  karaokeLine,
  width,
  gradientOffsetX,
  gradientExtent,
  rowProgress,
  layoutWidth,
  x,
  y,
  karaokeOnColor,
  karaokeOffColor,
  fontSize,
  rowHeight,
  fontFamily,
  fontWeight,
}: {
  skia: SkiaApi;
  karaokeLine: NonNullable<LrcLine["karaokeLines"]>[number];
  /** Measured word advance. */
  width: number;
  /** Word's offset within its visual row (gradient mapping). */
  gradientOffsetX: number;
  /** Visual row width the gradient spans. */
  gradientExtent: number;
  /** Shared row progress (0-1); the single gradient edge position. */
  rowProgress: number;
  /** Width the paragraph was laid out at; must be passed back as-is. */
  layoutWidth: number;
  x: number;
  y: number;
  karaokeOnColor: string;
  karaokeOffColor: string;
  fontSize: number;
  rowHeight: number;
  fontFamily?: string;
  fontWeight?: number;
}) => {
  const { Group, Paragraph } = skia;

  // Single line-wide edge: same fraction for every word in the row.
  const extent = Math.max(1, gradientExtent);
  const quantized = Math.round(clamp01(rowProgress) * 64) / 64;

  const built = useMemo(
    () =>
      buildParagraph(
        skia,
        karaokeLine.content,
        {
          fontSize,
          rowHeight,
          align: "left",
          // Replaced by the foreground gradient shader at paint time.
          color: karaokeOffColor,
          fontFamily,
          fontWeight,
        },
        layoutWidth,
        makeKaraokeGradientPaint(
          skia,
          -gradientOffsetX,
          extent - gradientOffsetX,
          quantized,
          karaokeOnColor,
          karaokeOffColor,
          0.08,
        ),
      ),
    [
      skia,
      karaokeLine,
      layoutWidth,
      fontSize,
      rowHeight,
      fontFamily,
      fontWeight,
      width,
      gradientOffsetX,
      extent,
      quantized,
      karaokeOnColor,
      karaokeOffColor,
    ],
  );

  return (
    <Group transform={[{ translateX: x }, { translateY: y }]}>
      <Paragraph paragraph={built.paragraph} x={0} y={0} width={layoutWidth} />
    </Group>
  );
};

interface SkiaSpringLineProps {
  skia: SkiaApi;
  index: number;
  lrcLine: LrcLine;
  targetY: number;
  slotH: number;
  currentIndex: number;
  isSeeking: boolean;
  motionKey: string;
  snapKey: string;
  springConfig: { mass: number; damping: number; stiffness: number };
  width: number;
  contentWidth: number;
  padH: number;
  align: "left" | "center" | "right";
  fontFamily?: string;
  fontWeight?: number;
  activeFontSize: number;
  fontSize: number;
  lineHeight: number;
  currentTime: number;
  karaokeMode: KaraokeMode;
  karaokeOnColor: string;
  karaokeOffColor: string;
  inactivePara: BuiltParagraph | null;
}

const SkiaSpringLine = ({
  skia,
  index,
  lrcLine,
  targetY,
  slotH,
  currentIndex,
  isSeeking,
  motionKey,
  snapKey,
  springConfig,
  width,
  contentWidth,
  padH,
  align,
  fontFamily,
  fontWeight,
  activeFontSize,
  fontSize,
  lineHeight,
  currentTime,
  karaokeMode,
  karaokeOnColor,
  karaokeOffColor,
  inactivePara,
}: SkiaSpringLineProps) => {
  const { Group, Paragraph } = skia;
  const isActive = index === currentIndex;

  const hasKaraoke = (lrcLine.karaokeLines?.length ?? 0) > 0;
  const useRealKaraoke =
    isActive &&
    hasKaraoke &&
    (karaokeMode === KaraokeMode.OnlyRealKaraoke ||
      karaokeMode === KaraokeMode.Karaoke);
  const useFakeKaraoke =
    isActive &&
    !useRealKaraoke &&
    (karaokeMode === KaraokeMode.FakeKaraoke ||
      karaokeMode === KaraokeMode.Karaoke);

  // ---- per-line spring (mirrors `SpringLine` in the Reanimated impl) ----
  const y = useSharedValue(targetY);
  const initialized = useRef(false);
  const lastMotionKey = useRef(motionKey);
  const lastSnapKey = useRef(snapKey);

  useEffect(() => {
    const snapChanged = lastSnapKey.current !== snapKey;
    const motionChanged = lastMotionKey.current !== motionKey;
    const shouldSnap =
      !initialized.current || isSeeking || (snapChanged && !motionChanged);

    if (shouldSnap) {
      y.value = targetY;
    } else if (motionChanged) {
      const delay = getStaggerDelayMs(index, Math.max(0, currentIndex), 50);
      const anim = withSpring(targetY, {
        mass: springConfig.mass,
        damping: springConfig.damping,
        stiffness: springConfig.stiffness,
      });
      y.value = delay > 0 ? withDelay(delay, anim) : anim;
    } else if (y.value !== targetY) {
      y.value = targetY;
    }

    lastMotionKey.current = motionKey;
    lastSnapKey.current = snapKey;
    initialized.current = true;
  }, [
    targetY,
    motionKey,
    snapKey,
    isSeeking,
    springConfig.mass,
    springConfig.damping,
    springConfig.stiffness,
    currentIndex,
    index,
    y,
  ]);

  const distance = Math.abs(index - Math.max(0, currentIndex));
  const targetOpacity = isActive
    ? 1
    : distance === 1
      ? 0.55
      : distance === 2
        ? 0.35
        : 0.2;
  // Active size is applied as a scale transform over the inactive layout
  // (like the Reanimated impl), so the active line never re-wraps when
  // the larger active font would not fit on one line, and its shaping
  // (face/weight) is identical to the inactive lines.
  const targetScale = isActive
    ? fontSize > 0
      ? activeFontSize / fontSize
      : 1
    : 0.97;
  const scale = useSharedValue(targetScale);
  const opacity = useSharedValue(targetOpacity);

  useEffect(() => {
    scale.value = withSpring(targetScale, {
      mass: 1,
      damping: 20,
      stiffness: 180,
    });
    opacity.value = withTiming(targetOpacity, { duration: 220 });
  }, [targetScale, targetOpacity, scale, opacity]);

  const transform = useDerivedValue(() => [
    { translateY: y.value },
    { scale: scale.value },
  ]);

  // ---- line content ----
  const activePara = useMemo(
    () =>
      isActive && !useRealKaraoke && !useFakeKaraoke && contentWidth > 0
        ? buildParagraph(
            skia,
            getLineText(lrcLine),
            {
              fontSize,
              rowHeight: lineHeight,
              align,
              color: karaokeOnColor,
              fontFamily,
              fontWeight,
            },
            contentWidth,
          )
        : null,
    [
      isActive,
      useRealKaraoke,
      useFakeKaraoke,
      contentWidth,
      lrcLine,
      skia,
      fontSize,
      lineHeight,
      align,
      fontFamily,
      fontWeight,
      karaokeOnColor,
    ],
  );

  const fakePara = useMemo(
    () =>
      useFakeKaraoke && contentWidth > 0
        ? buildParagraph(
            skia,
            getLineText(lrcLine),
            {
              fontSize,
              rowHeight: lineHeight,
              align,
              color: karaokeOffColor,
              fontFamily,
              fontWeight,
            },
            contentWidth,
          )
        : null,
    [
      useFakeKaraoke,
      align,
      contentWidth,
      lrcLine,
      skia,
      fontSize,
      lineHeight,
      fontFamily,
      fontWeight,
      karaokeOffColor,
    ],
  );

  const fakeQuantized =
    Math.round(clamp01(fakeKaraokeProgress(currentTime, lrcLine)) * 64) / 64;

  const fakeExtentW = fakePara
    ? fakePara.lineCount <= 1
      ? fakePara.width
      : contentWidth
    : 0;
  const fakeStartX =
    align === "center"
      ? Math.max(0, (contentWidth - fakeExtentW) / 2)
      : align === "right"
        ? Math.max(0, contentWidth - fakeExtentW)
        : 0;

  const fakeGradientPara = useMemo(
    () =>
      useFakeKaraoke && fakePara && contentWidth > 0
        ? buildParagraph(
            skia,
            getLineText(lrcLine),
            {
              fontSize,
              rowHeight: lineHeight,
              align,
              color: karaokeOffColor,
              fontFamily,
              fontWeight,
            },
            contentWidth,
            makeKaraokeGradientPaint(
              skia,
              fakeStartX,
              fakeStartX + Math.max(1, fakeExtentW),
              fakeQuantized,
              karaokeOnColor,
              karaokeOffColor,
              0.08,
            ),
          )
        : null,
    [
      useFakeKaraoke,
      fakePara,
      contentWidth,
      lrcLine,
      skia,
      fontSize,
      lineHeight,
      align,
      fontFamily,
      fontWeight,
      karaokeOffColor,
      fakeStartX,
      fakeExtentW,
      fakeQuantized,
      karaokeOnColor,
    ],
  );

  const realWords = useMemo(() => {
    if (!useRealKaraoke || !lrcLine.karaokeLines || contentWidth <= 0) {
      return null;
    }
    const built = lrcLine.karaokeLines.map((karaokeLine) => ({
      karaokeLine,
      ...buildParagraph(
        skia,
        karaokeLine.content,
        {
          fontSize,
          rowHeight: lineHeight,
          align: "left",
          color: karaokeOffColor,
          fontFamily,
          fontWeight,
        },
        contentWidth,
      ),
    }));

    // Flow layout: group words into rows, then offset each row by alignment.
    const rows: { items: typeof built; width: number; height: number }[] = [];
    let rowItems: typeof built = [];
    let rowWidth = 0;
    let rowHeight = 0;
    for (const word of built) {
      if (rowItems.length > 0 && rowWidth + word.width > contentWidth) {
        rows.push({ items: rowItems, width: rowWidth, height: rowHeight });
        rowItems = [];
        rowWidth = 0;
        rowHeight = 0;
      }
      rowItems.push(word);
      rowWidth += word.width;
      rowHeight = Math.max(rowHeight, word.height);
    }
    if (rowItems.length > 0) {
      rows.push({ items: rowItems, width: rowWidth, height: rowHeight });
    }

    const words: {
      built: (typeof built)[number];
      x: number;
      y: number;
      /** Offset within the visual row (for the line-wide gradient). */
      relX: number;
      /** Visual row width (gradient extent). */
      rowWidth: number;
      rowIndex: number;
    }[] = [];
    let rowY = 0;
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
      const row = rows[rowIndex];
      const startX =
        align === "center"
          ? Math.max(0, (contentWidth - row.width) / 2)
          : align === "right"
            ? Math.max(0, contentWidth - row.width)
            : 0;
      let x = startX;
      for (const word of row.items) {
        words.push({ built: word, x, y: rowY, relX: x - startX, rowWidth: row.width, rowIndex });
        x += word.width;
      }
      rowY += row.height;
    }

    return { words, totalHeight: rowY };
  }, [
    useRealKaraoke,
    lrcLine,
    contentWidth,
    skia,
    fontSize,
    lineHeight,
    fontFamily,
    fontWeight,
    karaokeOffColor,
    align,
  ]);

  // Line-wide gradient progress per visual row: duration-weighted
  // elapsed time of the row's words, shared by every word in the row
  // so there is a single traveling edge instead of per-word fills.
  const rowProgresses: number[] = [];
  if (useRealKaraoke && realWords) {
    const rowTimes = new Map<
      number,
      { elapsed: number; total: number; lastEnd: number }
    >();
    for (const { built, rowIndex } of realWords.words) {
      const w = built.karaokeLine;
      const entry = rowTimes.get(rowIndex) ?? {
        elapsed: 0,
        total: 0,
        lastEnd: 0,
      };
      const dur = Math.max(0, w.duration);
      entry.total += dur;
      entry.elapsed +=
        clamp01(calcKaraokePercentage(currentTime, w) / 100) * dur;
      entry.lastEnd = w.start + dur;
      rowTimes.set(rowIndex, entry);
    }
    for (const [rowIndex, t] of rowTimes) {
      rowProgresses[rowIndex] =
        t.total > 0
          ? clamp01(t.elapsed / t.total)
          : currentTime >= t.lastEnd
            ? 1
            : 0;
    }
  }

  const standardPara = isActive ? activePara : inactivePara;

  let content: React.ReactNode = null;
  if (useRealKaraoke && realWords) {
    const yOff = (slotH - realWords.totalHeight) / 2;
    content = realWords.words.map(
      ({ built, x, y: wordY, relX, rowWidth, rowIndex }, wi) => (
      <SkiaKaraokeWord
        key={`${lrcLine.id}.word.${wi}`}
        skia={skia}
        width={built.width}
        gradientOffsetX={relX}
        gradientExtent={rowWidth}
        rowProgress={rowProgresses[rowIndex] ?? 0}
        layoutWidth={contentWidth}
        x={padH + x}
        y={yOff + wordY}
        karaokeLine={built.karaokeLine}
        karaokeOnColor={karaokeOnColor}
        karaokeOffColor={karaokeOffColor}
        fontSize={fontSize}
        rowHeight={lineHeight}
        fontFamily={fontFamily}
        fontWeight={fontWeight}
      />
      ),
    );
  } else if (useFakeKaraoke && fakeGradientPara) {
    const yOff = (slotH - fakeGradientPara.height) / 2;
    content = (
      <Group transform={[{ translateX: padH }, { translateY: yOff }]}>
        <Paragraph
          paragraph={fakeGradientPara.paragraph}
          x={0}
          y={0}
          width={contentWidth}
        />
      </Group>
    );
  } else if (standardPara) {
    content = (
      <Paragraph
        paragraph={standardPara.paragraph}
        x={padH}
        y={(slotH - standardPara.height) / 2}
        width={contentWidth}
      />
    );
  }

  return (
    <Group
      transform={transform}
      origin={{ x: width / 2, y: slotH / 2 }}
      opacity={opacity}
    >
      {content}
    </Group>
  );
};

// @ts-expect-error - forwardRef ref typing vs. index-signature props
const SpringLyricSkiaImpl = React.forwardRef<SpringLyricRef, Props & { skia: SkiaApi }>(function SpringLyricSkiaImpl(
    {
      lrc,
      lineRenderer = DefaultLineRenderer,
      currentTime = 0,
      autoScroll = true,
      scrollEnabled = true,
      autoScrollAfterUserScroll = AUTO_SCROLL_AFTER_USER_SCROLL,
      onCurrentLineChange,
      height = 500,
      style,
      onPress,
      onLinePress,
      karaokeOffColor = "gray",
      karaokeOnColor = "white",
      karaokeMode = KaraokeMode.NoKaraoke,
      fontScale = 1,
      align = "center",
      fontSize = 14,
      activeFontSize = 16,
      lineHeight = fontSize + 14,
      activeLineHeight = activeFontSize + 14,
      lapsedAsActiveColor,
      scrollToViewPosition = 0.5,
      lyricPaddingHorizontal,
      lrcLineList,
      useSkia: _useSkia,
      fontFamily,
      fontWeight,
      skia,
      ...props
    }: Props & { skia: SkiaApi },
    ref,
  ) {
    void _useSkia;
    // A Skia Canvas cannot host arbitrary React views, so a custom
    // lineRenderer cannot be honored in Skia mode. Warn once in dev.
    if (__DEV__ && lineRenderer !== DefaultLineRenderer && !warnedCustomLineRenderer) {
      warnedCustomLineRenderer = true;
      console.warn(
        "[react-native-lyric] `useSkia` renders text natively with Skia and ignores the custom `lineRenderer`. Use `fontFamily`/`fontWeight` to style the text, or disable `useSkia` to keep using `lineRenderer`.",
      );
    }

    lineHeight *= fontScale;
    activeLineHeight *= fontScale;
    fontSize *= fontScale;
    activeFontSize *= fontScale;

    const { Canvas } = skia;
    const [rendered, setRendered] = useState(false);

    const currentIndex = useCurrentIndex({ lrcLineList, currentTime });
    const prevIndexRef = useRef(currentIndex);
    const prevTimeRef = useRef(currentTime);

    const [userScrollOffset, setUserScrollOffset] = useState(0);
    const [isUserScrolling, setIsUserScrolling] = useState(false);
    const [isTouching, setIsTouching] = useState(false);
    const browseFocalHeightRef = useRef(0);
    const scrollRef = useRef<any>(null);
    const isUserScrollingRef = useRef(false);
    const dragEndTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const clearDragEndTimer = () => {
      if (dragEndTimer.current) {
        clearTimeout(dragEndTimer.current);
        dragEndTimer.current = null;
      }
    };

    void autoScrollAfterUserScroll;

    useEffect(
      () => () => {
        if (dragEndTimer.current) clearTimeout(dragEndTimer.current);
      },
      [],
    );

    useEffect(() => {
      if (!autoScroll) {
        isUserScrollingRef.current = false;
        setUserScrollOffset(0);
        setIsUserScrolling(false);
        setIsTouching(false);
      }
    }, [autoScroll]);

    const timeDelta = Math.abs(currentTime - prevTimeRef.current);
    const indexJumped =
      currentIndex < prevIndexRef.current - 1 ||
      (currentIndex === -1 && prevIndexRef.current >= 0);
    const isSeeking = timeDelta > 1500 || indexJumped;

    useEffect(() => {
      prevIndexRef.current = currentIndex;
      prevTimeRef.current = currentTime;
    });

    useEffect(() => {
      if (!rendered) {
        const t = setTimeout(() => setRendered(true), 60);
        return () => clearTimeout(t);
      }
      return undefined;
    }, [rendered, lrcLineList.length]);

    useEffect(() => {
      onCurrentLineChange?.({
        index: currentIndex,
        lrcLine: lrcLineList[currentIndex] || null,
      });
    }, [lrcLineList, currentIndex, onCurrentLineChange]);

    useImperativeHandle(ref, () => ({
      getCurrentLine: () => ({
        index: currentIndex,
        lrcLine: lrcLineList[currentIndex] || null,
      }),
    }));

    // ---- measured layout (Skia paragraphs replace the RN measure layer) ----
    const slotH = Math.max(lineHeight, activeLineHeight);
    const [containerWidth, setContainerWidth] = useState(0);
    const [containerHeight, setContainerHeight] = useState(height);
    const viewHeight = containerHeight || height;
    const padH = lyricPaddingHorizontal ?? fontSize;
    const contentWidth =
      containerWidth > 0 ? Math.max(0, containerWidth - padH * 2) : 0;

    // Only rebuild colors on line change when lapsed coloring needs it.
    const lapsedColorIndex = lapsedAsActiveColor ? currentIndex : -1;

    const lineParagraphs = useMemo<(BuiltParagraph | null)[]>(() => {
      if (contentWidth <= 0) {
        return lrcLineList.map(() => null);
      }
      return lrcLineList.map((l, i) => {
        const color =
          lapsedAsActiveColor && i <= lapsedColorIndex
            ? karaokeOnColor
            : karaokeOffColor;
        return buildParagraph(
          skia,
          getLineText(l),
          { fontSize, rowHeight: lineHeight, align, color, fontFamily, fontWeight },
          contentWidth,
        );
      });
    }, [
      skia,
      lrcLineList,
      contentWidth,
      fontSize,
      align,
      fontFamily,
      fontWeight,
      karaokeOffColor,
      karaokeOnColor,
      lapsedAsActiveColor,
      lapsedColorIndex,
    ]);

    const heights = lineParagraphs.map((p) =>
      p ? Math.max(lineHeight * Math.max(1, p.lineCount), p.height) : slotH,
    );
    const heightsKey = `${Math.round(contentWidth)}|${fontSize}|${align}|${fontFamily ?? ""}|${fontWeight ?? 400}|${lineHeight}`;

    const getHeight = (i: number) => heights[i] ?? slotH;
    const activeIndex = Math.max(0, currentIndex);

    const prefixSums: number[] = [0];
    for (let i = 0; i < lrcLineList.length; i++) {
      prefixSums[i + 1] = prefixSums[i] + getHeight(i);
    }
    const totalH = prefixSums[lrcLineList.length] ?? 0;

    const autoOffset = prefixSums[activeIndex] ?? 0;
    const scrollOffset = isUserScrolling ? userScrollOffset : autoOffset;

    const focalH = isUserScrolling
      ? browseFocalHeightRef.current
      : getHeight(activeIndex);
    const focalY = viewHeight * scrollToViewPosition - focalH / 2;

    const getBaseY = (i: number) => {
      return focalY + (prefixSums[i] ?? 0) - scrollOffset;
    };

    const getLineVisibility = (offset = scrollOffset, index = activeIndex) => {
      const top = focalY + (prefixSums[index] ?? 0) - offset;
      const bottom = top + getHeight(index);
      const visibleTop = viewHeight * 0.1;
      const visibleBottom = viewHeight * 0.9;
      return {
        top,
        bottom,
        visible: bottom >= visibleTop && top <= visibleBottom,
      };
    };

    const parkedActiveIndexRef = useRef(0);
    const [resumeVersion, setResumeVersion] = useState(0);

    useEffect(() => {
      if (!isUserScrolling || !autoScroll) {
        parkedActiveIndexRef.current = activeIndex;
        return;
      }
      if (isTouching) {
        parkedActiveIndexRef.current = activeIndex;
        return;
      }
      if (currentIndex < 0) return;
      if (currentIndex === parkedActiveIndexRef.current) return;
      parkedActiveIndexRef.current = currentIndex;

      const { visible } = getLineVisibility(scrollOffset, activeIndex);
      if (visible) return;

      isUserScrollingRef.current = false;
      setUserScrollOffset(0);
      setIsUserScrolling(false);
      setResumeVersion((v) => v + 1);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
      autoScroll,
      isUserScrolling,
      isTouching,
      activeIndex,
      currentIndex,
      scrollOffset,
      viewHeight,
      heightsKey,
      lrcLineList.length,
      focalY,
    ]);

    useEffect(() => {
      if (!scrollEnabled || isUserScrolling || isUserScrollingRef.current) return;
      scrollRef.current?.scrollTo({ y: autoOffset, animated: false });
    }, [autoOffset, scrollEnabled, isUserScrolling, heightsKey]);

    const prevLine = lrcLineList[Math.max(0, currentIndex - 1)];
    const curLine = lrcLineList[Math.max(0, currentIndex)];
    const intervalMs =
      curLine && prevLine ? curLine.millisecond - prevLine.millisecond : undefined;
    const isEnd =
      currentIndex >= 0 && currentIndex === lrcLineList.length - 1;
    const springConfig = getPosYSpringConfig(isSeeking, intervalMs, isEnd);
    const snap = isSeeking || isUserScrolling;

    const motionKey = `${lrc}|${currentIndex}|${resumeVersion}`;
    const snapKey = [
      lrc,
      heightsKey,
      viewHeight,
      scrollToViewPosition,
      fontScale,
      lineHeight,
      activeLineHeight,
      isSeeking,
      isUserScrolling,
      autoScroll,
      userScrollOffset,
    ].join("|");

    const onScrollBeginDrag = () => {
      if (!scrollEnabled) return;
      clearDragEndTimer();
      if (!isUserScrollingRef.current) {
        isUserScrollingRef.current = true;
        browseFocalHeightRef.current = getHeight(activeIndex);
        setUserScrollOffset(autoOffset);
      }
      setIsTouching(true);
      setIsUserScrolling(true);
    };

    const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!scrollEnabled || !isUserScrollingRef.current) return;
      setUserScrollOffset(e.nativeEvent.contentOffset.y);
    };

    const onScrollEndDrag = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!scrollEnabled || !isUserScrollingRef.current) return;
      const offset = e.nativeEvent.contentOffset.y;
      setUserScrollOffset(offset);
      clearDragEndTimer();
      dragEndTimer.current = setTimeout(() => {
        dragEndTimer.current = null;
        setIsTouching(false);
      }, 150);
    };

    const onMomentumScrollBegin = () => {
      if (!scrollEnabled || !isUserScrollingRef.current) return;
      clearDragEndTimer();
      setIsTouching(true);
    };

    const onMomentumScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!scrollEnabled || !isUserScrollingRef.current) return;
      clearDragEndTimer();
      const offset = e.nativeEvent.contentOffset.y;
      setUserScrollOffset(offset);
      setIsTouching(false);
    };

    const onOverlayPress = (e: GestureResponderEvent) => {
      const screenY = e.nativeEvent.locationY - scrollOffset;
      for (let i = 0; i < lrcLineList.length; i++) {
        const top = getBaseY(i);
        if (screenY >= top && screenY <= top + getHeight(i)) {
          onLinePress?.(lrcLineList[i]);
          return;
        }
      }
      onPress?.();
    };

    const animatedStyle = useAnimatedStyle(() => ({
      opacity: withTiming(rendered ? 1 : 0, { duration: 200 }),
    }));

    const scrollContentHeight = Math.max(viewHeight, totalH + viewHeight);

    return (
      <Animated.View style={animatedStyle}>
        <View style={[{ height, overflow: "hidden" }, style]}>
          {/* Measure the inner content box, not the outer view: the Canvas
              fills this box, so any padding/border in `style` must not count
              toward `containerWidth`. Measuring the outer view inflated the
              paragraph layout width (words that should wrap stayed on one
              line) and shifted centered/right-aligned text right by half /
              all of the horizontal padding, while left-aligned text (anchored
              at `padH` in Canvas coords) coincidentally stayed correct. */}
          <View
            style={{ flex: 1 }}
            onLayout={(e) => {
              const { width: w, height: h } = e.nativeEvent.layout;
              if (w && Math.abs(w - containerWidth) > 0.5) setContainerWidth(w);
              if (h && Math.abs(h - containerHeight) > 0.5) setContainerHeight(h);
            }}
          >
            <Canvas
              pointerEvents="none"
              style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }}
            >
              {lrcLineList.map((l, i) => (
                <SkiaSpringLine
                  key={l.id}
                  skia={skia}
                  index={i}
                  lrcLine={l}
                  targetY={getBaseY(i)}
                  slotH={getHeight(i)}
                  currentIndex={currentIndex}
                  isSeeking={snap}
                  motionKey={motionKey}
                  snapKey={snapKey}
                  springConfig={springConfig}
                  width={containerWidth}
                  contentWidth={contentWidth}
                  padH={padH}
                  align={align}
                  fontFamily={fontFamily}
                  fontWeight={fontWeight}
                  activeFontSize={activeFontSize}
                  fontSize={fontSize}
                  lineHeight={lineHeight}
                  currentTime={currentTime}
                  karaokeMode={karaokeMode}
                  karaokeOnColor={karaokeOnColor}
                  karaokeOffColor={karaokeOffColor}
                  inactivePara={lineParagraphs[i] ?? null}
                />
              ))}
            </Canvas>

            <ScrollView
              ref={scrollRef}
              scrollEnabled={scrollEnabled}
              showsVerticalScrollIndicator={false}
              scrollEventThrottle={16}
              onScrollBeginDrag={onScrollBeginDrag}
              onScroll={onScroll}
              onScrollEndDrag={onScrollEndDrag}
              onMomentumScrollBegin={onMomentumScrollBegin}
              onMomentumScrollEnd={onMomentumScrollEnd}
              contentContainerStyle={{ minHeight: scrollEnabled ? scrollContentHeight : viewHeight }}
              style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }}
              {...props}
            >
              <Pressable onPress={onOverlayPress}>
                <View style={{ height: scrollEnabled ? scrollContentHeight : viewHeight }} />
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Animated.View>
    );
  },
);

/**
 * Skia implementation of `SpringLyric`: lines are drawn as paragraphs on a
 * single Skia `Canvas`, spring offsets are applied as Skia group transforms
 * (driven by Reanimated shared values, as Skia v2 animated props expect),
 * and karaoke sweeps are `LinearGradient`s painted into the text.
 *
 * Falls back to the Reanimated implementation when Skia is not installed.
 */
// @ts-expect-error
const SpringLyricSkia = React.forwardRef<SpringLyricRef, Props>(function SpringLyricSkia(props: Props, ref: React.Ref<SpringLyricRef>) {
    const skia = loadSkia();
    if (skia == null) {
      return <SpringLyricReanimated {...props} ref={ref} />;
    }
    return <SpringLyricSkiaImpl {...props} skia={skia} ref={ref} />;
  },
);

export default SpringLyricSkia;
