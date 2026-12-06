import { promiseTry, LOCAL_FONT_PROTOCOL } from "@excalidraw/common";

import { subsetWoff2GlyphsByCodepoints } from "../subset/subset-main";

type DataURL = string;

const getAssetPath = (): string | string[] | undefined =>
  (
    globalThis as typeof globalThis & {
      EXCALIDRAW_ASSET_PATH?: string | string[];
    }
  ).EXCALIDRAW_ASSET_PATH;

export class ExcalidrawFontFace {
  public readonly urls: URL[] | DataURL[];
  public readonly fontFace: FontFace;

  private static readonly MAX_SUBSET_CACHE_ENTRIES = 32;
  private static readonly MAX_FETCHED_FONT_CACHE_ENTRIES = 8;

  private cachedUnicodeRangeRaw: string | undefined;
  private cachedUnicodeRangeRegex: RegExp | null = null;
  private readonly subsetContentCache = new Map<string, Promise<string>>();
  private readonly fetchedFontCache = new Map<string, Promise<ArrayBuffer>>();

  private static readonly ASSETS_FALLBACK_URL = `https://esm.sh/${
    import.meta.env.PKG_NAME
      ? `${import.meta.env.PKG_NAME}@${import.meta.env.PKG_VERSION}` // is provided during package build
      : "@excalidraw/excalidraw" // fallback to the latest package version (i.e. for app)
  }/dist/prod/`;

  constructor(family: string, uri: string, descriptors?: FontFaceDescriptors) {
    this.urls = ExcalidrawFontFace.createUrls(uri);

    const sources = this.urls
      .map((url) => `url(${url}) ${ExcalidrawFontFace.getFormat(url)}`)
      .join(", ");

    this.fontFace = new FontFace(family, sources, {
      display: "swap",
      style: "normal",
      weight: "400",
      ...descriptors,
    });
  }

  /**
   * Generates CSS `@font-face` definition with the (subsetted) font source as a data url for the characters within the unicode range.
   *
   * Retrieves `undefined` otherwise.
   */
  public toCSS(characters: string): Promise<string> | undefined {
    if (!characters) {
      return;
    }

    // quick exit in case the characters are not within this font face's unicode range
    if (!this.getUnicodeRangeRegex().test(characters)) {
      return;
    }

    const codepoints = Array.from(characters).map(
      (char) => char.codePointAt(0)!,
    );

    return this.getContent(codepoints).then(
      (content) =>
        `@font-face { font-family: ${this.fontFace.family}; src: url(${content}); }`,
    );
  }

  /**
   * Tries to fetch woff2 content, based on the registered urls (from first to last, treated as fallbacks).
   *
   * @returns base64 with subsetted glyphs based on the passed codepoint, last defined url otherwise
   */
  public getContent(codePoints: Array<number>): Promise<string> {
    const canonicalCodePoints = Array.from(new Set(codePoints)).sort(
      (a, b) => a - b,
    );
    const cacheKey = canonicalCodePoints.join(",");
    const cached = this.subsetContentCache.get(cacheKey);
    if (cached) {
      this.subsetContentCache.delete(cacheKey);
      this.subsetContentCache.set(cacheKey, cached);
      return cached;
    }

    const pending = this.loadSubsetContent(canonicalCodePoints).then(
      ({ content, cacheable }) => {
        if (
          (!cacheable || !content.startsWith("data:")) &&
          this.subsetContentCache.get(cacheKey) === pending
        ) {
          this.subsetContentCache.delete(cacheKey);
        }
        return content;
      },
      (error) => {
        if (this.subsetContentCache.get(cacheKey) === pending) {
          this.subsetContentCache.delete(cacheKey);
        }
        throw error;
      },
    );

    while (
      this.subsetContentCache.size >=
      ExcalidrawFontFace.MAX_SUBSET_CACHE_ENTRIES
    ) {
      const oldestKey = this.subsetContentCache.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.subsetContentCache.delete(oldestKey);
    }
    this.subsetContentCache.set(cacheKey, pending);

    return pending;
  }

