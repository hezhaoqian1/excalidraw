import {
  BOUND_TEXT_PADDING,
  DEFAULT_FONT_SIZE,
  DEFAULT_FONT_FAMILY,
  getFontString,
  isTestEnv,
  normalizeEOL,
} from "@excalidraw/common";

import { getRenderEnvironment } from "./renderEnvironment";

import type { RenderEnvironment } from "./renderEnvironment";

import type { FontString, ExcalidrawTextElement } from "./types";

const countLinesFast = (text: string): number => {
  if (text.indexOf("\r") !== -1) {
    return normalizeEOL(text).split("\n").length;
  }
  let count = 1;
  let idx = text.indexOf("\n");
  while (idx !== -1) {
    count++;
    idx = text.indexOf("\n", idx + 1);
  }
  return count;
};

export const measureText = (
  text: string,
  font: FontString,
  lineHeight: ExcalidrawTextElement["lineHeight"],
  env?: RenderEnvironment,
) => {
  const fontSize = parseFloat(font);
  const provider = resolveTextMetricsProvider(env);

  // Fast path: no CR or TAB means normalizeText() is a no-op, so we can
  // measure each line in a single zero-split scan while preserving empty-line
  // -> " " replacement identically to split("\n").map(x => x || " ").join("\n").
  if (text.indexOf("\r") === -1 && text.indexOf("\t") === -1) {
    const firstNewline = text.indexOf("\n");
    if (firstNewline === -1) {
      const width = Math.max(0, provider.getLineWidth(text || " ", font));
      const height = getLineHeightInPx(fontSize, lineHeight);
      return { width, height };
    }

    let width = 0;
    let lineCount = 0;
    let start = 0;
    let idx = firstNewline;
    while (idx !== -1) {
      const line = idx === start ? " " : text.slice(start, idx);
      width = Math.max(width, provider.getLineWidth(line, font));
      lineCount++;
      start = idx + 1;
      idx = text.indexOf("\n", start);
    }
    const lastLine = start === text.length ? " " : text.slice(start);
    width = Math.max(width, provider.getLineWidth(lastLine, font));
    lineCount++;

    return {
      width,
      height: getLineHeightInPx(fontSize, lineHeight) * lineCount,
    };
  }

  const _text = text
    .split("\n")
    // replace empty lines with single space because leading/trailing empty
    // lines would be stripped from computation
    .map((x) => x || " ")
    .join("\n");
  const lines = splitIntoLines(_text);
  let width = 0;
  for (let i = 0; i < lines.length; i++) {
    width = Math.max(width, provider.getLineWidth(lines[i], font));
  }
  const height = getLineHeightInPx(fontSize, lineHeight) * lines.length;
  return { width, height };
};

const DUMMY_TEXT = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".toLocaleUpperCase();

// FIXME rename to getApproxMinContainerWidth
export const getApproxMinLineWidth = (
  font: FontString,
  lineHeight: ExcalidrawTextElement["lineHeight"],
  env?: RenderEnvironment,
) => {
  const maxCharWidth = getMaxCharWidth(font, env);
  if (maxCharWidth === 0) {
    return (
      measureText(DUMMY_TEXT.split("").join("\n"), font, lineHeight, env)
        .width +
      BOUND_TEXT_PADDING * 2
    );
  }
  return maxCharWidth + BOUND_TEXT_PADDING * 2;
};

export const getMinTextElementWidth = (
  font: FontString,
  lineHeight: ExcalidrawTextElement["lineHeight"],
  env?: RenderEnvironment,
) => {
  return measureText("", font, lineHeight, env).width + BOUND_TEXT_PADDING * 2;
};

export const isMeasureTextSupported = () => {
  const width = getTextWidth(
    DUMMY_TEXT,
    getFontString({
      fontSize: DEFAULT_FONT_SIZE,
      fontFamily: DEFAULT_FONT_FAMILY,
    }),
  );
  return width > 0;
};

export const normalizeText = (text: string) => {
  if (text.indexOf("\r") === -1 && text.indexOf("\t") === -1) {
    return text;
  }
  return (
    normalizeEOL(text)
      // replace tabs with spaces so they render and measure correctly
      .replace(/\t/g, "        ")
  );
};

const splitIntoLines = (text: string) => {
  return normalizeText(text).split("\n");
};

/**
 * To get unitless line-height (if unknown) we can calculate it by dividing
 * height-per-line by fontSize.
 */
