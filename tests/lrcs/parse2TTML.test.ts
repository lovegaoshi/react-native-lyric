import * as fs from "fs";
import * as path from "path";
import { DOMParser } from "@xmldom/xmldom";
import {
  parseLrc as parseLrcAmll,
  parseQrc as parseQrcAmll,
  parseTTML,
  parseYrc as parseYrcAmll,
  type LyricLine as AmllLyricLine,
} from "@applemusic-like-lyrics/lyric";
import type {
  AmllLyricLine as LocalAmllLyricLine,
  LrcLine,
} from "../../src/constant";
import parseKrc from "../../src/util/parser/parseKrc";
import parseLrc from "../../src/util/parser/parseLrc";
import parseQrc from "../../src/util/parser/parseQrc";
import parseYrc from "../../src/util/parser/parseYrc";
import {
  parse2TTML,
  stringifyTTML,
  toAmllLyricLines,
} from "../../src/util/parser/parse2TTML";
import Krc from "../krc";
import Lrc from "../lrc";
import Qrc from "../qrc";
import Yrc from "../yrc";

// @applemusic-like-lyrics/lyric's parseTTML needs a DOMParser in Node.
// @xmldom/xmldom is only used here, in tests, so it is a devDependency.
(globalThis as unknown as { DOMParser: typeof DOMParser }).DOMParser =
  DOMParser;

interface CanonicalWord {
  startTime: number;
  endTime: number;
  word: string;
}

interface CanonicalLine {
  startTime: number;
  endTime: number;
  translatedLyric: string;
  romanLyric: string;
  isBG: boolean;
  isDuet: boolean;
  words: CanonicalWord[];
}

/**
 * Project an AMLL LyricLine[] onto the fields both paths provide, for
 * comparing through the TTML XML round-trip only. (The direct
 * conversion is compared against AMLL's own parsers with exact
 * `toEqual` on the LyricLine[] itself, no projection.)
 *
 * Two representation-only differences are normalized away:
 * - parseTTML words carry `romanWord: ""` (and undefined obscene/emptyBeat)
 *  extra fields that parseLrc words do not have (the projection drops them);
 * - the TTML parser trims/collapses text, so a word's leading/trailing
 *   whitespace (e.g. parseLrc's `" ...."`) and repeated internal whitespace
 *   do not survive the TTML round-trip.
 *
 * Everything else (line/word timings, text, flags) is compared exactly.
 *
 * Our own `AmllLyricLine` is structurally identical to AMLL's `LyricLine`,
 * so this repo's lines can be passed here (and assigned to
 * `AmllLyricLine[]`) without importing AMLL in `src/`.
 */
const canonicalize = (lines: readonly AmllLyricLine[]): CanonicalLine[] =>
  lines.map((line) => ({
    startTime: line.startTime,
    endTime: line.endTime,
    translatedLyric: line.translatedLyric,
    romanLyric: line.romanLyric,
    isBG: line.isBG,
    isDuet: line.isDuet,
    words: line.words.map((w) => ({
      startTime: w.startTime,
      endTime: w.endTime,
      word: w.word.trim().replace(/\s+/g, " "),
    })),
  }));

/**
 * Deliberately unsorted hand-built lines exercising sorting, end-time
 * inference and empty-line handling. "empty-marker" is dropped but its
 * start (9000) still bounds the previous line's end.
 */
const customLines: LrcLine[] = [
  {
    id: "last-bad",
    millisecond: 40000,
    content: "bad duration last",
    duration: Number.NaN,
  },
  { id: "first", millisecond: 0, content: "first" },
  { id: "spaced", millisecond: 5000, content: "  spaced   out  text  " },
  { id: "empty-marker", millisecond: 9000, content: "   " },
  {
    id: "explicit",
    millisecond: 12000,
    content: "explicit end",
    duration: 1000,
  },
  { id: "no-duration", millisecond: 20000, content: "no duration" },
  {
    id: "negative",
    millisecond: 30000,
    content: "negative duration",
    duration: -5,
  },
];

