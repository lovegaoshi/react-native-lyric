import parseLrc from "./parseLrc";
import parseKrc from "./parseKrc";
import parseQrc from "./parseQrc";
import parseYrc from "./parseYrc";
import parseYTxml from "./parseYTxml";
import type { LrcLine } from "../../constant";
import { Source } from "./parseHelper";
import { stringifyTTML } from "./parseTTML";

export type { LrcLine };

export default (lrc: string, showUnformatted = true, source?: Source) => {
  const parse = () => {
    switch (source) {
      case Source.Lrc:
        return parseLrc(lrc, showUnformatted);
      case Source.Krc:
        return parseKrc(lrc, showUnformatted);
      case Source.Qrc:
        return parseQrc(lrc, showUnformatted);
      case Source.Yrc:
        return parseYrc(lrc, showUnformatted);
      case Source.YTxml:
        return parseYTxml(lrc, showUnformatted);
      default:
        const parsedLrc = [];
        for (const parser of [parseKrc, parseQrc, parseYrc, parseYTxml]) {
          const result = parser(lrc, false);
          if (result.length > 0 && (result[0].karaokeLines?.length ?? 0) > 0)
            return result;
          if (result.length > 0) parsedLrc.push(result);
        }
        return parsedLrc.length > 0
          ? parsedLrc[0]
          : parseLrc(lrc, showUnformatted);
    }
  };
  return parse().filter((v) => v.content.trim() !== "");
};

export { stringifyTTML };