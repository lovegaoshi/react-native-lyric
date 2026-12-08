import * as fs from "fs";
import * as path from "path";
import { DOMParser } from "@xmldom/xmldom";
import {
  parseLrc as parseLrcAmll,
  parseTTML,
  type LyricLine as AmllLyricLine,
} from "@applemusic-like-lyrics/lyric";
import parseLrc from "../../src/util/parser/parseLrc";
import { stringifyTTML } from "../../src/util/parser/parseTTML";
import Lrc from "../lrc";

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
 * Project an AMLL LyricLine[] onto the fields both parsers provide.
 *
 * Two representation-only differences are normalized away:
 * - parseTTML words carry `romanWord: ""` (and undefined obscene/emptyBeat)
 *  extra fields that parseLrc words do not have;
 * - the TTML parser trims/collapses text, so a word's leading/trailing
 *   whitespace (e.g. parseLrc's `" ...."`) does not survive the TTML round-trip.
 *
 * Everything else (line/word timings, text, flags) is compared exactly.
 */
const canonicalize = (lines: AmllLyricLine[]): CanonicalLine[] =>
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
      word: w.word.trim(),
    })),
  }));

test("AMLL parseTTML(stringifyTTML(local parseLrc(lrc))) equals AMLL parseLrc(lrc)", () => {
  // Same input (tests/lrc.ts) parsed two ways:
  // 1. directly with @applemusic-like-lyrics/lyric's parseLrc
  const direct = parseLrcAmll(Lrc);

  // 2. with react-native-lyric's parseLrc, stringified to TTML by
  //    stringifyTTML, then parsed back with AMLL's parseTTML
  const ttml = stringifyTTML(parseLrc(Lrc));
  const viaTTML = parseTTML(ttml).lines;

  expect(viaTTML.length).toBe(direct.length);
  expect(canonicalize(viaTTML)).toEqual(canonicalize(direct));

  // Keep the generated TTML for independent validation/inspection.
  const outputPath = path.join(__dirname, "../lrs/parseTTML_output.ttml");
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, ttml, "utf-8");
});
