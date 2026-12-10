export const AUTO_SCROLL_AFTER_USER_SCROLL = 6000;

interface KaraokeLine {
  content: string;
  start: number;
  duration: number;
}

export interface LrcLine {
  id: string;
  millisecond: number;
  content: string;
  duration?: number;
  karaokeLines?: KaraokeLine[];
}

/**
 * One word of an AMLL lyric line.
 *
 * Structurally identical to `LyricWord` in
 * `@applemusic-like-lyrics/lyric`, redeclared here so this package does
 * not need that package at runtime (it is only a devDependency, used by
 * the tests). A value of this type can be assigned to AMLL's `LyricWord`
 * and vice versa.
 */
export interface AmllLyricWord {
  /** Word start time, in milliseconds. */
  startTime: number;
  /** Word end time, in milliseconds. */
  endTime: number;
  /** Word text, exactly as in the source lyric. */
  word: string;
  /** Romanization of the word, if any. AMLL's TTML parser emits `""`. */
  romanWord?: string;
}

/**
 * One lyric line in the format used by `@applemusic-like-lyrics/lyric`
 * (its `LyricLine`, as produced by e.g. its `parseLrc`/`parseTTML`).
 *
 * Structurally identical to AMLL's `LyricLine`, redeclared here for the
 * same reason as {@link AmllLyricWord}. See `toAmllLyricLines` in
 * `src/util/parser/parse2TTML.ts`, which converts `LrcLine[]` to this format.
 */
export interface AmllLyricLine {
  /** The line's words; a plain (non-karaoke) line has exactly one. */
  words: AmllLyricWord[];
  /** Translation of the line (`""` when unknown). */
  translatedLyric: string;
  /** Romanization of the line (`""` when unknown). */
  romanLyric: string;
  /** Whether this is a background-vocal line. */
  isBG: boolean;
  /** Whether this is a duet/second-singer line. */
  isDuet: boolean;
  /** Line start time, in milliseconds. Not always `words[0].startTime`. */
  startTime: number;
  /** Line end time, in milliseconds. */
  endTime: number;
}

export enum KaraokeMode {
  NoKaraoke = "no_karaoke",
  FakeKaraoke = "fake_karaoke",
  OnlyRealKaraoke = "real_karaoke",
  Karaoke = "karaoke",
}

export const calcKaraokePercentage = (
  currentTime: number,
  line: KaraokeLine,
) => {
  if (currentTime > line.start + line.duration) return 100;
  if (currentTime < line.start) return 0;
  return ((currentTime - line.start) / line.duration) * 100;
};
