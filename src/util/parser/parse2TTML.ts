import type { AmllLyricLine, AmllLyricWord, LrcLine } from "../../constant";

const NS_TTML = "http://www.w3.org/ns/ttml";
const NS_TTM = "http://www.w3.org/ns/ttml#metadata";
const NS_ITUNES = "http://music.apple.com/lyric-ttml-internal";
const NS_AMLL = "http://www.example.com/ns/amll";
const NS_TTS = "http://www.w3.org/ns/ttml#styling";

/**
 * End time used for the last line when no duration/next line is available.
 * Matches @applemusic-like-lyrics/lyric's parseLrc, which assigns the last
 * line `endTime = 999:59.999` (59999999) when it cannot be inferred.
 */
const LAST_LINE_FALLBACK_END = 59999999;

const escapeXmlText = (text: string): string =>
  text
    .replace(/&/g, "&amp;")
    .replace(/>/g, "&gt;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;");

const hasValidDuration = (duration?: number): duration is number =>
  typeof duration === "number" && Number.isFinite(duration) && duration >= 0;

/** An `LrcLine` with its end time resolved; see {@link resolveLines}. */
interface ResolvedLrcLine extends LrcLine {
  end: number;
}

/**
 * Shared preprocessing for {@link parse2TTML} and {@link toAmllLyricLines},
 * so both converters always agree on line timing and emptiness:
 *
 * - lines are sorted by millisecond (the input array is not mutated);
 * - each line's end is `millisecond + duration` when a valid duration is
 *   present, otherwise the next line's start time, otherwise
 *   {@link LAST_LINE_FALLBACK_END} (clamped to at least the line's start);
 * - lines with empty/whitespace-only content are dropped, but only after
 *   their start time has bounded the previous line's end (as in AMLL's
 *   parseLrc, where a timestamp-only line is an explicit end marker, not
 *   a lyric line).
 */
const resolveLines = (lrcLines: LrcLine[]): ResolvedLrcLine[] =>
  [...lrcLines]
    .sort((a, b) => a.millisecond - b.millisecond)
    .map((line, index, sortedLines) => {
      let end: number;
      if (hasValidDuration(line.duration)) {
        end = line.millisecond + line.duration;
      } else if (sortedLines[index + 1]) {
        end = sortedLines[index + 1].millisecond;
      } else {
        end = Math.max(LAST_LINE_FALLBACK_END, line.millisecond);
      }

      return {
        ...line,
        end,
      };
    })
    .filter((line) => line.content.trim() !== "");

/**
 * Converts LrcLine[] to TTML XML string suitable for @applemusic-like-lyrics/lyric's parseTTML.
 *
 * Each LrcLine becomes a <p> element with begin/end attributes and an
 * `itunes:key` attribute (AMLL's TTML parser drops <p> elements without one).
 * Line timing/emptiness follow {@link resolveLines}; see
 * {@link toAmllLyricLines} for the same conversion producing AMLL's
 * in-memory LyricLine[] instead of XML.
 *
 * Note: the XML round-trip is lossy compared to `toAmllLyricLines` —
 * AMLL's TTML parser collapses whitespace in word text, and per-word
 * (`karaokeLines`) timing is not emitted here, so a karaoke line comes
 * back as a single word spanning the whole line.
 *
 * @param lrcLines - The LrcLine array to convert
 * @param options - Optional configuration
 * @param options.xmlLang - XML language tag (default: "en-US")
 * @returns TTML XML string
 */
export function parse2TTML(
  lrcLines: LrcLine[],
  options?: { xmlLang?: string }
): string {
  const xmlLang = options?.xmlLang ?? "en-US";

  // Generate TTML XML from the resolved lines (already sorted, ended,
  // and stripped of empty lines by resolveLines).
  const pElements = resolveLines(lrcLines).map((line, index) => {
    const begin = formatMillisecond(line.millisecond);
    const end = formatMillisecond(line.end);
    const key = escapeXmlText(line.id?.trim() ? line.id : `L${index + 1}`);
    const content = escapeXmlText(line.content);

    return `    <p begin="${begin}" end="${end}" itunes:key="${key}">${content}</p>`;
  });

  const ttml = `
<tt xml:lang="${xmlLang}"
    xmlns="${NS_TTML}"
    xmlns:ttm="${NS_TTM}"
    xmlns:itunes="${NS_ITUNES}"
    xmlns:amll="${NS_AMLL}"
    xmlns:tts="${NS_TTS}"
    itunes:timing="Line">
  <head>
    <metadata></metadata>
  </head>
  <body>
    <div>
${pElements.join("\n")}
    </div>
  </body>
</tt>`;

  return ttml.trim();
}