  private async loadSubsetContent(
    canonicalCodePoints: Array<number>,
  ): Promise<{ content: string; cacheable: boolean }> {
    let i = 0;
    const errorMessages: string[] = [];

    while (i < this.urls.length) {
      const url = this.urls[i];

      try {
        const arrayBuffer = await this.getFetchedFont(url);
        const base64 = await subsetWoff2GlyphsByCodepoints(
          arrayBuffer,
          canonicalCodePoints,
        );

        return { content: base64, cacheable: true };
      } catch (e) {
        errorMessages.push(`"${url.toString()}" returned error "${e}"`);
      }

      i++;
    }

    console.error(
      `Failed to fetch font family "${this.fontFace.family}"`,
      JSON.stringify(errorMessages, undefined, 2),
    );

    // in case of issues, at least return the last url as a content
    // defaults to unpkg for bundled fonts (so that we don't have to host them forever) and http url for others
    return {
      content: this.urls.length
        ? this.urls[this.urls.length - 1].toString()
        : "",
      cacheable: false,
    };
  }

  private getFetchedFont(url: URL | DataURL): Promise<ArrayBuffer> {
    const cacheKey = url instanceof URL ? url.toString() : url;
    const cached = this.fetchedFontCache.get(cacheKey);
    if (cached) {
      this.fetchedFontCache.delete(cacheKey);
      this.fetchedFontCache.set(cacheKey, cached);
      return cached;
    }

    const pending = promiseTry(() => this.fetchFont(url)).catch((error) => {
      if (this.fetchedFontCache.get(cacheKey) === pending) {
        this.fetchedFontCache.delete(cacheKey);
      }
      throw error;
    });

    while (
      this.fetchedFontCache.size >=
      ExcalidrawFontFace.MAX_FETCHED_FONT_CACHE_ENTRIES
    ) {
      const oldestKey = this.fetchedFontCache.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.fetchedFontCache.delete(oldestKey);
    }
    this.fetchedFontCache.set(cacheKey, pending);

    return pending;
  }

  public fetchFont(url: URL | DataURL): Promise<ArrayBuffer> {
    return promiseTry(async () => {
      const response = await fetch(url, {
        // always prefer cache (even stale), otherwise it always triggers an unnecessary validation request
        // which we don't need as we are controlling freshness of the fonts with the stable hash suffix in the url
        // https://developer.mozilla.org/en-US/docs/Web/API/Request/cache
        cache: "force-cache",
        headers: {
          Accept: "font/woff2",
        },
      });

      if (!response.ok) {
        const urlString = url instanceof URL ? url.toString() : "dataurl";
        throw new Error(
          `Failed to fetch "${urlString}": ${response.statusText}`,
        );
      }

      const arrayBuffer = await response.arrayBuffer();
      return arrayBuffer;
    });
  }

  private getUnicodeRangeRegex(): RegExp {
    const rawValue = this.fontFace.unicodeRange;
    if (
      this.cachedUnicodeRangeRegex &&
      this.cachedUnicodeRangeRaw === rawValue
    ) {
      return this.cachedUnicodeRangeRegex;
    }

    const regex = ExcalidrawFontFace.compileUnicodeRangeRegex(rawValue);
    this.cachedUnicodeRangeRaw = rawValue;
    this.cachedUnicodeRangeRegex = regex;
    return regex;
  }

