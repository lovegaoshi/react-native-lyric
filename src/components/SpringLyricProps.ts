import type { StyleProp, ViewStyle } from "react-native";

import type { KaraokeMode, LrcLine } from "../constant";
import type { LineRendererProps } from "./LrcLine";
import type { LrcCommonProps } from "./LrcProps";

/**
 * Props shared by both `SpringLyric` implementations (Reanimated and Skia)
 * and by the `SpringLyric` dispatcher that selects between them.
 */
export interface SpringLyricProps extends LrcCommonProps {
  /** lrc string */
  lrc: string;
  /**
   * lrc line render. Used by the Reanimated implementation only; the Skia
   * implementation renders text natively (see `fontFamily`/`fontWeight`)
   * because arbitrary React views cannot be drawn inside a Skia `Canvas`.
   */
  lineRenderer: (props: LineRendererProps) => React.JSX.Element;
  /** audio currentTime, millisecond */
  currentTime?: number;
  /** whether auto scroll to active line */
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
  onPress?: () => void;
  onLinePress?: (l: LrcLine) => void;
  karaokeOnColor?: string;
  karaokeOffColor?: string;
  karaokeMode?: KaraokeMode;
  lapsedAsActiveColor?: boolean;
  scrollToViewPosition?: number;
  lyricPaddingHorizontal?: number;
  lrcLineList: LrcLine[];
  /**
   * Enable the Skia implementation of `SpringLyric`. Defaults to `false`
   * (Reanimated). When `true` but `react-native-skia` (v3) / `@shopify/react-native-skia` (v2) is not
   * installed, the Reanimated implementation is used as a fallback.
   */
  useSkia?: boolean;
  /** Skia implementation only: font family name for the rendered text. */
  fontFamily?: string;
  /** Skia implementation only: font weight (100-900) for the rendered text. */
  fontWeight?: number;
  [key: string]: any;
}

export interface SpringLyricRef {
  getCurrentLine: () => {
    index: number;
    lrcLine: LrcLine | null;
  };
}