describe("toAmllLyricLines: this repo's LrcLine[] -> AMLL LyricLine[]", () => {
  test("conversion of local parseLrc output exactly equals AMLL parseLrc output", () => {
    // Comparison object: the AMLL LyricLine[] itself, as returned by
    // @applemusic-like-lyrics/lyric's parseLrc for the same source.
    const amllLines: AmllLyricLine[] = parseLrcAmll(Lrc);

    const converted: LocalAmllLyricLine[] = toAmllLyricLines(parseLrc(Lrc));

    // Structural compatibility: our lines must be assignable to AMLL's
    // LyricLine[] (checked by `tsc`, not by jest's babel transform).
    const asAmllLines: AmllLyricLine[] = converted;

    // Exact deep equality on the LyricLine[]: AMLL's parseLrc trims
    // trailing whitespace of each source line (tests/lrc.ts line 1 ends
    // with a space) and toAmllLyricLines does the same for single-word
    // lines, while leading whitespace (" ....") is preserved by both.
    expect(asAmllLines).toEqual(amllLines);
  });

  test("conversion of local parseQrc output exactly equals AMLL parseQrc output", () => {
    const amllLines: AmllLyricLine[] = parseQrcAmll(Qrc);

    expect(toAmllLyricLines(parseQrc(Qrc))).toEqual(amllLines);
  });

  test("conversion of local parseYrc output exactly equals AMLL parseYrc output", () => {
    const amllLines: AmllLyricLine[] = parseYrcAmll(Yrc);

    expect(toAmllLyricLines(parseYrc(Yrc))).toEqual(amllLines);
  });

  test("maps parseKrc karaokeLines to words (AMLL has no KRC parser)", () => {
    const localLines = parseKrc(Krc);
    const converted = toAmllLyricLines(localLines);

    expect(converted).toHaveLength(localLines.length);

    // Independent anchor: first fixture line, hand-computed from
    // tests/krc.ts `[56,649]<0,446,0>李<446,50,0>荣<496,50,0>浩 ...`
    // (offsets are relative to the line start, 56).
    expect(converted[0]).toEqual({
      words: [
        { startTime: 56, endTime: 502, word: "李" },
        { startTime: 502, endTime: 552, word: "荣" },
        { startTime: 552, endTime: 602, word: "浩 " },
        { startTime: 602, endTime: 602, word: "- " },
        { startTime: 602, endTime: 654, word: "麻" },
        { startTime: 654, endTime: 705, word: "雀" },
      ],
      translatedLyric: "",
      romanLyric: "",
      isBG: false,
      isDuet: false,
      startTime: 56,
      endTime: 705,
    });

    // Every line: karaoke entries become words verbatim, and the words
    // reconstruct the line content.
    converted.forEach((line, index) => {
      const local = localLines[index];
      expect(line.startTime).toBe(local.millisecond);
      expect(line.endTime).toBe(local.millisecond + (local.duration ?? 0));
      expect(line.words).toEqual(
        (local.karaokeLines ?? []).map((karaoke) => ({
          startTime: karaoke.start,
          endTime: karaoke.start + karaoke.duration,
          word: karaoke.content,
        }))
      );
      expect(line.words.map((w) => w.word).join("")).toBe(local.content);
    });
  });

  test("karaokeLines become words; invalid word durations fall back to next word / line end", () => {
    const lines: LrcLine[] = [
      {
        id: "k1",
        millisecond: 1000,
        duration: 4000,
        content: "hello world!",
        karaokeLines: [
          { start: 1000, duration: 1000, content: "hello " },
          { start: 2000, duration: 0, content: "" },
          { start: 2000, duration: Number.NaN, content: "wor" },
          { start: 3000, duration: 1500, content: "ld" },
          { start: 4500, duration: Number.NaN, content: "!" },
        ],
      },
    ];

    expect(toAmllLyricLines(lines)).toEqual([
      {
        words: [
          { startTime: 1000, endTime: 2000, word: "hello " },
          { startTime: 2000, endTime: 2000, word: "" },
          { startTime: 2000, endTime: 3000, word: "wor" },
          { startTime: 3000, endTime: 4500, word: "ld" },
          { startTime: 4500, endTime: 5000, word: "!" },
        ],
        translatedLyric: "",
        romanLyric: "",
        isBG: false,
        isDuet: false,
        startTime: 1000,
        endTime: 5000,
      },
    ]);
  });

  test("without usable karaokeLines a line becomes one word spanning the line, trailing whitespace trimmed", () => {
    const base = {
      id: "x",
      millisecond: 1000,
      duration: 2000,
      content: "real text   ",
    };
    const variants: LrcLine[] = [
      base,
      { ...base, karaokeLines: [] },
      {
        ...base,
        karaokeLines: [{ start: 1000, duration: 2000, content: "" }],
      },
    ];

    for (const lines of variants) {
      expect(toAmllLyricLines([lines])).toEqual([
        {
          words: [{ startTime: 1000, endTime: 3000, word: "real text" }],
          translatedLyric: "",
          romanLyric: "",
          isBG: false,
          isDuet: false,
          startTime: 1000,
          endTime: 3000,
        },
      ]);
    }
  });

  test("sorting, end-time inference, empty-line bounding and last-line fallback", () => {
    const inputOrder = customLines.map((line) => line.millisecond);

    expect(toAmllLyricLines(customLines)).toEqual([
      {
        words: [{ startTime: 0, endTime: 5000, word: "first" }],
        translatedLyric: "",
        romanLyric: "",
        isBG: false,
        isDuet: false,
        startTime: 0,
        endTime: 5000,
      },
      {
        // Leading/internal whitespace preserved, trailing trimmed
        // (matching AMLL parseLrc); unlike the TTML round-trip below.
        words: [
          { startTime: 5000, endTime: 9000, word: "  spaced   out  text" },
        ],
        translatedLyric: "",
        romanLyric: "",
        isBG: false,
        isDuet: false,
        startTime: 5000,
        endTime: 9000,
      },
      {
        words: [{ startTime: 12000, endTime: 13000, word: "explicit end" }],
        translatedLyric: "",
        romanLyric: "",
        isBG: false,
        isDuet: false,
        startTime: 12000,
        endTime: 13000,
      },
      {
        words: [{ startTime: 20000, endTime: 30000, word: "no duration" }],
        translatedLyric: "",
        romanLyric: "",
        isBG: false,
        isDuet: false,
        startTime: 20000,
        endTime: 30000,
      },
      {
        words: [
          { startTime: 30000, endTime: 40000, word: "negative duration" },
        ],
        translatedLyric: "",
        romanLyric: "",
        isBG: false,
        isDuet: false,
        startTime: 30000,
        endTime: 40000,
      },
      {
        // Last line, invalid duration: AMLL's 999:59.999 fallback.
        words: [
          { startTime: 40000, endTime: 59999999, word: "bad duration last" },
        ],
        translatedLyric: "",
        romanLyric: "",
        isBG: false,
        isDuet: false,
        startTime: 40000,
        endTime: 59999999,
      },
    ]);

    // The converter does not mutate its input.
    expect(customLines.map((line) => line.millisecond)).toEqual(inputOrder);
  });

  test("empty input and a last line past the fallback end", () => {
    expect(toAmllLyricLines([])).toEqual([]);

    // Fallback end is clamped to at least the line's own start.
    expect(
      toAmllLyricLines([
        { id: "late", millisecond: 60000000, content: "very late" },
      ])[0].endTime
    ).toBe(60000000);
  });
});