  private static compileUnicodeRangeRegex(unicodeRange?: string): RegExp {
    const raw = unicodeRange?.trim();
    if (!raw || raw.toLowerCase() === "all") {
      return /[\s\S]/u;
    }

    const parts: string[] = [];
    for (const segment of raw.split(",")) {
      const trimmed = segment.trim();
      if (!trimmed) {
        continue;
      }

      const match = trimmed.match(/^u\+(.+)$/i);
      if (!match) {
        continue;
      }

      const spec = match[1];

      // CSS Fonts Level 4 wildcard range: e.g. U+4??, U+00??, U+??????
      if (/^[0-9a-f]*\?+$/i.test(spec) && spec.length <= 6) {
        const start = parseInt(spec.replace(/\?/g, "0"), 16);
        const end = Math.min(0x10ffff, parseInt(spec.replace(/\?/g, "f"), 16));
        if (start <= end && start <= 0x10ffff) {
          parts.push(`\\u{${start.toString(16)}}-\\u{${end.toString(16)}}`);
        }
        continue;
      }

      // Explicit range: e.g. U+0-1007F, u+0041-005a
      const rangeMatch = spec.match(/^([0-9a-f]{1,6})-([0-9a-f]{1,6})$/i);
      if (rangeMatch) {
        const start = parseInt(rangeMatch[1], 16);
        const end = parseInt(rangeMatch[2], 16);
        if (start <= end && end <= 0x10ffff) {
          parts.push(`\\u{${start.toString(16)}}-\\u{${end.toString(16)}}`);
        }
        continue;
      }

      // Single codepoint: e.g. U+0020, u+200d
      if (/^[0-9a-f]{1,6}$/i.test(spec)) {
        const cp = parseInt(spec, 16);
        if (cp <= 0x10ffff) {
          parts.push(`\\u{${cp.toString(16)}}`);
        }
      }
    }

    if (parts.length === 0) {
      return /[\s\S]/u;
    }

    return new RegExp(`[${parts.join("")}]`, "u");
  }

  private static pushAssetUrl(
    urls: URL[],
    assetUrl: string,
    baseUrl: string,
  ): void {
    const normalizedBaseUrl = this.normalizeBaseUrl(baseUrl);
    if (!normalizedBaseUrl) {
      return;
    }

    try {
      urls.push(new URL(assetUrl, normalizedBaseUrl));
    } catch {
      // skip invalid asset path so fallback URL still loads cleanly
    }
  }

  private static createUrls(
    uri: string,
    assetPath: string | string[] | undefined = getAssetPath(),
  ): URL[] | DataURL[] {
    if (uri.startsWith("data:")) {
      // don't create the URL instance, as parsing the huge dataurl string is expensive
      return [uri];
    }

    if (uri.startsWith(LOCAL_FONT_PROTOCOL)) {
      // no url for local fonts
      return [];
    }

    if (/^https?:\/\//i.test(uri)) {
      // one url for http imports or data url
      return [new URL(uri)];
    }

    // absolute assets paths, which are found in tests and excalidraw-app build, won't work with base url, so we are stripping initial slash away
    const assetUrl: string = uri.replace(/^\/+/, "");
    const urls: URL[] = [];

    if (typeof assetPath === "string") {
      this.pushAssetUrl(urls, assetUrl, assetPath);
    } else if (Array.isArray(assetPath)) {
      for (const path of assetPath) {
        if (typeof path === "string") {
          this.pushAssetUrl(urls, assetUrl, path);
        }
      }
    }

    // fallback url for bundled fonts
    urls.push(new URL(assetUrl, ExcalidrawFontFace.ASSETS_FALLBACK_URL));

    return urls;
  }

  private static getFormat(url: URL | DataURL) {
    if (!(url instanceof URL)) {
      // format is irrelevant for data url
      return "";
    }

    try {
      const parts = new URL(url).pathname.split(".");

      if (parts.length === 1) {
        return "";
      }

      return `format('${parts.pop()}')`;
    } catch (error) {
      return "";
    }
  }

  private static normalizeBaseUrl(baseUrl: string): string | null {
    const trimmed = baseUrl.trim();
    if (!trimmed) {
      return null;
    }

    try {
      let result = trimmed;

      // in case user passed a root-relative url (~absolute path),
      // like "/" or "/some/path", or relative (starts with "./"),
      // prepend it with `location.origin`
      if (/^\.?\//.test(result)) {
        const origin = globalThis.location?.origin;
        if (!origin || origin === "null") {
          return null;
        }
        result = result.startsWith("//")
          ? new URL(result, origin).toString()
          : new URL(result.replace(/^\.?\/+/, ""), origin).toString();
      }

      // ensure there is a trailing slash, otherwise url won't be correctly concatenated
      result = `${result.replace(/\/+$/, "")}/`;

      return new URL(result).toString();
    } catch {
      return null;
    }
  }
}