export const detectLineHeight = (textElement: ExcalidrawTextElement) => {
  const lineCount = countLinesFast(textElement.text);
  return (textElement.height /
    lineCount /
    textElement.fontSize) as ExcalidrawTextElement["lineHeight"];
};

/**
 * We calculate the line height from the font size and the unitless line height,
 * aligning with the W3C spec.
 */
export const getLineHeightInPx = (
  fontSize: ExcalidrawTextElement["fontSize"],
  lineHeight: ExcalidrawTextElement["lineHeight"],
) => {
  return fontSize * lineHeight;
};

// FIXME rename to getApproxMinContainerHeight
export const getApproxMinLineHeight = (
  fontSize: ExcalidrawTextElement["fontSize"],
  lineHeight: ExcalidrawTextElement["lineHeight"],
) => {
  return getLineHeightInPx(fontSize, lineHeight) + BOUND_TEXT_PADDING * 2;
};

let customTextMetricsProvider: TextMetricsProvider | undefined;
/**
 * The lazily-built canvas-backed default provider per environment -- each
 * environment (e.g. each editor's owner window) measures on a canvas of its
 * own. A custom provider (the environment's `textMetrics`, or the global one
 * set with `setCustomTextMetricsProvider`) replaces it.
 */
const defaultTextMetricsProviders = new WeakMap<
  RenderEnvironment,
  TextMetricsProvider
>();

/**
 * Set a custom text metrics provider, for all text measured in an environment
 * without its own (`RenderEnvironment["textMetrics"]`) -- e.g. elements
 * created outside the editor, on a server. Pass `undefined` to go back to
 * measuring on a canvas.
 *
 * Useful for overriding the width calculation algorithm where canvas API is not available / desired.
 */
export const setCustomTextMetricsProvider = (
  provider: TextMetricsProvider | undefined,
) => {
  customTextMetricsProvider = provider;
};

export interface TextMetricsProvider {
  getLineWidth(text: string, fontString: FontString): number;
}

class CanvasTextMetricsProvider implements TextMetricsProvider {
  private canvas: HTMLCanvasElement;
  private cachedContext: CanvasRenderingContext2D | null = null;
  private cachedGetContext: HTMLCanvasElement["getContext"] | null = null;
  private lastFont: FontString | null = null;

  constructor(env: RenderEnvironment) {
    this.canvas = getRenderEnvironment(env).createCanvas();
  }

  /**
   * We need to use the advance width as that's the closest thing to the browser wrapping algo, hence using it for:
   * - text wrapping
   * - wysiwyg editor (+padding)
   *
   * > The advance width is the distance between the glyph's initial pen position and the next glyph's initial pen position.
   */
  public getLineWidth(text: string, fontString: FontString): number {
    // Re-acquire context if `getContext` was monkey-patched or restored (e.g.
    // browser capability probes / tests patching HTMLCanvasElement.prototype.getContext).
    const currentGetContext = this.canvas.getContext;
    if (
      this.cachedContext === null ||
      currentGetContext !== this.cachedGetContext
    ) {
      this.cachedContext = this.canvas.getContext("2d")!;
      this.cachedGetContext = currentGetContext;
      this.lastFont = null;
    }
    const context = this.cachedContext;
    if (this.lastFont !== fontString) {
      context.font = fontString;
      this.lastFont = fontString;
    }
    const metrics = context.measureText(text);
    const advanceWidth = metrics.width;

    // since in test env the canvas measureText algo
    // doesn't measure text and instead just returns number of
    // characters hence we assume that each letteris 10px
    if (isTestEnv()) {
      return advanceWidth * 10;
    }

    return advanceWidth;
  }
}

const getDefaultTextMetricsProvider = (
  resolvedEnv: RenderEnvironment,
): TextMetricsProvider => {
  let provider = defaultTextMetricsProviders.get(resolvedEnv);
  if (!provider) {
    provider = new CanvasTextMetricsProvider(resolvedEnv);
    defaultTextMetricsProviders.set(resolvedEnv, provider);
  }
  return provider;
};

const resolveTextMetricsProvider = (
  env: RenderEnvironment | undefined,
): TextMetricsProvider => {
  const resolvedEnv = getRenderEnvironment(env);
  return (
    resolvedEnv.textMetrics ??
    customTextMetricsProvider ??
    getDefaultTextMetricsProvider(resolvedEnv)
  );
};

export const getLineWidth = (
  text: string,
  font: FontString,
  env?: RenderEnvironment,
) => {
  return resolveTextMetricsProvider(env).getLineWidth(text, font);
};

