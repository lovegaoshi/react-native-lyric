# react-native-lyric

lyric,lrc,karaoke

Demo app

`cd example; yarn; yarn android`

<p align="center">
<img src="/introl.gif" height="500" />
</p>

## Installation

```sh
npm install react-native-lyric
```

## Usage

```js
import React, { useCallback } from 'react';
import { Text } from 'react-native';
import { Lyric } from 'react-native-lyric';

const Lyric = ({ lrc, currentTime }) => {
  const lineRenderer = useCallback(
    ({ lrcLine: { millisecond, content }, index, active }) => (
      <Text
        style={{ textAlign: 'center', color: active ? 'white' : 'gray' }}>
        {content}
      </Text>
    ),
    [],
  );

  return (
    <Lyric
      style={{ height: 500 }}
      lrc={lrc}
      currentTime={currentTime}
      lineHeight={16}
      lineRenderer={lineRenderer}
    />
  );
};

export default Lyric;
// ...

```
### TTML / `@applemusic-like-lyrics/lyric` conversion

Parsed `LrcLine[]` can be converted for
[`@applemusic-like-lyrics/lyric`](https://github.com/amll-dev/applemusic-like-lyrics)
in two equivalent ways (shared line sorting/end-time inference):

```js
import { parser, parse2TTML, toAmllLyricLines } from 'react-native-lyric';

const lrcLines = parser(lrc);

parse2TTML(lrcLines); // TTML XML string for AMLL's parseTTML
// (stringifyTTML is kept as a deprecated alias of parse2TTML)

toAmllLyricLines(lrcLines); // AMLL LyricLine[] directly, no XML/DOMParser needed
```

`toAmllLyricLines` preserves per-word `karaokeLines` timing as AMLL
`words[]`; for plain lines its output deep-equals AMLL `parseLrc`
output for the same source. The TTML round-trip collapses whitespace
and drops word timing. Its return type `AmllLyricLine` is
structurally identical to AMLL's `LyricLine`.

### Spring renderer: Reanimated or Skia

`SpringLyric` (used when `spring` is set on `Lrc`) has two interchangeable
implementations:

- **Reanimated** (default): lines are React Native views animated with
  Reanimated springs. Supports custom `lineRenderer`s.
- **Skia**: lines are drawn as paragraphs on a single
  [`@shopify/react-native-skia`](https://shopify.github.io/react-native-skia/)
  `Canvas`; spring offsets are applied as Skia group transforms, and the
  karaoke sweep is a `LinearGradient` painted into the text (per word for
  real karaoke lines, per line for fake karaoke) instead of masked views.

Enable Skia with the `useSkia` flag:

```tsx
<Lrc spring useSkia lrc={lrc} currentTime={currentTime} karaokeMode={KaraokeMode.Karaoke} />
```

`@shopify/react-native-skia` is an **optional** peer dependency. The package
checks for it at runtime (`isSkiaAvailable()` is exported for convenience):
if Skia is not installed, `useSkia` silently falls back to the Reanimated
implementation. You can also import either implementation directly:
`SpringLyricSkia` / `SpringLyricReanimated`.

Skia-mode caveats:

- Text is rendered natively by Skia, so a custom `lineRenderer` is ignored
  (a dev warning is logged). Use the Skia-only `fontFamily` / `fontWeight`
  props to style the text instead.
- `useSkia` only affects spring mode; the default (`LegendList`) renderer
  still uses masked views for karaoke.
- Metro resolves static `require` calls at bundle time. If you do **not**
  install Skia, stub it in your metro config so bundling succeeds, e.g.
  `resolver.extraNodeModules: { '@shopify/react-native-skia': require.resolve('./skia-stub.js') }`
  with `module.exports = {}` in the stub. This is only needed when Skia is
  absent; apps that install Skia need no configuration.

### `lyric` Props

| prop                      | description                                                                          | type                                                                                                             | default                                                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| spring                    | use the spring-animated renderer instead of the default list                         | boolean                                                                                                          | false                                                                                                                            |
| useSkia                   | spring mode only: use the Skia renderer (falls back to Reanimated without Skia)        | boolean                                                                                                          | false                                                                                                                            |
| fontFamily / fontWeight   | spring + Skia mode only: text font family / weight (100-900)                           | string / number                                                                                                  | system font / 400                                                                                                                |
| lrc                       | lrc string                                                                           | string                                                                                                           | required                                                                                                                         |
| lineRenderer              | lrc line render method                                                               | ({ lrcLine: { id: string, millisecond: number, content: string }, index: number, active: boolean }) => ReactNode | ({ lrcLine: { content }, active }) => (<Text style={{ textAlign: 'center', color: active ? 'green' : '#666' }}>{content}</Text>) |
| currentTime               | current time                                                                         | number, **millisecond**                                                                                          | 0                                                                                                                                |
| autoScroll                | whether auto scroll                                                                  | boolean                                                                                                          | true                                                                                                                             |
| autoScrollAfterUserScroll | auto scroll after user scroll                                                        | number, **millisecond**                                                                                          | 6000                                                                                                                             |
| onCurrentLineChange       | when current line change                                                             | ({ index: number, lrcLine: { id: string, millisecond: number, content: string } \| null }) => void               | null                                                                                                                             |
| lineHeight                | lrc line height                                                                      | number                                                                                                           | 16                                                                                                                               |
| activeLineHeight          | active lrc line height                                                               | number                                                                                                           | `lineHeight`                                                                                                                     |
| height                    | lrc container height                                                                 | number                                                                                                           | 500                                                                                                                              |
| `other props`             | other react-native [ScrollView](https://reactnative.dev/docs/scrollview#props) Props | -                                                                                                                | -                                                                                                                                |

### `lyric` Methods

| method              | description                                | type                                                                                           |
| ------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| scrollToCurrentLine | scroll to current line and set auto scroll | () => void                                                                                     |
| getCurrentLine      | get the current lrc line                   | () => { lrcLine: { id: string, millisecond: number, content: string } \| null, index: number } |

