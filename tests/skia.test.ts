/**
 * Tests for the optional-Skia detection in `src/util/skia.ts`.
 *
 * The module under test caches its result at module scope, so each case
 * resets the module registry and re-requires it with a different mock.
 */
describe("skia detection", () => {
  beforeEach(() => {
    jest.resetModules();
    jest.dontMock("@shopify/react-native-skia");
  });

  afterEach(() => {
    jest.dontMock("@shopify/react-native-skia");
    jest.resetModules();
  });

  test("returns the module when Skia is installed", () => {
    const fakeSkia = { Canvas: () => null, Skia: { Color: () => [] } };
    jest.doMock("@shopify/react-native-skia", () => fakeSkia);

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { loadSkia, isSkiaAvailable } = require("../src/util/skia");

    expect(loadSkia()).toBe(fakeSkia);
    expect(isSkiaAvailable()).toBe(true);
  });

  test("returns null (fallback) when Skia is not installed", () => {
    jest.doMock("@shopify/react-native-skia", () => {
      throw new Error("Cannot find module '@shopify/react-native-skia'");
    });

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { loadSkia, isSkiaAvailable } = require("../src/util/skia");

    expect(loadSkia()).toBeNull();
    expect(isSkiaAvailable()).toBe(false);
  });

  test("caches the failed load instead of retrying the require", () => {
    const throwingMock = jest.fn(() => {
      throw new Error("missing");
    });
    jest.doMock("@shopify/react-native-skia", throwingMock);

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { loadSkia } = require("../src/util/skia");

    expect(loadSkia()).toBeNull();
    expect(loadSkia()).toBeNull();
    expect(throwingMock).toHaveBeenCalledTimes(1);
  });
});
