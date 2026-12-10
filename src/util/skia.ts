/**
 * Optional `@shopify/react-native-skia` detection.
 *
 * Skia is an optional peer dependency of this package: when it is not
 * installed (the `require` below throws), callers fall back to the
 * Reanimated implementation of `SpringLyric`. The module is loaded lazily
 * on first use and the result (including a failed load) is cached, so the
 * check runs at most once.
 *
 * Note for Metro users: Metro resolves static `require` calls at bundle
 * time, so apps that do not install Skia may need to stub the module in
 * their metro config — see the README ("Skia renderer" section).
 */

// Type-only reference to the optional peer. It is erased at runtime; the
// ts-ignore keeps type checking working in apps that have not installed
// Skia (where the imported type simply resolves to `any`).
// @ts-ignore - optional peer dependency, may not be installed
export type SkiaModule = typeof import("@shopify/react-native-skia");

let cachedSkia: SkiaModule | null | undefined;

/**
 * Loads `@shopify/react-native-skia` if it is installed, otherwise returns
 * `null`. The result is cached after the first call.
 */
export function loadSkia(): SkiaModule | null {
  if (cachedSkia !== undefined) {
    return cachedSkia;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedSkia = require("@shopify/react-native-skia") as SkiaModule;
  } catch {
    cachedSkia = null;
  }
  return cachedSkia;
}

/** Whether `@shopify/react-native-skia` is installed and loadable. */
export function isSkiaAvailable(): boolean {
  return loadSkia() != null;
}
