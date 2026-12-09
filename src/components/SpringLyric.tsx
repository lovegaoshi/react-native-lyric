/* eslint-disable react-native/no-inline-styles */
import React, { useRef, useImperativeHandle, useEffect, useState } from "react";
import {
  GestureResponderEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleProp,
  View,
  ViewStyle,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  withTiming,
  withSpring,
  withDelay,
  useSharedValue,
} from "react-native-reanimated";

import {
  LrcLine,
  AUTO_SCROLL_AFTER_USER_SCROLL,
  KaraokeMode,
} from "../constant";
import useLrc from "../util/useLrc";
import useCurrentIndex from "./useCurrentIndex";
import {
  DefaultLineRenderer,
  LineRendererProps,
  MemoStandardLine,
} from "./LrcLine";
import { RealKaraokeLrcLine } from "./KLrcLine";
import { FakeKaraokeLrcLine } from "./FakeKLrcLine";
import type { LrcCommonProps } from "./LrcProps";
import { getPosYSpringConfig, getStaggerDelayMs } from "../util/spring";

interface Props extends LrcCommonProps {
  /** lrc string */
  lrc: string;
  /** lrc line render */
  lineRenderer: (props: LineRendererProps) => React.JSX.Element;
  /** audio currentTime, millisecond */
  currentTime?: number;
  /** whether auto scroll to active line  */
  autoScroll?: boolean;
  /** allow manual scrolling (suspends auto-align like AM-lyrics). defaults to true */
  scrollEnabled?: boolean;
  /** accept for API compatibility; spring browsing resumes when playback catches up, not by timeout */
  autoScrollAfterUserScroll?: number;
  /** when current line change */
  onCurrentLineChange?: ({
    index,
    lrcLine,
  }: {
    index: number;
    lrcLine: LrcLine | null;
  }) => void;
  style: StyleProp<ViewStyle>;
  height: number;
  lineHeight: number;
  activeLineHeight: number;
  showUnformatted?: boolean;
  onPress?: () => void;
  onLinePress?: (l: LrcLine) => void;
  karaokeOnColor?: string;
  karaokeOffColor?: string;
  karaokeMode?: KaraokeMode;
  lapsedAsActiveColor?: boolean;
  scrollToViewPosition?: number;
  lyricPaddingHorizontal?: number;
  [key: string]: any;
}

interface LrcProps {
  getCurrentLine: () => {
    index: number;
    lrcLine: LrcLine | null;
  };
}

