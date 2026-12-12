/**
 * Optional Skia detection, covering both published package names:
 *
 * 1. `react-native-skia` — v3 (the Shopify scope was dropped in v3;
 *    `@shopify/react-native-skia` stops at 2.14).
 * 2. `@shopify/react-native-skia` — v2, still bundled with Expo Go, so
 *    Expo Go apps keep working through the v2 name.
 *
 * The drawing API used by this package (Canvas/Group/Paragraph, the
 * imperative `Skia` object, shaders and paints) is the same in v2 and
 * v3, so the loaded module is used interchangeably; `SkiaModule` below
 * resolves to the v3 types when `react-native-skia` is installed, else
 * the v2 types (else `any`).
 *
 * Skia is an optional peer dependency: when neither package is installed
 * (or loads), callers fall back to the Reanimated implementation of
 * `SpringLyric`. The module is loaded lazily on first use and the result
 * (including a failed load) is cached, so the check runs at most once.
 *
 * Note for Metro users: the requires above are string literals in
 * try/catch (Metro rejects dynamic requires). On Metro versions that
 * fail bundle-time resolution for a missing optional package, stub the
 * absent name(s) in your metro config — see the README ("Skia renderer"
 * section).
 */

// Type-only references to the optional peers (v3 preferred, then v2).
// Erased at runtime; the ts-ignores keep typechecking working in apps
// that have not installed either package (the missing import then
// resolves to `any`, which the conditional below detects).
// @ts-ignore - optional peer dependency, may not be installed
import type * as SkiaV3Module from "react-native-skia";
// @ts-ignore - optional peer dependency, may not be installed
import type * as SkiaV2Module from "@shopify/react-native-skia";

/** `true` iff `T` is `any` (detects a suppressed missing-module import). */
type IsAny<T> = 0 extends 1 & T ? true : false;

/**
 * The Skia module type: v3 (`react-native-skia`) when installed, else
 * v2 (`@shopify/react-native-skia`), else `any`.
 */
export type SkiaModule = IsAny<typeof SkiaV3Module> extends true
  ? typeof SkiaV2Module
  : typeof SkiaV3Module;

/** Package names tried, in order, when loading Skia. */
export const SKIA_PACKAGE_NAMES = [
  "react-native-skia",
  "@shopify/react-native-skia",
] as const;

export type SkiaPackageName = (typeof SKIA_PACKAGE_NAMES)[number];

interface LoadedSkia {
  module: SkiaModule;
  packageName: SkiaPackageName;
}

let cachedSkia: LoadedSkia | null | undefined;

/**
 * Minimal shape check: a usable Skia module must expose the `Skia`
 * imperative object (with the factories this package uses) and the
 * `Canvas` component. This rejects empty Metro stubs and unrelated
 * modules that happen to resolve under these names.
 */
function looksUsable(mod: unknown): mod is SkiaModule {
  if (mod == null || typeof mod !== "object") return false;
  const m = mod as Record<string, unknown>;
  if (!("Canvas" in m)) return false;
  const skia = m.Skia as Record<string, unknown> | undefined;
  if (skia == null || typeof skia !== "object") return false;
  return "ParagraphBuilder" in skia && "Shader" in skia && "Paint" in skia;
}

function tryLoad(packageName: SkiaPackageName): SkiaModule | null {
  try {
    // NOTE: both requires must stay string literals. Metro statically
    // collects `require` calls and rejects dynamic ones ("Dynamic
    // require ... not supported by Metro"), so the candidate name
    // cannot be passed through a variable here.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = (
      packageName === "react-native-skia"
        ? require("react-native-skia")
        : require("@shopify/react-native-skia")
    ) as unknown;
    return looksUsable(mod) ? mod : null;
  } catch {
    return null;
  }
}

function loadSkiaInternal(): LoadedSkia | null {
  for (const packageName of SKIA_PACKAGE_NAMES) {
    const mod = tryLoad(packageName);
    if (mod != null) {
      return { module: mod, packageName };
    }
  }
  return null;
}

/**
 * Loads Skia if installed — `react-native-skia` (v3) first, then
 * `@shopify/react-native-skia` (v2) — otherwise returns `null`. The
 * result is cached after the first call.
 */
export function loadSkia(): SkiaModule | null {
  if (cachedSkia !== undefined) {
    return cachedSkia?.module ?? null;
  }
  cachedSkia = loadSkiaInternal();
  return cachedSkia?.module ?? null;
}

/**
 * Name of the Skia package that was loaded (`"react-native-skia"` for
 * v3, `"@shopify/react-native-skia"` for v2), or `null` if neither is
 * installed. Useful for diagnostics.
 */
export function getSkiaPackageName(): SkiaPackageName | null {
  loadSkia();
  return cachedSkia?.packageName ?? null;
}

/** Whether a usable Skia package (v3 or v2) is installed and loadable. */
export function isSkiaAvailable(): boolean {
  return loadSkia() != null;
}
