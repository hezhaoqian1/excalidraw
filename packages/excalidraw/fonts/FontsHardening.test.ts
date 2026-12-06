import { afterEach, describe, expect, it, vi } from "vitest";

import * as commonModule from "@excalidraw/common";
import {
  CJK_HAND_DRAWN_FALLBACK_FONT,
  FONT_FAMILY,
  FONT_FAMILY_FALLBACKS,
} from "@excalidraw/common";
import { newTextElement } from "@excalidraw/element";

import type { FontFamilyValues } from "@excalidraw/element/types";

import * as subsetMainModule from "../subset/subset-main";

import { ExcalidrawFontFace } from "./ExcalidrawFontFace";
import { Fonts } from "./Fonts";

type ExcalidrawFontFaceInternals = {
  normalizeBaseUrl: (baseUrl: string) => string | null;
  createUrls: (uri: string, assetPath?: string | string[]) => URL[] | string[];
};

const fontFaceStatics =
  ExcalidrawFontFace as unknown as ExcalidrawFontFaceInternals;

const createText = (text: string, fontFamily: FontFamilyValues) =>
  newTextElement({
    x: 0,
    y: 0,
    text,
    fontFamily,
  });

describe("Wave 14 #124: ExcalidrawFontFace & Fonts hardening", () => {
  const originalLocationDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "location",
  );

  const setGlobalLocation = (value: unknown) => {
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      writable: true,
      value,
    });
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (originalLocationDescriptor) {
      Object.defineProperty(globalThis, "location", originalLocationDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).location;
    }
  });

  describe("ExcalidrawFontFace Worker / SSR URL & asset-path hardening", () => {
    it("constructs ExcalidrawFontFace without window (Worker/SSR) and handles protocol edge cases cleanly", () => {
      vi.stubGlobal("window", undefined);

      // Bundled relative asset path works without `window`
      const bundled = new ExcalidrawFontFace("TestFont", "/fonts/test.woff2");
      expect(bundled.urls.length).toBeGreaterThanOrEqual(2);
      expect(bundled.urls[0].toString()).toContain("fonts/test.woff2");

      // Relative filename starting with "http" or "data" must NOT be mistaken for a URL scheme
      const httpNamed = new ExcalidrawFontFace(
        "TestFont",
        "http-custom-font.woff2",
      );
      expect(httpNamed.urls.length).toBeGreaterThanOrEqual(2);
      expect(httpNamed.urls[0].toString()).toContain("http-custom-font.woff2");

      const dataNamed = new ExcalidrawFontFace(
        "TestFont",
        "data-custom-font.woff2",
      );
      expect(dataNamed.urls.length).toBeGreaterThanOrEqual(2);
      expect(dataNamed.urls[0]).toBeInstanceOf(URL);

      // Genuine http(s):// and data: URIs still work as single URLs
      const remote = new ExcalidrawFontFace(
        "TestFont",
        "https://cdn.example.com/font.woff2",
      );
      expect(remote.urls).toHaveLength(1);
      expect(remote.urls[0].toString()).toBe(
        "https://cdn.example.com/font.woff2",
      );

      const dataUrl = new ExcalidrawFontFace(
        "TestFont",
        "data:font/woff2;base64,AAAA",
      );
      expect(dataUrl.urls).toEqual(["data:font/woff2;base64,AAAA"]);
    });

    it("resolves relative base URLs in Worker via globalThis.location.origin and skips unresolvable/opaque/invalid base URLs without throwing", () => {
      vi.stubGlobal("window", undefined);

      // 1. Worker with valid globalThis.location.origin resolves relative paths
      setGlobalLocation({ origin: "https://worker.example.com" });
      expect(fontFaceStatics.normalizeBaseUrl("/assets")).toBe(
        "https://worker.example.com/assets/",
      );
      expect(fontFaceStatics.normalizeBaseUrl("./assets/")).toBe(
        "https://worker.example.com/assets/",
      );
      expect(fontFaceStatics.normalizeBaseUrl("/")).toBe(
        "https://worker.example.com/",
      );

      // 2. Absolute base URL works even with undefined location (Node SSR)
      setGlobalLocation(undefined);
      expect(
        fontFaceStatics.normalizeBaseUrl("https://cdn.example.com/excalidraw"),
      ).toBe("https://cdn.example.com/excalidraw/");

      // 3. Relative base URL with undefined or opaque "null" origin returns null instead of throwing
      expect(fontFaceStatics.normalizeBaseUrl("/assets")).toBeNull();
      expect(fontFaceStatics.normalizeBaseUrl("./assets")).toBeNull();

      setGlobalLocation({ origin: "null" });
      expect(fontFaceStatics.normalizeBaseUrl("/assets")).toBeNull();

      // 4. Empty or malformed base URL returns null instead of throwing
      expect(fontFaceStatics.normalizeBaseUrl("")).toBeNull();
      expect(
        fontFaceStatics.normalizeBaseUrl("not a valid base url"),
      ).toBeNull();

      // 5. Array EXCALIDRAW_ASSET_PATH skips unresolvable/invalid entries and retains valid CDN + fallback URL
      setGlobalLocation(undefined);
      const urls = fontFaceStatics.createUrls("/fonts/test.woff2", [
        "/relative-in-ssr",
        "",
        "not a valid url",
        "https://cdn.example.com/assets",
      ]);
      expect(urls.map((u) => u.toString())).toEqual([
        "https://cdn.example.com/assets/fonts/test.woff2",
        expect.stringContaining("fonts/test.woff2"),
      ]);
    });
  });

  describe("ExcalidrawFontFace toCSS & CSS Fonts Level 4 unicodeRange hardening", () => {
    const createMockedFontFace = (unicodeRange: string) => {
      const ff = new ExcalidrawFontFace(
        "TestFont",
        "https://cdn.example.com/test.woff2",
      );
      (ff.fontFace as { unicodeRange: string }).unicodeRange = unicodeRange;
      vi.spyOn(ff, "getContent").mockResolvedValue(
        "data:font/woff2;base64,MOCK",
      );
      return ff;
    };

    it("supports CSS wildcard ranges (U+4??, U+00??), lowercase u+ prefixes, and whitespace/trailing commas", async () => {
      // Wildcard U+4?? => U+0400-04FF (Cyrillic)
      const cyrillic = createMockedFontFace("U+4??");
      expect(await cyrillic.toCSS("А")).toContain("@font-face");
      expect(cyrillic.toCSS("A")).toBeUndefined();

      // Wildcard U+00?? => U+0000-00FF (Latin-1)
      const latin1 = createMockedFontFace("U+00??");
      expect(await latin1.toCSS("Z")).toContain("@font-face");
      expect(latin1.toCSS("你")).toBeUndefined();

      // Lowercase u+ prefix + whitespace + trailing comma
      const lower = createMockedFontFace("  u+0041-005a , , u+0030, ");
      expect(await lower.toCSS("M")).toContain("@font-face");
      expect(await lower.toCSS("0")).toContain("@font-face");
      expect(lower.toCSS("m")).toBeUndefined();
    });

    it("handles empty characters, 'all', empty/undefined unicodeRange, and malformed/out-of-range tokens without SyntaxError", async () => {
      const allRange = createMockedFontFace("all");
      expect(allRange.toCSS("")).toBeUndefined();
      expect(await allRange.toCSS("A")).toContain("@font-face");

      const emptyRange = createMockedFontFace("");
      expect(emptyRange.toCSS("")).toBeUndefined();
      expect(await emptyRange.toCSS("A")).toContain("@font-face");

      // Reversed range, > 0x10FFFF codepoint, and garbage fall back safely instead of throwing SyntaxError
      const reversed = createMockedFontFace("U+005A-0041");
      expect(await reversed.toCSS("A")).toContain("@font-face");

      const outOfRange = createMockedFontFace("U+110000");
      expect(await outOfRange.toCSS("A")).toContain("@font-face");

      const wildcardClamped = createMockedFontFace("U+1?????");
      expect(wildcardClamped.toCSS("A")).toBeUndefined();

      const garbage = createMockedFontFace("not-a-unicode-range");
      expect(await garbage.toCSS("A")).toContain("@font-face");
    });
  });

  describe("Fonts.generateFontFaceDeclarations multi-hand-drawn CJK fallback", () => {
    it("includes Xiaolai when an earlier hand-drawn family is ASCII-only and a later hand-drawn family has CJK, and merges CJK chars across all hand-drawn families", async () => {
      // Ensure registry is initialized before spying
      void Fonts.registered;

      const fallbacksSpy = vi
        .spyOn(commonModule, "getFontFamilyFallbacks")
        .mockImplementation((fontFamily: number) => {
          if (
            fontFamily === FONT_FAMILY.Virgil ||
            fontFamily === FONT_FAMILY.Excalifont
          ) {
            return [CJK_HAND_DRAWN_FALLBACK_FONT];
          }
          return [];
        });

      const recorded: Array<{ family: string; chars: string }> = [];
      const toCssSpy = vi
        .spyOn(ExcalidrawFontFace.prototype, "toCSS")
        .mockImplementation(function (this: ExcalidrawFontFace, chars: string) {
          recorded.push({ family: this.fontFace.family, chars });
          return Promise.resolve(
            `@font-face { font-family: ${this.fontFace.family}; /* ${chars} */ }`,
          );
        });

      try {
        // Case A: Virgil has ASCII only ("Hello"), Excalifont has CJK ("你好")
        const elementsA = [
          createText("Hello", FONT_FAMILY.Virgil),
          createText("你好", FONT_FAMILY.Excalifont),
        ];
        await Fonts.generateFontFaceDeclarations(elementsA);

        const xiaolaiCallsA = recorded.filter(
          (entry) => entry.family === CJK_HAND_DRAWN_FALLBACK_FONT,
        );
        expect(xiaolaiCallsA.length).toBeGreaterThan(0);
        expect(Array.from(xiaolaiCallsA[0].chars).sort()).toEqual(
          ["你", "好"].sort(),
        );

        // Case B: Virgil has CJK ("甲乙") AND Excalifont has CJK ("丙丁") -> Xiaolai receives ALL 4 glyphs
        recorded.length = 0;
        const elementsB = [
          createText("甲乙", FONT_FAMILY.Virgil),
          createText("丙丁", FONT_FAMILY.Excalifont),
        ];
        await Fonts.generateFontFaceDeclarations(elementsB);

        const xiaolaiCallsB = recorded.filter(
          (entry) => entry.family === CJK_HAND_DRAWN_FALLBACK_FONT,
        );
        expect(xiaolaiCallsB.length).toBeGreaterThan(0);
        expect(Array.from(xiaolaiCallsB[0].chars).sort()).toEqual(
          ["甲", "乙", "丙", "丁"].sort(),
        );

        // Case C: Fallback family already present in elements -> merges chars without duplicating family
        recorded.length = 0;
        const xiaolaiId = FONT_FAMILY_FALLBACKS[
          CJK_HAND_DRAWN_FALLBACK_FONT
        ] as unknown as FontFamilyValues;
        const xiaolaiFaceCount =
          Fonts.registered.get(xiaolaiId)!.fontFaces.length;
        const elementsC = [
          createText("甲", xiaolaiId),
          createText("乙", FONT_FAMILY.Excalifont),
        ];
        await Fonts.generateFontFaceDeclarations(elementsC);

        const xiaolaiCallsC = recorded.filter(
          (entry) => entry.family === CJK_HAND_DRAWN_FALLBACK_FONT,
        );
        // Should only iterate Xiaolai's fontFaces ONCE (not duplicated via unshift)
        expect(xiaolaiCallsC).toHaveLength(xiaolaiFaceCount);
        expect(Array.from(xiaolaiCallsC[0].chars).sort()).toEqual(
          ["甲", "乙"].sort(),
        );
      } finally {
        fallbacksSpy.mockRestore();
        toCssSpy.mockRestore();
      }
    });
  });

  describe("ExcalidrawFontFace caching, canonicalization, and failure eviction", () => {
    const createWoff2Buffer = (seed = 1): ArrayBuffer => {
      const buf = new ArrayBuffer(16);
      const view = new Uint8Array(buf);
      for (let i = 0; i < view.length; i++) {
        view[i] = (seed + i) % 256;
      }
      return buf;
    };

    it("caches compiled unicodeRangeRegex per instance and invalidates when fontFace.unicodeRange mutates", async () => {
      const ff = new ExcalidrawFontFace(
        "CacheRangeFont",
        "https://cdn.example.com/range.woff2",
      );
      (ff.fontFace as { unicodeRange: string }).unicodeRange = "U+0041-005A";
      vi.spyOn(ff, "getContent").mockResolvedValue(
        "data:font/woff2;base64,RANGE",
      );

      const internals = ff as unknown as {
        getUnicodeRangeRegex: () => RegExp;
      };

      const regex1 = internals.getUnicodeRangeRegex();
      const regex2 = internals.getUnicodeRangeRegex();
      expect(regex1).toBe(regex2);
      expect(await ff.toCSS("A")).toContain("@font-face");
      expect(ff.toCSS("А")).toBeUndefined();

      // Mutating unicodeRange must invalidate the cached regex cleanly
      (ff.fontFace as { unicodeRange: string }).unicodeRange = "U+0400-04FF";
      const regex3 = internals.getUnicodeRangeRegex();
      expect(regex3).not.toBe(regex1);
      expect(ff.toCSS("A")).toBeUndefined();
      expect(await ff.toCSS("А")).toContain("@font-face");
    });

    it("canonicalizes and deduplicates codepoints in getContent and hits subset cache across equivalent & concurrent calls", async () => {
      const ff = new ExcalidrawFontFace(
        "CanonFont",
        "https://cdn.example.com/canon.woff2",
      );
      const fontBuffer = createWoff2Buffer(7);
      const fetchSpy = vi.spyOn(ff, "fetchFont").mockResolvedValue(fontBuffer);
      const subsetSpy = vi
        .spyOn(subsetMainModule, "subsetWoff2GlyphsByCodepoints")
        .mockImplementation(
          async (_buf, cps) => `data:font/woff2;base64,CP_${cps.join("_")}`,
        );

      // Concurrent equivalent calls ([65, 66] and [66, 65, 65]) share one fetch and one subset
      const callerInput = [66, 65, 65];
      const [res1, res2] = await Promise.all([
        ff.getContent([65, 66]),
        ff.getContent(callerInput),
      ]);
      // Subsequent repeat call with reordered duplicates also hits cache
      const res3 = await ff.getContent([66, 65, 66, 65]);

      expect(callerInput).toEqual([66, 65, 65]);
      expect(res1).toBe("data:font/woff2;base64,CP_65_66");
      expect(res2).toBe(res1);
      expect(res3).toBe(res1);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(subsetSpy).toHaveBeenCalledTimes(1);
      expect(subsetSpy).toHaveBeenCalledWith(fontBuffer, [65, 66]);
    });

    it("reuses cached fetched WOFF2 ArrayBuffer across distinct codepoint sets without damaging buffer", async () => {
      const ff = new ExcalidrawFontFace(
        "ReuseBufFont",
        "https://cdn.example.com/reuse.woff2",
      );
      const fontBuffer = createWoff2Buffer(11);
      const fetchSpy = vi.spyOn(ff, "fetchFont").mockResolvedValue(fontBuffer);
      const observedLengths: number[] = [];
      const subsetSpy = vi
        .spyOn(subsetMainModule, "subsetWoff2GlyphsByCodepoints")
        .mockImplementation(async (buf, cps) => {
          observedLengths.push(buf.byteLength);
          return `data:font/woff2;base64,CP_${cps.join("_")}`;
        });

      const resA = await ff.getContent([65]);
      const resB = await ff.getContent([66]);

      expect(resA).toBe("data:font/woff2;base64,CP_65");
      expect(resB).toBe("data:font/woff2;base64,CP_66");
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(subsetSpy).toHaveBeenCalledTimes(2);
      expect(observedLengths).toEqual([16, 16]);
      expect(fontBuffer.byteLength).toBe(16);
    });

    it("never caches failed fetches or fallback URLs and recovers cleanly when fetch later succeeds", async () => {
      const consoleErrSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      // Case A: HTTP URL font face fails transiently -> fallback URL returned -> recovers on retry
      const httpFace = new ExcalidrawFontFace(
        "RecoverHttpFont",
        "https://cdn.example.com/recover.woff2",
      );
      const fontBuffer = createWoff2Buffer(21);
      const httpFetchSpy = vi
        .spyOn(httpFace, "fetchFont")
        .mockRejectedValueOnce(new Error("transient network error"))
        .mockResolvedValueOnce(fontBuffer);
      const subsetSpy = vi
        .spyOn(subsetMainModule, "subsetWoff2GlyphsByCodepoints")
        .mockResolvedValue("data:font/woff2;base64,RECOVERED");

      const firstHttp = await httpFace.getContent([65]);
      expect(firstHttp).toBe("https://cdn.example.com/recover.woff2");

      const secondHttp = await httpFace.getContent([65]);
      expect(secondHttp).toBe("data:font/woff2;base64,RECOVERED");
      expect(httpFetchSpy).toHaveBeenCalledTimes(2);
      expect(subsetSpy).toHaveBeenCalledTimes(1);

      // Case B: data: URI font face whose subsetting throws -> fallback data URI must NOT be cached
      const dataFace = new ExcalidrawFontFace(
        "RecoverDataFont",
        "data:font/woff2;base64,RAW_FALLBACK",
      );
      vi.spyOn(dataFace, "fetchFont").mockResolvedValue(fontBuffer);
      subsetSpy
        .mockRejectedValueOnce(new Error("transient subset failure"))
        .mockResolvedValueOnce("data:font/woff2;base64,SUBSETTED_OK");

      const firstData = await dataFace.getContent([65]);
      expect(firstData).toBe("data:font/woff2;base64,RAW_FALLBACK");

      const secondData = await dataFace.getContent([65]);
      expect(secondData).toBe("data:font/woff2;base64,SUBSETTED_OK");

      consoleErrSpy.mockRestore();
    });

    it("evicts least-recently-used subset entries once cache exceeds 32 entries", async () => {
      const ff = new ExcalidrawFontFace(
        "LruFont",
        "https://cdn.example.com/lru.woff2",
      );
      const fontBuffer = createWoff2Buffer(33);
      const fetchSpy = vi.spyOn(ff, "fetchFont").mockResolvedValue(fontBuffer);
      const subsetSpy = vi
        .spyOn(subsetMainModule, "subsetWoff2GlyphsByCodepoints")
        .mockImplementation(
          async (_buf, cps) => `data:font/woff2;base64,LRU_${cps.join("_")}`,
        );

      // Fill all 32 slots: [1] .. [32]
      for (let cp = 1; cp <= 32; cp++) {
        await ff.getContent([cp]);
      }
      expect(subsetSpy).toHaveBeenCalledTimes(32);

      // Touch [1] to refresh recency -> [2] becomes LRU
      await ff.getContent([1]);
      expect(subsetSpy).toHaveBeenCalledTimes(32);

      // Insert 33rd distinct codepoint -> must evict [2], NOT [1]
      await ff.getContent([33]);
      expect(subsetSpy).toHaveBeenCalledTimes(33);

      // [1] must still be cached (hit)
      await ff.getContent([1]);
      expect(subsetSpy).toHaveBeenCalledTimes(33);

      // [2] was evicted (miss -> re-subsets), while font buffer stays cached (1 fetch total)
      await ff.getContent([2]);
      expect(subsetSpy).toHaveBeenCalledTimes(34);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });
});