export const getTextWidth = (
  text: string,
  font: FontString,
  env?: RenderEnvironment,
) => {
  const provider = resolveTextMetricsProvider(env);
  if (text.indexOf("\r") === -1 && text.indexOf("\t") === -1) {
    const firstNewline = text.indexOf("\n");
    if (firstNewline === -1) {
      return Math.max(0, provider.getLineWidth(text, font));
    }
    let width = 0;
    let start = 0;
    let idx = firstNewline;
    while (idx !== -1) {
      width = Math.max(
        width,
        provider.getLineWidth(text.slice(start, idx), font),
      );
      start = idx + 1;
      idx = text.indexOf("\n", start);
    }
    return Math.max(width, provider.getLineWidth(text.slice(start), font));
  }

  const lines = splitIntoLines(text);
  let width = 0;
  for (let i = 0; i < lines.length; i++) {
    width = Math.max(width, provider.getLineWidth(lines[i], font));
  }

  return width;
};

export const getTextHeight = (
  text: string,
  fontSize: number,
  lineHeight: ExcalidrawTextElement["lineHeight"],
) => {
  const lineCount = countLinesFast(text);
  return getLineHeightInPx(fontSize, lineHeight) * lineCount;
};

type CharWidthFontCache = {
  widths: Array<number>;
  min: number;
  max: number;
  hasEntry: boolean;
};

export const charWidth = (() => {
  // one env's metrics at a time: two realms measure the same font string
  // differently, so a different env drops the cache rather than mixing them.
  // Held weakly -- an editor's env closes over its owner window, and a strong
  // ref here would pin a closed popout's realm for the life of the process.
  let cachedEnv: WeakRef<RenderEnvironment> | undefined;
  let cachedCharWidth = new Map<FontString, CharWidthFontCache>();

  const isCachedEnv = (resolvedEnv: RenderEnvironment) =>
    cachedEnv?.deref() === resolvedEnv;

  const selectEnv = (env: RenderEnvironment | undefined) => {
    const resolvedEnv = getRenderEnvironment(env);
    if (!isCachedEnv(resolvedEnv)) {
      cachedEnv = new WeakRef(resolvedEnv);
      cachedCharWidth = new Map();
    }
  };

  const calculate = (
    char: string,
    font: FontString,
    env?: RenderEnvironment,
  ) => {
    selectEnv(env);
    const unicode = char.charCodeAt(0);
    let entry = cachedCharWidth.get(font);
    if (!entry) {
      entry = {
        widths: [],
        min: Infinity,
        max: -Infinity,
        hasEntry: false,
      };
      cachedCharWidth.set(font, entry);
    }
    let width = entry.widths[unicode];
    if (width === undefined) {
      width = getLineWidth(char, font, env);
      entry.widths[unicode] = width;
      if (!Number.isNaN(unicode) && width !== undefined) {
        if (!entry.hasEntry) {
          entry.min = width;
          entry.max = width;
          entry.hasEntry = true;
        } else {
          entry.min = Math.min(entry.min, width);
          entry.max = Math.max(entry.max, width);
        }
      }
    }
    return width;
  };

  const getCache = (font: FontString, env?: RenderEnvironment) =>
    isCachedEnv(getRenderEnvironment(env))
      ? cachedCharWidth.get(font)?.widths
      : undefined;

  const getMinWidth = (font: FontString, env?: RenderEnvironment) => {
    if (!isCachedEnv(getRenderEnvironment(env))) {
      return 0;
    }
    const entry = cachedCharWidth.get(font);
    return entry ? entry.min : 0;
  };

  const getMaxWidth = (font: FontString, env?: RenderEnvironment) => {
    if (!isCachedEnv(getRenderEnvironment(env))) {
      return 0;
    }
    const entry = cachedCharWidth.get(font);
    return entry ? entry.max : 0;
  };

  // dropped rather than emptied, so that the approximation helpers fall back
  // to measuring instead of reducing over an empty array
  const clearCache = (font: FontString) => {
    cachedCharWidth.delete(font);
  };

  return {
    calculate,
    getCache,
    getMinWidth,
    getMaxWidth,
    clearCache,
  };
})();

export const getMinCharWidth = (font: FontString, env?: RenderEnvironment) => {
  return charWidth.getMinWidth(font, env);
};

export const getMaxCharWidth = (font: FontString, env?: RenderEnvironment) => {
  return charWidth.getMaxWidth(font, env);
};