describe("parse2TTML (XML output, as previously implemented as stringifyTTML)", () => {
  test("stringifyTTML is kept as an alias of parse2TTML", () => {
    expect(stringifyTTML).toBe(parse2TTML);
  });

  test("AMLL parseTTML(parse2TTML(local parseLrc(lrc))) equals AMLL parseLrc(lrc)", () => {
    // Same input (tests/lrc.ts) parsed two ways:
    // 1. directly with @applemusic-like-lyrics/lyric's parseLrc
    const direct = parseLrcAmll(Lrc);

    // 2. with react-native-lyric's parseLrc, converted to TTML XML by
    //    parse2TTML, then parsed back with AMLL's parseTTML
    const ttml = parse2TTML(parseLrc(Lrc));
    const viaTTML = parseTTML(ttml).lines;

    expect(viaTTML.length).toBe(direct.length);
    expect(canonicalize(viaTTML)).toEqual(canonicalize(direct));

    // Keep the generated TTML for independent validation/inspection.
    const outputPath = path.join(__dirname, "../lrs/parse2TTML_output.ttml");
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, ttml, "utf-8");
  });

  test("direct conversion equals the XML round-trip modulo TTML whitespace collapsing", () => {
    const localLines = parseLrc(Lrc);
    const converted = toAmllLyricLines(localLines);
    const viaTTML = parseTTML(parse2TTML(localLines)).lines;

    expect(converted.length).toBe(viaTTML.length);
    // canonicalize trims/collapses word whitespace and drops the
    // `romanWord: ""` that only the TTML path produces.
    expect(canonicalize(converted)).toEqual(canonicalize(viaTTML));
  });

  test("XML round-trip of custom lines agrees with the direct conversion, and empty input stays empty", () => {
    const inputOrder = customLines.map((line) => line.millisecond);

    const converted = toAmllLyricLines(customLines);
    const viaTTML = parseTTML(parse2TTML(customLines)).lines;
    expect(canonicalize(converted)).toEqual(canonicalize(viaTTML));

    expect(parseTTML(parse2TTML([])).lines).toEqual([]);

    // Neither converter mutates its input.
    expect(customLines.map((line) => line.millisecond)).toEqual(inputOrder);
  });
});
