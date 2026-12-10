import React from "react";

import type {
  SpringLyricProps as Props,
  SpringLyricRef,
} from "./SpringLyricProps";
import SpringLyricReanimated from "./SpringLyricReanimated";
import { isSkiaAvailable } from "../util/skia";

/**
 * Lazily-resolved Skia implementation. The Skia module is only required
 * (via `src/util/skia.ts`) when the `useSkia` flag is set and Skia is
 * installed, so apps without `react-native-skia` (v3) / `@shopify/react-native-skia` (v2) transparently
 * fall back to the Reanimated implementation.
 *
 * The require is deferred to render time (and the availability check is
 * cached by `loadSkia`) so the Skia module is not loaded/executed unless
 * the flag is on. Note Metro still resolves the static require string at
 * bundle time — see the README for the stub needed when Skia is absent.
 */
function loadSpringLyricSkia() {
  if (!isSkiaAvailable()) {
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("./SpringLyricSkia") as {
      default: typeof SpringLyricReanimated;
    };
    return mod.default;
  } catch {
    return null;
  }
}

/**
 * Spring-animated lyric list with two interchangeable renderers:
 *
 * - Reanimated (default): lines are React Native views animated with
 *   Reanimated springs; supports custom `lineRenderer`s.
 * - Skia (`useSkia`): lines are drawn on a single Skia `Canvas` as
 *   paragraphs, with `LinearGradient` karaoke sweeps. Text is rendered
 *   natively by Skia, so `lineRenderer` is ignored in this mode (use
 *   `fontFamily`/`fontWeight` instead).
 *
 * If `useSkia` is set but `react-native-skia` (v3) / `@shopify/react-native-skia` (v2) is not installed,
 * the Reanimated implementation is used as a fallback.
 */
// @ts-expect-error
const SpringLyric = React.forwardRef<SpringLyricRef, Props>(function SpringLyric(props: Props, ref: React.Ref<SpringLyricRef>) {
  const SkiaImpl = props.useSkia ? loadSpringLyricSkia() : null;

  if (SkiaImpl) {
    return <SkiaImpl {...props} ref={ref} />;
  }
  return <SpringLyricReanimated {...props} ref={ref} />;
});

export default SpringLyric;
