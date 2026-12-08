import type { LrcLine } from "../../constant";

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

/**
 * Converts LrcLine[] to TTML XML string suitable for @applemusic-like-lyrics/lyric's parseTTML.
 *
 * Each LrcLine becomes a <p> element with begin/end attributes and an
 * `itunes:key` attribute (AMLL's TTML parser drops <p> elements without one).
 * If duration is available, end = millisecond + duration.
 * If duration is missing/invalid, end is inferred from the next line's start
 * time. The last line falls back to 999:59.999 (59999999), matching AMLL's
 * parseLrc. Lines with empty content are not emitted, but their start time
 * still bounds the previous line's end (as in AMLL's parseLrc, where a
 * timestamp-only line is an explicit end marker, not a lyric line).
 *
 * @param lrcLines - The LrcLine array to convert
 * @param options - Optional configuration
 * @param options.xmlLang - XML language tag (default: "en-US")
 * @returns TTML XML string
 */
export function stringifyTTML(
  lrcLines: LrcLine[],
  options?: { xmlLang?: string }
): string {
  const xmlLang = options?.xmlLang ?? "en-US";

  // Sort lines by millisecond
  const sortedLines = [...lrcLines].sort((a, b) => a.millisecond - b.millisecond);

  // Calculate end times for each line (including empty lines, whose start
  // time bounds the previous line)
  const linesWithEndTime = sortedLines.map((line, index) => {
    const hasValidDuration =
      typeof line.duration === "number" &&
      Number.isFinite(line.duration) &&
      line.duration >= 0;
    let end: number;
    if (hasValidDuration) {
      end = line.millisecond + (line.duration as number);
    } else if (sortedLines[index + 1]) {
      end = sortedLines[index + 1].millisecond;
    } else {
      end = Math.max(LAST_LINE_FALLBACK_END, line.millisecond);
    }

    return {
      ...line,
      end,
    };
  });

  // Generate TTML XML, skipping empty lines (they carry no lyric text)
  const pElements = linesWithEndTime
    .filter((line) => line.content.trim() !== "")
    .map((line, index) => {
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