/**
 * @deprecated Renamed to {@link parse2TTML}; kept as an alias for
 * existing imports. Use `parse2TTML` instead.
 */
export const stringifyTTML = parse2TTML;

/**
 * Converts LrcLine[] directly to @applemusic-like-lyrics/lyric's
 * LyricLine[] format — the same in-memory lines its `parseLrc` /
 * `parseTTML` / `parseQrc` / `parseYrc` return — without going through
 * TTML XML (and so without needing a DOMParser, e.g. in React Native).
 *
 * This is the direct counterpart of {@link parse2TTML}: both share
 * {@link resolveLines}, so line sorting, end-time inference
 * (valid duration, else next line's start, else 999:59.999) and dropping
 * of empty lines are identical. For lines without `karaokeLines`, the
 * XML round-trip (`AMLL parseTTML(parse2TTML(lines)).lines`) differs
 * from this function's output only in representation details: TTML
 * words carry `romanWord: ""` and have their whitespace collapsed,
 * while here word text is preserved except that trailing whitespace
 * is trimmed — exactly as AMLL's own `parseLrc` trims trailing
 * whitespace of each source line (leading/internal whitespace, e.g.
 * `" ...."`, is preserved by both), so the output deep-equals
 * AMLL `parseLrc` output for the same source.
 *
 * Unlike the XML path, word-level timing is kept: a line with usable
 * `karaokeLines` (as produced by parseKrc/parseQrc/parseYrc) becomes one
 * word per karaoke entry, `{startTime: start, endTime: start + duration,
 * word: content}` — matching AMLL's parseQrc/parseYrc output for the
 * same input. A word with an invalid duration ends where the next word
 * starts, or at the line's end for the last word. Karaoke word text is
 * preserved verbatim. Lines without usable karaoke timing become a
 * single word spanning the whole line, with trailing whitespace
 * trimmed (see above).
 * `translatedLyric`/`romanLyric` are `""` and `isBG`/`isDuet` are
 * `false`, as this repo's `LrcLine` carries no such data.
 *
 * @param lrcLines - The LrcLine array to convert (not mutated)
 * @returns AMLL LyricLine[] (see {@link AmllLyricLine})
 */
export function toAmllLyricLines(lrcLines: LrcLine[]): AmllLyricLine[] {
  return resolveLines(lrcLines).map((line) => {
    const karaokeLines = (line.karaokeLines ?? []).filter(
      (karaoke) =>
        Number.isFinite(karaoke.start) && typeof karaoke.content === "string"
    );
    const hasUsableKaraoke =
      karaokeLines.length > 0 &&
      karaokeLines.some((karaoke) => karaoke.content.length > 0);

    const words: AmllLyricWord[] = hasUsableKaraoke
      ? karaokeLines.map((karaoke, index) => ({
          startTime: karaoke.start,
          endTime: hasValidDuration(karaoke.duration)
            ? karaoke.start + karaoke.duration
            : karaokeLines[index + 1]?.start ?? line.end,
          word: karaoke.content,
        }))
      : [
          {
            startTime: line.millisecond,
            endTime: line.end,
            // Match AMLL parseLrc, which trims trailing whitespace of
            // each source line (leading whitespace is preserved).
            word: line.content.trimEnd(),
          },
        ];

    return {
      words,
      translatedLyric: "",
      romanLyric: "",
      isBG: false,
      isDuet: false,
      startTime: line.millisecond,
      endTime: line.end,
    };
  });
}

/**
 * Formats a millisecond value into TTML clock format MM:SS.frac
 * or SS.frac when less than a minute.
 * @param ms - milliseconds value
 * @returns formatted time string like "05:000" or "02:305"
 */
function formatMillisecond(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const fracMs = ms % 1000;
  const fractionPad = String(fracMs).padStart(3, "0");

  // Format per TTML clock format: MM:SS.frac or S.frac
  // Spec examples show begin="10.000", begin="20.000" - seconds without leading zero padding
  // When minutes > 0, use MM:SS.frac format

  if (minutes > 0) {
    // Minutes and seconds both padded to 2 digits
    return `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}.${fractionPad}`;
  }
  // For seconds less than a minute, use S.frac format (no leading zero on seconds)
  // This matches the doc examples: begin="10.000", begin="20.000"
  return `${seconds}.${fractionPad}`;
}
