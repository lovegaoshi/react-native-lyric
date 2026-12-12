/**
 * Tests for the optional-Skia detection in `src/util/skia.ts`.
 *
 * Detection tries `react-native-skia` (v3) first, then
 * `@shopify/react-native-skia` (v2, as bundled with Expo Go), and
 * validates the loaded module's shape. The module under test caches its
 * result at module scope, so each case resets the module registry and
 * re-requires it with different mocks.
 */

const fakeSkiaModule = () => ({
  Canvas: () => null,
  Skia: {
    Color: () => [],
    Paint: () => ({}),
    Shader: { MakeLinearGradient: () => ({}) },
    ParagraphBuilder: { Make: () => ({}) },
  },
});

function mockMissing(name: string) {
  jest.doMock(
    name,
    () => {
      throw new Error(`Cannot find module '${name}'`);
    },
    { virtual: true },
  );
}

function loadUtil() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("../src/util/skia");
}

describe("skia detection", () => {
  beforeEach(() => {
    jest.resetModules();
  });

  afterEach(() => {
    jest.resetModules();
  });

  test("prefers the v3 package name when both are installed", () => {
    const v3 = fakeSkiaModule();
    const v2 = fakeSkiaModule();
    jest.doMock("react-native-skia", () => v3, { virtual: true });
    jest.doMock("@shopify/react-native-skia", () => v2);

    const { loadSkia, getSkiaPackageName, isSkiaAvailable } = loadUtil();

    expect(loadSkia()).toBe(v3);
    expect(getSkiaPackageName()).toBe("react-native-skia");
    expect(isSkiaAvailable()).toBe(true);
  });

  test("falls back to the v2 package name when v3 is not installed", () => {
    const v2 = fakeSkiaModule();
    mockMissing("react-native-skia");
    jest.doMock("@shopify/react-native-skia", () => v2);

    const { loadSkia, getSkiaPackageName, isSkiaAvailable } = loadUtil();

    expect(loadSkia()).toBe(v2);
    expect(getSkiaPackageName()).toBe("@shopify/react-native-skia");
    expect(isSkiaAvailable()).toBe(true);
  });

  test("returns null (fallback) when neither package is installed", () => {
    mockMissing("react-native-skia");
    mockMissing("@shopify/react-native-skia");

    const { loadSkia, getSkiaPackageName, isSkiaAvailable } = loadUtil();

    expect(loadSkia()).toBeNull();
    expect(getSkiaPackageName()).toBeNull();
    expect(isSkiaAvailable()).toBe(false);
  });

  test("rejects modules without the expected Skia shape and tries the next name", () => {
    const v2 = fakeSkiaModule();
    // e.g. an empty Metro stub resolved under the v3 name
    jest.doMock("react-native-skia", () => ({}), { virtual: true });
    jest.doMock("@shopify/react-native-skia", () => v2);

    const { loadSkia, getSkiaPackageName } = loadUtil();

    expect(loadSkia()).toBe(v2);
    expect(getSkiaPackageName()).toBe("@shopify/react-native-skia");
  });

  test("caches the result instead of retrying the requires", () => {
    const throwingV3 = jest.fn(() => {
      throw new Error("missing v3");
    });
    const throwingV2 = jest.fn(() => {
      throw new Error("missing v2");
    });
    jest.doMock("react-native-skia", throwingV3, { virtual: true });
    jest.doMock("@shopify/react-native-skia", throwingV2);

    const { loadSkia } = loadUtil();

    expect(loadSkia()).toBeNull();
    expect(loadSkia()).toBeNull();
    expect(throwingV3).toHaveBeenCalledTimes(1);
    expect(throwingV2).toHaveBeenCalledTimes(1);
  });
});