// @ts-expect-error
const SpringLyric = React.forwardRef<LrcProps, Props>(function SpringLyric(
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
    showUnformatted = true,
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
    ...props
  }: Props,
  ref,
) {
  lineHeight *= fontScale;
  activeLineHeight *= fontScale;
  fontSize *= fontScale;
  activeFontSize *= fontScale;
  const lrcLineList = useLrc(lrc, showUnformatted);
  const [rendered, setRendered] = useState(false);

  const currentIndex = useCurrentIndex({ lrcLineList, currentTime });
  const prevIndexRef = useRef(currentIndex);
  const prevTimeRef = useRef(currentTime);

  // manual scroll: user drags to browse; auto-align is suspended while the browsed
  // position is still ahead of the active line, and resumes once playback catches up.
  const [userScrollOffset, setUserScrollOffset] = useState(0);
  const [isUserScrolling, setIsUserScrolling] = useState(false);
  // true only while the user's finger is on the scroll view (not during momentum)
  const [isTouching, setIsTouching] = useState(false);
  // focal height is frozen while browsing so line changes don't shift the content
  const browseFocalHeightRef = useRef(0);
  const scrollRef = useRef<any>(null);
  // synchronous mirror of isUserScrolling so native scroll events (including the
  // programmatic sync while auto-following) are filtered without stale closures
  const isUserScrollingRef = useRef(false);
  // small grace period after drag end so a fling isn't interrupted before momentum starts
  const dragEndTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearDragEndTimer = () => {
    if (dragEndTimer.current) {
      clearTimeout(dragEndTimer.current);
      dragEndTimer.current = null;
    }
  };

  // Timed auto-resume is intentionally gone: resuming is driven by the active line
  // catching up with the browsed position instead of a timeout.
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

  // detect seek (large backward/forward jump) to snap instead of spring
  const timeDelta = Math.abs(currentTime - prevTimeRef.current);
  const indexJumped = currentIndex < prevIndexRef.current - 1 || (currentIndex === -1 && prevIndexRef.current >= 0);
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

  // ---- spring layout model ----
  // Base slot height (fallback). Real lines may wrap to multiple rows, so we measure and
  // compute positions from measured heights (prefix sums), like the AM-lyrics layout.
  const slotH = Math.max(lineHeight, activeLineHeight);
  const [heightsVersion, setHeightsVersion] = useState(0);
  const heightsRef = useRef<number[]>([]);
  const [containerHeight, setContainerHeight] = useState(height);
  const viewHeight = containerHeight || height;

  const lrcIdRef = useRef(lrc);
  if (lrcIdRef.current !== lrc) {
    lrcIdRef.current = lrc;
    heightsRef.current = Array.from({ length: lrcLineList.length }, () => slotH);
  } else if (heightsRef.current.length !== lrcLineList.length) {
    heightsRef.current = Array.from({ length: lrcLineList.length }, (_, i) => heightsRef.current[i] ?? slotH);
  }

  const getHeight = (i: number) => heightsRef.current[i] ?? slotH;
  const activeIndex = Math.max(0, currentIndex);

  // recompute prefix sums when heights change
  const prefixSums: number[] = [0];
  for (let i = 0; i < lrcLineList.length; i++) {
    prefixSums[i + 1] = prefixSums[i] + getHeight(i);
  }
  const totalH = prefixSums[lrcLineList.length] ?? 0;

  // Absolute scroll position of the active line (distance from the top of the list).
  // Auto-follow keeps the native scroll view parked here so a drag can start from the
  // current position and move in either direction (including up).
  const autoOffset = prefixSums[activeIndex] ?? 0;
  const scrollOffset = isUserScrolling ? userScrollOffset : autoOffset;

  // While browsing we freeze the focal height to the line the user grabbed so playback
  // advancing doesn't drift the content under the user's finger.
  const focalH = isUserScrolling
    ? browseFocalHeightRef.current
    : getHeight(activeIndex);
  // Anchor the focal line so its center sits at scrollToViewPosition.
  const focalY = viewHeight * scrollToViewPosition - focalH / 2;

  // Y position for each line in content coordinates. scrollOffset is the absolute
  // scroll position, so offset 0 shows the first line and offset totalH the last.
  const getBaseY = (i: number) => {
    return focalY + (prefixSums[i] ?? 0) - scrollOffset;
  };

  // Manual-scroll rule: stay parked while the active line is inside the comfortable
  // 10%..90% band. Once the user settles, auto-follow resumes only on the next active
  // line change, and only if that line is outside the band — so scrolling the active
  // line off-screen never snaps back instantly.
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

  // active index last seen while parked; manual browsing only re-enables auto-follow
  // when playback advances to a different active line.
  const parkedActiveIndexRef = useRef(0);
  // bumped on each resume so the spring layer animates the snap back instead of
  // treating it as a reflow jump.
  const [resumeVersion, setResumeVersion] = useState(0);

  useEffect(() => {
    if (!isUserScrolling || !autoScroll) {
      parkedActiveIndexRef.current = activeIndex;
      return;
    }
    // Keep the reference in sync during the gesture/momentum so only line changes
    // that happen after the user settles can trigger a snap.
    if (isTouching) {
      parkedActiveIndexRef.current = activeIndex;
      return;
    }
    if (currentIndex < 0) return;
    // Wait for a new active lyric line before considering a snap.
    if (currentIndex === parkedActiveIndexRef.current) return;
    parkedActiveIndexRef.current = currentIndex;

    // Keep the browsed position if the new active line is still inside the band.
    const { visible } = getLineVisibility(scrollOffset, activeIndex);
    if (visible) return;

    isUserScrollingRef.current = false;
    setUserScrollOffset(0);
    setIsUserScrolling(false);
    // Animate the snap back rather than jumping.
    setResumeVersion((v) => v + 1);
  }, [
    autoScroll,
    isUserScrolling,
    isTouching,
    activeIndex,
    currentIndex,
    scrollOffset,
    viewHeight,
    heightsVersion,
    lrcLineList.length,
    focalY,
  ]);

  // Keep the invisible native scroll view in sync with the auto-aligned offset so a
  // drag starts exactly where the lyrics currently are (and can then move both ways).
  // Also guard with the ref: state can lag a frame behind the drag start, and a
  // currentTime/autoOffset tick in that window must not snap the ScrollView back.
  useEffect(() => {
    if (!scrollEnabled || isUserScrolling || isUserScrollingRef.current) return;
    scrollRef.current?.scrollTo({ y: autoOffset, animated: false });
  }, [autoOffset, scrollEnabled, isUserScrolling, heightsVersion]);

  const onLineLayout = (index: number, h: number) => {
    if (!h || !Number.isFinite(h)) return;
    const prev = heightsRef.current[index];
    if (prev === undefined || Math.abs(prev - h) > 0.5) {
      heightsRef.current[index] = h;
      // re-render so prefix sums / positions update
      setHeightsVersion((v) => (v + 1) % 100000);
    }
  };

  // spring config based on interval between current and previous line (dynamic feel)
  const prevLine = lrcLineList[Math.max(0, currentIndex - 1)];
  const curLine = lrcLineList[Math.max(0, currentIndex)];
  const intervalMs = curLine && prevLine ? (curLine.millisecond - prevLine.millisecond) : undefined;
  const isEnd = currentIndex >= 0 && currentIndex === lrcLineList.length - 1;
  const springConfig = getPosYSpringConfig(isSeeking, intervalMs, isEnd);
  // snap on seek; while user is dragging follow finger (no spring fighting)
  const snap = isSeeking || isUserScrolling;

  // Only an active-line change should trigger spring motion. Everything else
  // (height measurement, scroll offset, resize, seek, lyric reload) is a reflow and snaps.
  const motionKey = `${lrc}|${currentIndex}|${resumeVersion}`;
  const snapKey = [
    lrc,
    heightsVersion,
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
      // Fresh browse session: freeze the focal height and start from the live line.
      isUserScrollingRef.current = true;
      browseFocalHeightRef.current = getHeight(activeIndex);
      setUserScrollOffset(autoOffset);
    }
    setIsTouching(true);
    setIsUserScrolling(true);
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    // Ignore the programmatic sync used while auto-following.
    if (!scrollEnabled || !isUserScrollingRef.current) return;
    setUserScrollOffset(e.nativeEvent.contentOffset.y);
  };

  const onScrollEndDrag = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!scrollEnabled || !isUserScrollingRef.current) return;
    const offset = e.nativeEvent.contentOffset.y;
    setUserScrollOffset(offset);
    // Fallback: if no momentum events arrive, unlock after a short delay.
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

  // The gesture ScrollView sits above the lyric layer, so its Pressable receives all
  // taps. Hit-test the tap against the current measured line layout: a line goes to
  // onLinePress, everything else goes to the window-level onPress.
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

  const renderLineContent = (lrcLine: LrcLine, index: number) => {
    const defaultLine = () => (
      <MemoStandardLine
        lapsedAsActiveColor={lapsedAsActiveColor}
        fontSize={fontSize}
        activeFontSize={activeFontSize}
        align={align}
        fontScale={fontScale}
        key={`${lrcLine.id}.standard.${index}`}
        lrcLine={lrcLine}
        index={index}
        currentIndex={currentIndex}
        activeLineHeight={activeLineHeight}
        lineHeight={lineHeight}
        karaokeOnColor={karaokeOnColor}
        karaokeOffColor={karaokeOffColor}
        lineRenderer={lineRenderer}
        onViewLayout={() => {}}
        onPress={onLinePress}
        paddingHorizontal={lyricPaddingHorizontal}
      />
    );

    const FakeKaraokeLine = () => (
      <FakeKaraokeLrcLine
        fontSize={fontSize}
        activeFontSize={activeFontSize}
        align={align}
        fontScale={fontScale}
        currentIndex={currentIndex}
        currentTime={currentTime}
        index={index}
        lrcLine={lrcLine}
        lrcHeights={{ current: [] }}
        activeLineHeight={activeLineHeight}
        lineRenderer={lineRenderer}
        karaokeOffColor={karaokeOffColor}
        karaokeOnColor={karaokeOnColor}
        paddingHorizontal={lyricPaddingHorizontal}
      />
    );

    if (currentIndex !== index) {
      return defaultLine();
    }
    switch (karaokeMode) {
      case KaraokeMode.OnlyRealKaraoke:
        return lrcLine.karaokeLines ? (
          <RealKaraokeLrcLine
            activeLineHeight={activeLineHeight}
            fontSize={fontSize}
            activeFontSize={activeFontSize}
            align={align}
            fontScale={fontScale}
            key={`${lrcLine.id}.real.${index}`}
            currentTime={currentTime}
            lrcLine={lrcLine}
            index={index}
            lineRenderer={lineRenderer}
            lineHeight={lineHeight}
            karaokeOffColor={karaokeOffColor}
            karaokeOnColor={karaokeOnColor}
            onViewLayout={() => {}}
            paddingHorizontal={lyricPaddingHorizontal}
          />
        ) : (
          defaultLine()
        );
      case KaraokeMode.FakeKaraoke:
        return <FakeKaraokeLine />;
      case KaraokeMode.Karaoke:
        return lrcLine.karaokeLines ? (
          <RealKaraokeLrcLine
            fontSize={fontSize}
            activeFontSize={activeFontSize}
            align={align}
            fontScale={fontScale}
            key={`${lrcLine.id}.real.${index}`}
            currentTime={currentTime}
            lrcLine={lrcLine}
            index={index}
            lineRenderer={lineRenderer}
            activeLineHeight={activeLineHeight}
            karaokeOffColor={karaokeOffColor}
            karaokeOnColor={karaokeOnColor}
            onViewLayout={() => {}}
            lineHeight={lineHeight}
            paddingHorizontal={lyricPaddingHorizontal}
          />
        ) : (
          <FakeKaraokeLine />
        );
      case KaraokeMode.NoKaraoke:
      default:
        return defaultLine();
    }
  };

  // Stable measurement copy: always render the inactive standard line offscreen.
  // This prevents the active karaoke line's different layout from feeding back into
  // the height map and causing jitter / cancelling the spring on every line change.
  const renderMeasureContent = (lrcLine: LrcLine, index: number) => (
    <MemoStandardLine
      lapsedAsActiveColor={lapsedAsActiveColor}
      fontSize={fontSize}
      activeFontSize={activeFontSize}
      align={align}
      fontScale={fontScale}
      key={`${lrcLine.id}.measure.${index}`}
      lrcLine={lrcLine}
      index={index}
      currentIndex={-1}
      activeLineHeight={activeLineHeight}
      lineHeight={lineHeight}
      karaokeOnColor={karaokeOnColor}
      karaokeOffColor={karaokeOffColor}
      lineRenderer={lineRenderer}
      onViewLayout={() => {}}
      paddingHorizontal={lyricPaddingHorizontal}
    />
  );

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: withTiming(rendered ? 1 : 0, { duration: 200 }),
  }));

  // render all lines (lyrics lists are small) so wrapped/multi-line heights are measured.
  const visibleItems = lrcLineList.map((l, i) => {
    const y = getBaseY(i);
    return { l, i, y };
  });

  // Scroll range for manual browsing: the full lyric list plus one viewport.
  const scrollContentHeight = Math.max(viewHeight, totalH + viewHeight);

  return (
    <Animated.View style={animatedStyle}>
      <View
        style={[{ height, overflow: "hidden" }, style]}
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h && Math.abs(h - containerHeight) > 0.5) setContainerHeight(h);
        }}
      >
        {/* Inner content box respects padding from `style` (absolute children fill this box). */}
        <View style={{ flex: 1 }}>
          {/* Visual spring-positioned lines */}
          <View
            pointerEvents="none"
            style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, overflow: "hidden" }}
          >
            {/* Static, untransformed measurement layer (stable heights, no feedback loop). */}
            <View
              pointerEvents="none"
              accessible={false}
              importantForAccessibility="no-hide-descendants"
              style={{ position: "absolute", left: 0, right: 0, top: 0, opacity: 0 }}
            >
              {lrcLineList.map((l, i) => (
                <View
                  key={`${l.id}.measure`}
                  onLayout={(e) => onLineLayout(i, e.nativeEvent.layout.height)}
                >
                  {renderMeasureContent(l, i)}
                </View>
              ))}
            </View>

            {visibleItems.map(({ l, i, y }) => (
              <SpringLine
                key={l.id}
                index={i}
                targetY={y}
                slotH={getHeight(i)}
                currentIndex={currentIndex}
                isSeeking={snap}
                motionKey={motionKey}
                snapKey={snapKey}
                springConfig={springConfig}
              >
                {renderLineContent(l, i)}
              </SpringLine>
            ))}
          </View>

          {/* Transparent ScrollView on top captures manual scroll gestures */}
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
});

