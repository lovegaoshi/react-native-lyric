import type { LrcLine } from "../../constant";
import getRandomString from "../getRandomString";

export enum Source {
  Lrc = "Lrc",
  Krc = "Krc",
  Qrc = "Qrc",
  Yrc = "Yrc",
  YTxml = "YTxml",
}

export default (
  lrcLineList: LrcLine[],
  unformattedLrc: string[],
  showUnformatted = true,
): LrcLine[] => {
  const sortedLrcs = lrcLineList.sort((a, b) => a.millisecond - b.millisecond);
  return showUnformatted && sortedLrcs.length === 0
    ? unformattedLrc.map((content) => ({
        id: getRandomString(),
        millisecond: 0,
        content,
      }))
    : sortedLrcs.map((lrcLine, i) => ({
        ...lrcLine,
        // Last line has no next line: leave duration undefined instead of NaN
        // (`undefined - millisecond` would be NaN).
        duration:
          lrcLine.duration ??
          (sortedLrcs[i + 1]
            ? sortedLrcs[i + 1].millisecond - lrcLine.millisecond
            : undefined),
      }));
};