type SpringLineProps = {
  index: number;
  targetY: number;
  slotH: number;
  currentIndex: number;
  isSeeking: boolean;
  motionKey: string;
  snapKey: string;
  springConfig: { mass: number; damping: number; stiffness: number };
  children: React.ReactNode;
};

const SpringLine = ({
  index,
  targetY,
  slotH,
  currentIndex,
  isSeeking,
  motionKey,
  snapKey,
  springConfig,
  children,
}: SpringLineProps) => {
  // per-line spring-driven translateY: layout computes target position, spring moves to it.
  const y = useSharedValue(targetY);
  const initialized = useRef(false);
  const lastMotionKey = useRef(motionKey);
  const lastSnapKey = useRef(snapKey);

  useEffect(() => {
    const snapChanged = lastSnapKey.current !== snapKey;
    const motionChanged = lastMotionKey.current !== motionKey;
    // Motion wins over incidental reflow changes (e.g. a measurement landing on the
    // same frame as a line change). Pure reflows still snap.
    const shouldSnap = !initialized.current || isSeeking || (snapChanged && !motionChanged);

    if (shouldSnap) {
      // reflow (measurement/scroll/resize/seek/reload): jump, never spring.
      y.value = targetY;
    } else if (motionChanged) {
      // active lyric line changed during playback: animate the reposition.
      const delay = getStaggerDelayMs(index, Math.max(0, currentIndex), 50);
      const anim = withSpring(targetY, {
        mass: springConfig.mass,
        damping: springConfig.damping,
        stiffness: springConfig.stiffness,
      });
      y.value = delay > 0 ? withDelay(delay, anim) : anim;
    } else if (y.value !== targetY) {
      // safety: any target change without an explicit motion/snap trigger is a reflow.
      y.value = targetY;
    }

    lastMotionKey.current = motionKey;
    lastSnapKey.current = snapKey;
    initialized.current = true;
  }, [targetY, motionKey, snapKey, isSeeking, springConfig.mass, springConfig.damping, springConfig.stiffness, currentIndex, index]);

  // visual cues: active line full opacity/scale, others dim+slightly smaller by distance (Apple-Music-like)
  const distance = Math.abs(index - Math.max(0, currentIndex));
  const isActive = index === currentIndex;
  const targetOpacity = isActive ? 1 : distance === 1 ? 0.55 : distance === 2 ? 0.35 : 0.2;
  const targetScale = isActive ? 1 : 0.97;
  const scale = useSharedValue(targetScale);
  const opacity = useSharedValue(targetOpacity);

  useEffect(() => {
    scale.value = withSpring(targetScale, { mass: 1, damping: 20, stiffness: 180 });
    opacity.value = withTiming(targetOpacity, { duration: 220 });
  }, [targetScale, targetOpacity]);

  const style = useAnimatedStyle(() => {
    return {
      position: "absolute",
      left: 0,
      right: 0,
      top: 0,
      minHeight: slotH,
      transform: [{ translateY: y.value }, { scale: scale.value }],
      opacity: opacity.value,
    };
  }, [slotH]);

  return <Animated.View style={style}>{children}</Animated.View>;
};

export default SpringLyric;
