import { createHash } from "node:crypto";

import rough from "roughjs/bin/rough";

import {
  applyDarkModeFilter,
  BOUND_TEXT_PADDING,
  FONT_FAMILY,
  FRAME_STYLE,
  MAX_DECIMALS_FOR_SVG_EXPORT,
  MIME_TYPES,
  ROUNDNESS,
  SVG_NS,
  THEME,
} from "@excalidraw/common";
import { createPlaceholderEmbeddableLabel } from "@excalidraw/element";

import { pointFrom } from "@excalidraw/math";

import type {
  ExcalidrawElement,
  ExcalidrawEmbeddableElement,
  ExcalidrawIframeElement,
  ExcalidrawTextElement,
  FileId,
  FractionalIndex,
  NonDeleted,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type { LocalPoint } from "@excalidraw/math";

import { getDefaultAppState } from "../../appState";
import { decodePngMetadata } from "../../data/image";
import { Fonts } from "../../fonts";
import * as staticSceneModule from "../../renderer/staticScene";
import { roughSVGDrawWithPrecision } from "../../renderer/staticSvgScene";
import { decodeSvgBase64Payload, exportScene } from "../../scene/export";

import { prepareElementsForExport } from "../../data";
import {
  diamondFixture,
  ellipseFixture,
  rectangleWithLinkFixture,
  textFixture,
} from "../fixtures/elementFixture";
import { API } from "../helpers/api";

import type { Drawable, OpSet } from "roughjs/bin/core";

import type { ExportSceneData } from "../../scene/export";
import type { BinaryFiles, DataURL } from "../../types";

describe("exportToSvg", () => {
  const ELEMENT_HEIGHT = 100;
  const ELEMENT_WIDTH = 100;
  const ELEMENTS = [
    {
      ...diamondFixture,
      height: ELEMENT_HEIGHT,
      width: ELEMENT_WIDTH,
      index: "a0",
    },
    {
      ...ellipseFixture,
      height: ELEMENT_HEIGHT,
      width: ELEMENT_WIDTH,
      index: "a1",
    },
    {
      ...textFixture,
      height: ELEMENT_HEIGHT,
      width: ELEMENT_WIDTH,
      index: "a2",
    },
    {
      ...textFixture,
      fontFamily: FONT_FAMILY.Nunito, // test embedding external font
      height: ELEMENT_HEIGHT,
      width: ELEMENT_WIDTH,
      index: "a3",
    },
  ] as NonDeletedExcalidrawElement[];

  const DEFAULT_APP_STATE = {
    viewBackgroundColor: "#ffffff",
  };

  it("with default arguments", async () => {
    const svgElement = await exportScene({
      type: "svg",
      data: {
        elements: ELEMENTS,
        appState: DEFAULT_APP_STATE,
        files: {},
      },
      config: { canvasBackgroundColor: false },
    });

    expect(svgElement).toMatchSnapshot();
  });

  it("with a CJK font", async () => {
    const svgElement = await exportScene({
      type: "svg",
      data: {
        elements: [
          ...ELEMENTS,
          {
            ...textFixture,
            height: ELEMENT_HEIGHT,
            width: ELEMENT_WIDTH,
            text: "中国你好！这是一个测试。中国你好！日本こんにちは！これはテストです。한국 안녕하세요! 이것은 테스트입니다.",
            originalText:
              "中国你好！这是一个测试。中国你好！日本こんにちは！これはテストです。한국 안녕하세요! 이것은 테스트입니다.",
            index: "a4" as FractionalIndex,
          } as NonDeleted<ExcalidrawTextElement>,
        ],
        appState: DEFAULT_APP_STATE,
        files: {},
      },
      config: { canvasBackgroundColor: false },
    });

    expect(svgElement).toMatchSnapshot();
    // extend the timeout, as it needs to first load the fonts from disk and then perform whole woff2 decode, subset and encode (without workers)
  }, 30_000);

  it("with background color", async () => {
    const BACKGROUND_COLOR = "#abcdef";

    const svgElement = await exportScene({
      type: "svg",
      data: {
        elements: ELEMENTS,
        appState: {
          ...DEFAULT_APP_STATE,
          viewBackgroundColor: BACKGROUND_COLOR,
        },
        files: {},
      },
    });

    expect(svgElement.querySelector("rect")).toHaveAttribute(
      "fill",
      BACKGROUND_COLOR,
    );
  });

  it("with dark mode", async () => {
    const svgElement = await exportScene({
      type: "svg",
      data: {
        elements: ELEMENTS,
        appState: {
          ...DEFAULT_APP_STATE,
        },
        files: {},
      },
      config: {
        canvasBackgroundColor: false,
        theme: THEME.DARK,
      },
    });

    const textElements = svgElement.querySelectorAll("text");
    expect(textElements.length).toBeGreaterThan(0);

    textElements.forEach((textEl) => {
      // fill color should be inverted in dark mode
      expect(textEl.getAttribute("fill")).toBe(
        applyDarkModeFilter(textFixture.strokeColor),
      );
    });
  });

  it("with exportPadding", async () => {
    const svgElement = await exportScene({
      type: "svg",
      data: {
        elements: ELEMENTS,
        appState: DEFAULT_APP_STATE,
        files: {},
      },
      config: {
        canvasBackgroundColor: false,
        padding: 0,
      },
    });

    expect(svgElement).toHaveAttribute("height", ELEMENT_HEIGHT.toString());
    expect(svgElement).toHaveAttribute("width", ELEMENT_WIDTH.toString());
    expect(svgElement).toHaveAttribute(
      "viewBox",
      `0 0 ${ELEMENT_WIDTH} ${ELEMENT_HEIGHT}`,
    );
  });

  it("with scale", async () => {
    const SCALE = 2;

    const svgElement = await exportScene({
      type: "svg",
      data: {
        elements: ELEMENTS,
        appState: DEFAULT_APP_STATE,
        files: {},
      },
      config: {
        canvasBackgroundColor: false,
        padding: 0,
        scale: SCALE,
      },
    });

    expect(svgElement).toHaveAttribute(
      "height",
      (ELEMENT_HEIGHT * SCALE).toString(),
    );
    expect(svgElement).toHaveAttribute(
      "width",
      (ELEMENT_WIDTH * SCALE).toString(),
    );
  });

  it("with exportEmbedScene", async () => {
    const svgElement = await exportScene({
      type: "svg",
      data: {
        elements: ELEMENTS,
        appState: DEFAULT_APP_STATE,
        files: {},
      },
      config: { canvasBackgroundColor: false, embedScene: true },
    });
    expect(svgElement.innerHTML).toMatchSnapshot();
  });

  it("with elements that have a link", async () => {
    const svgElement = await exportScene({
      type: "svg",
      data: {
        elements: [rectangleWithLinkFixture] as NonDeletedExcalidrawElement[],
        appState: DEFAULT_APP_STATE,
        files: {},
      },
      config: { canvasBackgroundColor: false },
    });
    expect(svgElement.innerHTML).toMatchSnapshot();
  });

  // #11439: a perfectly horizontal/vertical arrow has a zero-size bounding box.
  // The bound-text "gap" mask must use userSpaceOnUse units, otherwise its
  // objectBoundingBox region collapses to zero area and the whole arrow line
  // disappears from the SVG export (only the label remains).
  it("keeps a horizontal arrow with a bound label visible (#11439)", async () => {
    const arrow = API.createElement({
      type: "arrow",
      id: "arrow-11439",
      width: 200,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
      boundElements: [{ type: "text", id: "label-11439" }],
    });
    const label = API.createElement({
      type: "text",
      id: "label-11439",
      text: "label",
      width: 50,
      height: 20,
      containerId: "arrow-11439",
    });

    const svgElement = await exportScene({
      type: "svg",
      data: {
        elements: [arrow, label] as NonDeletedExcalidrawElement[],
        appState: DEFAULT_APP_STATE,
        files: null,
      },
      config: { canvasBackgroundColor: false },
    });

    const mask = svgElement.querySelector("mask");
    expect(mask).not.toBeNull();
    expect(mask?.getAttribute("maskUnits")).toBe("userSpaceOnUse");
    // a degenerate (objectBoundingBox) region would be zero-area here
    expect(Number(mask?.getAttribute("width"))).toBeGreaterThan(0);
    expect(Number(mask?.getAttribute("height"))).toBeGreaterThan(0);

    // the masked arrow group still renders its line (not clipped away)
    expect(svgElement.querySelector("g[mask] path")).not.toBeNull();
  });

  it("cuts the same padded hole around an arrow label as the canvas", async () => {
    const arrow = API.createElement({
      type: "arrow",
      id: "arrow-hole",
      x: 100,
      y: 100,
      width: 200,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
      boundElements: [{ type: "text", id: "label-hole" }],
    });
    const label = API.createElement({
      type: "text",
      id: "label-hole",
      text: "label",
      width: 50,
      height: 20,
      containerId: "arrow-hole",
    });

    const svgElement = await exportScene({
      type: "svg",
      data: {
        elements: [arrow, label] as NonDeletedExcalidrawElement[],
        appState: DEFAULT_APP_STATE,
        files: null,
      },
      config: { padding: 0, canvasBackgroundColor: false },
    });

    // the mask's first rect is the visible region, sized to the arrow plus
    // its offset within the export; the second is the hole cut for the label
    const [visible, hole] = Array.from(
      svgElement.querySelectorAll("mask rect"),
    );
    expect(hole).toBeDefined();
    const offsetX = Number(visible.getAttribute("width")) - 100 - arrow.width;
    const offsetY = Number(visible.getAttribute("height")) - 100 - arrow.height;

    // the label sits centered on the arrow's midpoint; the hole is its box
    // grown by the padding on every side, in the mask's (arrow-relative)
    // coordinates
    const labelLeft = arrow.x + arrow.width / 2 - label.width / 2;
    const labelTop = arrow.y - label.height / 2;
    expect(Number(hole.getAttribute("x"))).toBe(
      offsetX + labelLeft - arrow.x - BOUND_TEXT_PADDING,
    );
    expect(Number(hole.getAttribute("y"))).toBe(
      offsetY + labelTop - arrow.y - BOUND_TEXT_PADDING,
    );
    expect(Number(hole.getAttribute("width"))).toBe(
      label.width + BOUND_TEXT_PADDING * 2,
    );
    expect(Number(hole.getAttribute("height"))).toBe(
      label.height + BOUND_TEXT_PADDING * 2,
    );
  });
});

describe("exportToCanvas", () => {
  it("does not paint over elements beneath a labeled arrow's label (#11591)", async () => {
    const rectangle = API.createElement({
      type: "rectangle",
      id: "rect-11591",
      x: 0,
      y: -50,
      width: 200,
      height: 100,
      backgroundColor: "#ffc9c9",
      fillStyle: "solid",
    });
    const arrow = API.createElement({
      type: "arrow",
      id: "arrow-11591",
      x: -50,
      y: 0,
      width: 300,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(300, 0)],
      boundElements: [{ type: "text", id: "label-11591" }],
    });
    const label = API.createElement({
      type: "text",
      id: "label-11591",
      text: "label",
      x: 75,
      y: -10,
      width: 50,
      height: 20,
      containerId: "arrow-11591",
    });

    const canvas = await exportScene({
      type: "canvas",
      data: {
        elements: [rectangle, arrow, label],
        appState: { viewBackgroundColor: "#ffffff" },
        files: null,
      },
    });

    const context = canvas.getContext("2d") as any;
    const events = context.__getEvents();

    // the label "hole" must be cut out of the arrow's own strokes via an
    // even-odd clip — erasing (clearRect) or painting the background color
    // (fillRect) over the hole rect would destroy elements rendered beneath
    // the arrow
    expect(
      events.some(
        (event: any) =>
          event.type === "clip" && event.props.fillRule === "evenodd",
      ),
    ).toBe(true);

    const holeWidth = label.width + BOUND_TEXT_PADDING * 2;
    const holeHeight = label.height + BOUND_TEXT_PADDING * 2;
    expect(
      events.filter(
        (event: any) =>
          (event.type === "fillRect" || event.type === "clearRect") &&
          event.props.width === holeWidth &&
          event.props.height === holeHeight,
      ),
    ).toEqual([]);
  });

  it("renders on a CPU-backed canvas", async () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext");

    const canvas = await exportScene({
      type: "canvas",
      data: {
        elements: [API.createElement({ type: "rectangle" })],
        files: null,
      },
    });

    // only the first getContext() call's options take effect
    const firstCall = getContextSpy.mock.contexts.indexOf(canvas);
    expect(getContextSpy.mock.calls[firstCall]).toEqual([
      "2d",
      { willReadFrequently: true },
    ]);
    getContextSpy.mockRestore();
  });
});

describe("export background", () => {
  // an outline arrowhead fakes its hollow interior by filling it with the
  // background color — the arrow's shaft runs into the arrowhead
  const sceneWithOutlineArrow = (viewBackgroundColor = "#ffffff") => ({
    elements: [
      API.createElement({
        type: "arrow",
        width: 100,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
        endArrowhead: "triangle_outline",
      }),
    ],
    appState: { viewBackgroundColor },
    files: null,
  });
  const getBackgroundRects = (svg: SVGSVGElement) =>
    Array.from(svg.children).filter((child) => child.tagName === "rect");
  const getCanvasFillStyles = (canvas: HTMLCanvasElement) =>
    (canvas.getContext("2d") as any)
      .__getEvents()
      .filter((event: any) => event.type === "fillStyle")
      .map((event: any) => event.props.value);

  it("exportToSvg paints no background for `false` or a transparent scene background", async () => {
    const svg = await exportScene({
      type: "svg",
      data: sceneWithOutlineArrow(),
      config: { canvasBackgroundColor: false },
    });
    expect(getBackgroundRects(svg)).toEqual([]);

    const svgOfTransparentScene = await exportScene({
      type: "svg",
      data: sceneWithOutlineArrow("transparent"),
    });
    expect(getBackgroundRects(svgOfTransparentScene)).toEqual([]);
  });

  it("exportToSvg fills outline arrowheads with the configured background", async () => {
    const svg = await exportScene({
      type: "svg",
      data: sceneWithOutlineArrow(),
      config: { canvasBackgroundColor: "#000000" },
    });
    expect(getBackgroundRects(svg)[0]).toHaveAttribute("fill", "#000000");
    expect(svg.querySelector('g path[fill="#000000"]')).not.toBeNull();
  });

  it("transparent exports keep filling outline arrowheads with the scene background", async () => {
    const canvas = await exportScene({
      type: "canvas",
      data: sceneWithOutlineArrow(),
      config: { canvasBackgroundColor: false },
    });
    expect(getCanvasFillStyles(canvas)).toContain("#ffffff");

    const svg = await exportScene({
      type: "svg",
      data: sceneWithOutlineArrow(),
      config: { canvasBackgroundColor: false },
    });
    expect(svg.querySelector('g path[fill="#ffffff"]')).not.toBeNull();
  });

  it("JPEG export paints the default background instead of `false`", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const canvas = document.createElement("canvas");

    await exportScene({
      type: "jpeg",
      data: sceneWithOutlineArrow("#abcdef"),
      config: { environment: { createCanvas: () => canvas } },
    });
    // the default background needs no warning
    expect(warn).not.toHaveBeenCalled();

    const canvasWithoutBackground = document.createElement("canvas");
    await exportScene({
      type: "jpeg",
      data: sceneWithOutlineArrow("#abcdef"),
      config: {
        canvasBackgroundColor: false,
        environment: { createCanvas: () => canvasWithoutBackground },
      },
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(getCanvasFillStyles(canvasWithoutBackground)).toContain("#abcdef");

    warn.mockRestore();
  });
});

describe("export inputs", () => {
  it("takes only the scene settings from data.appState", async () => {
    const renderSpy = vi.spyOn(staticSceneModule, "renderStaticScene");

    await exportScene({
      type: "canvas",
      data: {
        elements: [API.createElement({ type: "rectangle" })],
        // a live AppState, as JS callers (and the editor) may pass
        appState: {
          ...getDefaultAppState(),
          viewBackgroundColor: "#abcdef",
          openDialog: { name: "elementLinkSelector", sourceElementId: "x" },
          croppingElementId: "x",
        } as ExportSceneData["appState"],
      },
    });

    const { appState } = renderSpy.mock.calls[0][0];
    expect(appState.viewBackgroundColor).toBe("#abcdef");
    expect(appState.openDialog).toBe(null);
    expect(appState.croppingElementId).toBe(null);
    renderSpy.mockRestore();
  });

  it("loads fonts through environment.loadFonts", async () => {
    const loadFonts = vi.fn(async () => {});

    await exportScene({
      type: "svg",
      data: { elements: [API.createElement({ type: "text", text: "hi" })] },
      config: { environment: { loadFonts } },
    });

    expect(loadFonts).toHaveBeenCalledTimes(1);
  });

  it("measures text through environment.textMetrics", async () => {
    const getLineWidth = vi.fn((text: string) => text.length * 100);
    const frame = API.createElement({ type: "frame", width: 450 });

    const svg = await exportScene({
      type: "svg",
      data: { elements: [frame] },
      config: { environment: { textMetrics: { getLineWidth } } },
    });

    // "Frame" is 500 wide by these metrics, so the label is truncated to fit
    // the 450 wide frame
    expect(getLineWidth).toHaveBeenCalledWith("Frame", expect.any(String));
    expect(
      Array.from(svg.querySelectorAll("text")).map((text) => text.textContent),
    ).toContain("F...");
  });

  describe("without a document font set (e.g. a DOM shim like linkedom)", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("exports without loading fonts, warning once", async () => {
      const consoleWarn = vi
        .spyOn(console, "warn")
        .mockImplementation(() => {});
      // jsdom implements no `document.fonts`; only the test document is mocked
      vi.stubGlobal("document", document.implementation.createHTMLDocument());

      // a local font is never loaded, so nothing is missing
      await exportScene({
        type: "svg",
        data: {
          elements: [
            API.createElement({
              type: "text",
              text: "hi",
              fontFamily: FONT_FAMILY.Helvetica,
            }),
          ],
        },
      });
      expect(consoleWarn).not.toHaveBeenCalled();

      for (let i = 0; i < 2; i++) {
        const svg = await exportScene({
          type: "svg",
          data: {
            elements: [API.createElement({ type: "text", text: "hi" })],
          },
        });
        expect(svg.querySelector("text")?.textContent).toBe("hi");
      }
      expect(consoleWarn).toHaveBeenCalledTimes(1);
      expect(consoleWarn).toHaveBeenCalledWith(
        expect.stringContaining("config.environment.loadFonts"),
      );
      consoleWarn.mockRestore();
    });

    it("loads fonts into a worker's own font set", async () => {
      const fonts = {
        has: () => true,
        add: vi.fn(),
        check: () => false,
        load: vi.fn(async () => []),
      };
      vi.stubGlobal("document", document.implementation.createHTMLDocument());
      vi.stubGlobal("self", { fonts });

      await exportScene({
        type: "svg",
        data: { elements: [API.createElement({ type: "text", text: "hi" })] },
      });

      expect(fonts.load).toHaveBeenCalledWith(
        expect.stringContaining("Excalifont"),
        "hi",
      );
    });
  });

  it("renders frame decorations per config.frames", async () => {
    const elements = [API.createElement({ type: "frame" })];
    const countFrameNames = (svg: SVGSVGElement) =>
      Array.from(svg.querySelectorAll("text")).filter(
        (text) => text.textContent === "Frame",
      ).length;

    const svg = await exportScene({ type: "svg", data: { elements } });
    const svgWithoutNames = await exportScene({
      type: "svg",
      data: { elements },
      config: { frames: { name: false } },
    });

    expect(countFrameNames(svg)).toBe(1);
    expect(countFrameNames(svgWithoutNames)).toBe(0);
  });
});

describe("exporting frames", () => {
  const getFrameNameHeight = (exportType: "canvas" | "svg") => {
    const height =
      FRAME_STYLE.nameFontSize * FRAME_STYLE.nameLineHeight +
      FRAME_STYLE.nameOffsetY;
    // canvas rounds dimensions to integers
    if (exportType === "canvas") {
      return Math.round(height);
    }
    return height;
  };

  // a few tests with exportToCanvas (where we can't inspect elements)
  // ---------------------------------------------------------------------------

  describe("exportToCanvas", () => {
    it("exporting canvas with a single frame shouldn't crop if not exporting frame directly", async () => {
      const elements = [
        API.createElement({
          type: "frame",
          width: 100,
          height: 100,
          x: 0,
          y: 0,
        }),
        API.createElement({
          type: "rectangle",
          width: 100,
          height: 100,
          x: 100,
          y: 0,
        }),
      ];

      const canvas = await exportScene({
        type: "canvas",
        data: {
          elements,
          appState: {},
          files: null,
        },
        config: {
          padding: 0,
        },
      });

      expect(canvas.width).toEqual(200);
      expect(canvas.height).toEqual(100 + getFrameNameHeight("canvas"));
    });

    it("exporting canvas with a single frame should crop when exporting frame directly", async () => {
      const frame = API.createElement({
        type: "frame",
        width: 100,
        height: 100,
        x: 0,
        y: 0,
      });
      const elements = [
        frame,
        API.createElement({
          type: "rectangle",
          width: 100,
          height: 100,
          x: 100,
          y: 0,
        }),
      ];

      const canvas = await exportScene({
        type: "canvas",
        data: {
          elements,
          appState: {},
          files: null,
        },
        config: {
          padding: 0,
          exportingFrame: frame,
        },
      });

      expect(canvas.width).toEqual(frame.width);
      expect(canvas.height).toEqual(frame.height);
    });
  });

  // exportToSvg (so we can test for element existence)
  // ---------------------------------------------------------------------------
  describe("exportToSvg", () => {
    it("colors frame names like the editor in the configured theme", async () => {
      const frame = API.createElement({ type: "frame" });

      const svg = await exportScene({
        type: "svg",
        data: { elements: [frame], files: null },
        config: { theme: THEME.DARK },
      });

      const label = Array.from(svg.querySelectorAll("text")).find(
        (text) => text.textContent === "Frame",
      );
      expect(label).toHaveAttribute("fill", FRAME_STYLE.nameColorDarkTheme);
    });

    it("truncates frame names to what fits, down to no name at all", async () => {
      // 10px per character in tests, so "..." is 30 wide
      const svg = await exportScene({
        type: "svg",
        data: {
          elements: [
            API.createElement({ type: "frame", x: 0, width: 20 }),
            API.createElement({ type: "frame", x: 100, width: 35 }),
          ],
        },
      });

      expect(
        Array.from(svg.querySelectorAll("text"))
          .map((text) => text.textContent)
          .filter(Boolean),
      ).toEqual(["..."]);
    });

    it("clips a frame export larger than the frame to the frame", async () => {
      const frame = API.createElement({
        type: "frame",
        width: 100,
        height: 100,
      });
      const child = API.createElement({
        type: "rectangle",
        x: 50,
        y: 20,
        width: 150,
        height: 40,
        frameId: frame.id,
      });
      const data = { elements: [frame, child] };
      const config = { exportingFrame: frame, width: 200, height: 100 };

      const svg = await exportScene({ type: "svg", data, config });
      expect(
        svg.querySelector(
          `g[clip-path="url(#${frame.id})"] [data-id="${child.id}"]`,
        ),
      ).not.toBeNull();

      const canvas = await exportScene({ type: "canvas", data, config });
      const clips = (canvas.getContext("2d") as any)
        .__getEvents()
        .filter((event: any) => event.type === "clip");
      expect(clips).toHaveLength(1);
    });

    it("exporting frame should include overlapping elements, but crop to frame", async () => {
      const frame = API.createElement({
        type: "frame",
        width: 100,
        height: 100,
        x: 0,
        y: 0,
      });
      const frameChild = API.createElement({
        type: "rectangle",
        width: 100,
        height: 100,
        x: 0,
        y: 50,
        frameId: frame.id,
      });
      const rectOverlapping = API.createElement({
        type: "rectangle",
        width: 100,
        height: 100,
        x: 50,
        y: 0,
      });

      const svg = await exportScene({
        type: "svg",
        data: {
          elements: [rectOverlapping, frame, frameChild],
          appState: {},
          files: null,
        },
        config: {
          padding: 0,
          exportingFrame: frame,
        },
      });

      // frame itself isn't exported
      expect(svg.querySelector(`[data-id="${frame.id}"]`)).toBeNull();
      // frame child is exported
      expect(svg.querySelector(`[data-id="${frameChild.id}"]`)).not.toBeNull();
      // overlapping element is exported
      expect(
        svg.querySelector(`[data-id="${rectOverlapping.id}"]`),
      ).not.toBeNull();

      expect(svg.getAttribute("width")).toBe(frame.width.toString());
      expect(svg.getAttribute("height")).toBe(frame.height.toString());
    });

    it("should filter non-overlapping elements when exporting a frame", async () => {
      const frame = API.createElement({
        type: "frame",
        width: 100,
        height: 100,
        x: 0,
        y: 0,
      });
      const frameChild = API.createElement({
        type: "rectangle",
        width: 100,
        height: 100,
        x: 0,
        y: 50,
        frameId: frame.id,
      });
      const elementOutside = API.createElement({
        type: "rectangle",
        width: 100,
        height: 100,
        x: 200,
        y: 0,
      });

      const svg = await exportScene({
        type: "svg",
        data: {
          elements: [frameChild, frame, elementOutside],
          appState: {},
          files: null,
        },
        config: {
          padding: 0,
          exportingFrame: frame,
        },
      });

      // frame itself isn't exported
      expect(svg.querySelector(`[data-id="${frame.id}"]`)).toBeNull();
      // frame child is exported
      expect(svg.querySelector(`[data-id="${frameChild.id}"]`)).not.toBeNull();
      // non-overlapping element is not exported
      expect(svg.querySelector(`[data-id="${elementOutside.id}"]`)).toBeNull();

      expect(svg.getAttribute("width")).toBe(frame.width.toString());
      expect(svg.getAttribute("height")).toBe(frame.height.toString());
    });

    it("should export multiple frames when selected, excluding overlapping elements", async () => {
      const frame1 = API.createElement({
        type: "frame",
        width: 100,
        height: 100,
        x: 0,
        y: 0,
      });
      const frame2 = API.createElement({
        type: "frame",
        width: 100,
        height: 100,
        x: 200,
        y: 0,
      });

      const frame1Child = API.createElement({
        type: "rectangle",
        width: 100,
        height: 100,
        x: 0,
        y: 50,
        frameId: frame1.id,
      });
      const frame2Child = API.createElement({
        type: "rectangle",
        width: 100,
        height: 100,
        x: 200,
        y: 0,
        frameId: frame2.id,
      });
      const frame2Overlapping = API.createElement({
        type: "rectangle",
        width: 100,
        height: 100,
        x: 350,
        y: 0,
      });

      // low-level exportToSvg api expects elements to be pre-filtered, so let's
      // use the filter we use in the editor
      const { exportedElements, exportingFrame } = prepareElementsForExport(
        [frame1Child, frame1, frame2Child, frame2, frame2Overlapping],
        {
          selectedElementIds: { [frame1.id]: true, [frame2.id]: true },
        },
        true,
      );

      const svg = await exportScene({
        type: "svg",
        data: {
          elements: exportedElements,
          appState: {},
          files: null,
        },
        config: {
          padding: 0,
          exportingFrame,
        },
      });

      // frames themselves should be exported when multiple frames selected
      expect(svg.querySelector(`[data-id="${frame1.id}"]`)).not.toBeNull();
      expect(svg.querySelector(`[data-id="${frame2.id}"]`)).not.toBeNull();
      // children should be epxorted
      expect(svg.querySelector(`[data-id="${frame1Child.id}"]`)).not.toBeNull();
      expect(svg.querySelector(`[data-id="${frame2Child.id}"]`)).not.toBeNull();
      // overlapping elements or non-overlapping elements should not be exported
      expect(
        svg.querySelector(`[data-id="${frame2Overlapping.id}"]`),
      ).toBeNull();

      expect(svg.getAttribute("width")).toBe(
        (frame2.x + frame2.width).toString(),
      );
      expect(svg.getAttribute("height")).toBe(
        (frame2.y + frame2.height + getFrameNameHeight("svg")).toString(),
      );
    });

    it("should render frame alone when not selected", async () => {
      const frame = API.createElement({
        type: "frame",
        width: 100,
        height: 100,
        x: 0,
        y: 0,
      });

      // low-level exportToSvg api expects elements to be pre-filtered, so let's
      // use the filter we use in the editor
      const { exportedElements, exportingFrame } = prepareElementsForExport(
        [frame],
        {
          selectedElementIds: {},
        },
        false,
      );

      const svg = await exportScene({
        type: "svg",
        data: {
          elements: exportedElements,
          appState: {},
          files: null,
        },
        config: {
          padding: 0,
          exportingFrame,
        },
      });

      // frame itself isn't exported
      expect(svg.querySelector(`[data-id="${frame.id}"]`)).not.toBeNull();

      expect(svg.getAttribute("width")).toBe(frame.width.toString());
      expect(svg.getAttribute("height")).toBe(
        (frame.height + getFrameNameHeight("svg")).toString(),
      );
    });

    it("should not export frame-overlapping elements belonging to different frame", async () => {
      const frame1 = API.createElement({
        type: "frame",
        width: 100,
        height: 100,
        x: 0,
        y: 0,
      });
      const frame2 = API.createElement({
        type: "frame",
        width: 100,
        height: 100,
        x: 200,
        y: 0,
      });

      const frame1Child = API.createElement({
        type: "rectangle",
        width: 150,
        height: 100,
        x: 0,
        y: 50,
        frameId: frame1.id,
      });
      const frame2Child = API.createElement({
        type: "rectangle",
        width: 150,
        height: 100,
        x: 50,
        y: 0,
        frameId: frame2.id,
      });

      // low-level exportToSvg api expects elements to be pre-filtered, so let's
      // use the filter we use in the editor
      const { exportedElements, exportingFrame } = prepareElementsForExport(
        [frame1Child, frame1, frame2Child, frame2],
        {
          selectedElementIds: { [frame1.id]: true },
        },
        true,
      );

      const svg = await exportScene({
        type: "svg",
        data: {
          elements: exportedElements,
          appState: {},
          files: null,
        },
        config: {
          padding: 0,
          exportingFrame,
        },
      });

      // frame shouldn't be exported
      expect(svg.querySelector(`[data-id="${frame1.id}"]`)).toBeNull();
      // frame1 child should be epxorted
      expect(svg.querySelector(`[data-id="${frame1Child.id}"]`)).not.toBeNull();
      // frame2 child should not be exported even if it physically overlaps with
      // frame1
      expect(svg.querySelector(`[data-id="${frame2Child.id}"]`)).toBeNull();

      expect(svg.getAttribute("width")).toBe(frame1.width.toString());
      expect(svg.getAttribute("height")).toBe(frame1.height.toString());
    });
  });

  describe("export bounding-box clipping & PNG embedScene parity (#92)", () => {
    it("expands Canvas and SVG export bounds to include overflowing framed children when frames.clip is false (and when frames decorations/clip are disabled), while clipping regular children when clip is true", async () => {
      const frame = API.createElement({
        type: "frame",
        id: "clip-frame",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
      });
      const overflowingChild = API.createElement({
        type: "rectangle",
        id: "clip-overflow-rect",
        x: 50,
        y: 20,
        width: 250,
        height: 200,
        frameId: frame.id,
      });
      const elements = [overflowingChild, frame];

      // 1. Default frames.clip === true clips regular rectangle child to frame bounds
      const clippedCanvas = await exportScene({
        type: "canvas",
        data: { elements, appState: {}, files: null },
        config: { padding: 0, frames: { clip: true } },
      });
      const clippedSvg = await exportScene({
        type: "svg",
        data: { elements, appState: {}, files: null },
        config: { padding: 0, frames: { clip: true } },
      });
      expect(clippedCanvas.width).toBe(100);
      expect(clippedCanvas.height).toBe(100 + getFrameNameHeight("canvas"));
      expect(Number(clippedSvg.getAttribute("width"))).toBe(100);
      expect(Number(clippedSvg.getAttribute("height"))).toBe(
        100 + getFrameNameHeight("svg"),
      );

      // 2. frames.clip === false includes the overflowing child in BOTH Canvas and SVG bounds
      const unclippedCanvas = await exportScene({
        type: "canvas",
        data: { elements, appState: {}, files: null },
        config: { padding: 0, frames: { clip: false } },
      });
      const unclippedSvg = await exportScene({
        type: "svg",
        data: { elements, appState: {}, files: null },
        config: { padding: 0, frames: { clip: false } },
      });
      // child spans x: 50..300 (width 300 from frame x=0), y: 20..220 (plus frame label above y=0)
      expect(unclippedCanvas.width).toBe(300);
      expect(unclippedCanvas.height).toBe(220 + getFrameNameHeight("canvas"));
      expect(Number(unclippedSvg.getAttribute("width"))).toBe(300);
      expect(Number(unclippedSvg.getAttribute("height"))).toBe(
        220 + getFrameNameHeight("svg"),
      );

      // 3. All frame decorations disabled (what getExportConfigFromAppState emits when frameRendering.enabled === false)
      const disabledFramesCanvas = await exportScene({
        type: "canvas",
        data: { elements, appState: {}, files: null },
        config: {
          padding: 0,
          frames: { name: false, outline: false, clip: false },
        },
      });
      const disabledFramesSvg = await exportScene({
        type: "svg",
        data: { elements, appState: {}, files: null },
        config: {
          padding: 0,
          frames: { name: false, outline: false, clip: false },
        },
      });
      expect(disabledFramesCanvas.width).toBe(300);
      expect(disabledFramesCanvas.height).toBe(220);
      expect(Number(disabledFramesSvg.getAttribute("width"))).toBe(300);
      expect(Number(disabledFramesSvg.getAttribute("height"))).toBe(220);
    });

    it("expands Canvas and SVG export bounds for framed arrows and framed arrow bound labels extending outside the frame even when frames.clip is true", async () => {
      const frame = API.createElement({
        type: "frame",
        id: "arrow-frame",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
      });

      // Part A: framed arrow extending past frame right edge (x: 20..260)
      const framedArrow = API.createElement({
        type: "arrow",
        id: "framed-ext-arrow",
        x: 20,
        y: 50,
        width: 240,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(240, 0)],
        frameId: frame.id,
      });

      const arrowCanvas = await exportScene({
        type: "canvas",
        data: { elements: [framedArrow, frame], appState: {}, files: null },
        config: { padding: 0, frames: { clip: true } },
      });
      const arrowSvg = await exportScene({
        type: "svg",
        data: { elements: [framedArrow, frame], appState: {}, files: null },
        config: { padding: 0, frames: { clip: true } },
      });
      expect(arrowCanvas.width).toBeGreaterThanOrEqual(260);
      expect(Number(arrowSvg.getAttribute("width"))).toBeGreaterThanOrEqual(
        260,
      );

      // Part B: framed vertical arrow near frame right edge whose bound text label extends well outside frame right edge
      const labeledArrow = API.createElement({
        type: "arrow",
        id: "framed-lbl-arrow",
        x: 90,
        y: 10,
        width: 0,
        height: 80,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 80)],
        frameId: frame.id,
        boundElements: [{ id: "framed-arrow-lbl", type: "text" }],
      });
      const arrowLabel = API.createElement({
        type: "text",
        id: "framed-arrow-lbl",
        x: 0,
        y: 40,
        width: 220,
        height: 24,
        text: "wide arrow label outside frame",
        containerId: labeledArrow.id,
        frameId: frame.id,
      });
      // Label is centered on arrow midpoint x=90 => spans x: 90-110=-20 .. 90+110=200 (width 220)
      const labelCanvas = await exportScene({
        type: "canvas",
        data: {
          elements: [labeledArrow, arrowLabel, frame],
          appState: {},
          files: null,
        },
        config: { padding: 0, frames: { clip: true } },
      });
      const labelSvg = await exportScene({
        type: "svg",
        data: {
          elements: [labeledArrow, arrowLabel, frame],
          appState: {},
          files: null,
        },
        config: { padding: 0, frames: { clip: true } },
      });
      expect(labelCanvas.width).toBeGreaterThanOrEqual(220);
      expect(Number(labelSvg.getAttribute("width"))).toBeGreaterThanOrEqual(
        220,
      );
    });

    it("PNG embedScene strips isDeleted tombstones and invisible zero-size elements with exact SVG embedScene parity", async () => {
      const liveRect = API.createElement({
        type: "rectangle",
        id: "embed-live-rect",
        x: 10,
        y: 10,
        width: 100,
        height: 80,
      });
      const deletedTombstone = API.createElement({
        type: "rectangle",
        id: "embed-deleted-tombstone",
        x: 150,
        y: 10,
        width: 100,
        height: 80,
        isDeleted: true,
      });
      const invisibleZeroSize = API.createElement({
        type: "rectangle",
        id: "embed-invisible-zero",
        x: 300,
        y: 10,
        width: 0,
        height: 0,
      });

      const rawElements = [
        liveRect,
        deletedTombstone,
        invisibleZeroSize,
      ] as unknown as readonly NonDeletedExcalidrawElement[];

      const validPngBlob = await API.loadFile("./fixtures/smiley.png");
      const createCanvasWithValidPng = () => {
        const canvas = document.createElement("canvas");
        canvas.toBlob = (callback) => {
          callback(validPngBlob);
        };
        return canvas;
      };

      const [pngBlob, svg] = await Promise.all([
        exportScene({
          type: "png",
          data: {
            elements: rawElements,
            appState: { viewBackgroundColor: "#ffffff" },
            files: {},
          },
          config: {
            embedScene: true,
            environment: { createCanvas: createCanvasWithValidPng },
          },
        }),
        exportScene({
          type: "svg",
          data: {
            elements: rawElements,
            appState: { viewBackgroundColor: "#ffffff" },
            files: {},
          },
          config: { embedScene: true },
        }),
      ]);

      const decodedPng = JSON.parse(await decodePngMetadata(pngBlob)) as {
        elements: ExcalidrawElement[];
      };
      const decodedSvg = JSON.parse(
        decodeSvgBase64Payload({ svg: svg.outerHTML }),
      ) as {
        elements: ExcalidrawElement[];
      };

      expect(decodedPng.elements.map((el) => el.id)).toEqual([liveRect.id]);
      expect(decodedSvg.elements.map((el) => el.id)).toEqual([liveRect.id]);
      expect(decodedPng.elements.every((el) => !el.isDeleted)).toBe(true);
      expect(decodedPng.elements.map((el) => el.id)).toEqual(
        decodedSvg.elements.map((el) => el.id),
      );
    });
  });

  describe("export parity and SVG/PNG invariants (#136)", () => {
    const TINY_PNG_DATA_URL =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" as DataURL;

    it("sets null-namespace clip-path on framed children and rounded images without XMLSerializer prefix corruption (#136)", async () => {
      const fileId = "file-rounded-136" as FileId;
      const files: BinaryFiles = {
        [fileId]: {
          id: fileId,
          dataURL: TINY_PNG_DATA_URL,
          mimeType: MIME_TYPES.png,
          created: 1,
        },
      };
      const frame = API.createElement({
        type: "frame",
        id: "frame-clip-136",
        x: 0,
        y: 0,
        width: 240,
        height: 200,
      });
      const framedRect = API.createElement({
        type: "rectangle",
        id: "rect-in-frame-136",
        x: 20,
        y: 20,
        width: 100,
        height: 80,
        frameId: frame.id,
      });
      const roundedImg = API.createElement({
        type: "image",
        id: "rounded-img-136",
        x: 300,
        y: 20,
        width: 100,
        height: 100,
        fileId,
        status: "saved",
        roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS },
      });

      const svg = await exportScene({
        type: "svg",
        data: {
          elements: [framedRect, frame, roundedImg],
          appState: {},
          files,
        },
        config: { canvasBackgroundColor: false },
      });

      const framedNode = svg.querySelector(`[data-id="${framedRect.id}"]`);
      expect(framedNode).not.toBeNull();
      expect(framedNode?.getAttributeNS(null, "clip-path")).toBe(
        `url(#${frame.id})`,
      );
      expect(framedNode?.getAttributeNS(SVG_NS, "clip-path")).toBeNull();

      const roundedImgNode = svg.querySelector(`g[data-id="${roundedImg.id}"]`);
      expect(roundedImgNode).not.toBeNull();
      expect(roundedImgNode?.getAttributeNS(null, "clip-path")).toBe(
        `url(#image-clipPath-${roundedImg.id})`,
      );
      expect(roundedImgNode?.getAttributeNS(SVG_NS, "clip-path")).toBeNull();

      const serialized = new XMLSerializer().serializeToString(svg);
      expect(serialized).not.toMatch(/ns\d+:clip-path/);
      expect(serialized).toContain(`clip-path="url(#${frame.id})"`);
      expect(serialized).toContain(
        `clip-path="url(#image-clipPath-${roundedImg.id})"`,
      );
    });

    it("clips and applies combined frame opacity to embeddable placeholder, label, and foreignObject/link with valid XHTML namespace (#136)", async () => {
      const XHTML_NS = "http://www.w3.org/1999/xhtml";
      const frame = API.createElement({
        type: "frame",
        id: "frame-emb-136",
        x: 0,
        y: 0,
        width: 300,
        height: 220,
        opacity: 50,
      });
      const embeddable: NonDeleted<ExcalidrawEmbeddableElement> = {
        ...API.createElement({
          type: "embeddable",
          id: "emb-136",
          x: 20,
          y: 20,
          width: 240,
          height: 150,
          opacity: 50,
          frameId: frame.id,
        }),
        type: "embeddable",
        link: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      };

      // Verify placeholder label preserves opacity and frameId (Canvas & SVG parity)
      const syntheticLabel = createPlaceholderEmbeddableLabel(embeddable);
      expect(syntheticLabel.opacity).toBe(50);
      expect(syntheticLabel.frameId).toBe(frame.id);

      const svgWithEmbed = await exportScene({
        type: "svg",
        data: { elements: [embeddable, frame], appState: {}, files: {} },
        config: { canvasBackgroundColor: false, renderEmbeddables: true },
      });

      const embNodes = Array.from(
        svgWithEmbed.querySelectorAll(`[data-id="${embeddable.id}"]`),
      );
      expect(embNodes).toHaveLength(2);
      const [placeholderWrapper, embedWrapper] = embNodes;

      // Placeholder rectangle is frame-clipped and uses combined 0.5 * 0.5 = 0.25 opacity
      expect(placeholderWrapper.getAttributeNS(null, "clip-path")).toBe(
        `url(#${frame.id})`,
      );
      const placeholderInner = placeholderWrapper.firstElementChild;
      expect(placeholderInner?.getAttribute("stroke-opacity")).toBe("0.25");
      expect(placeholderInner?.getAttribute("fill-opacity")).toBe("0.25");

      // Placeholder text label is frame-clipped and uses combined 0.25 opacity
      const labelText = Array.from(svgWithEmbed.querySelectorAll("text")).find(
        (el) => el.textContent?.includes("https://"),
      );
      expect(labelText).toBeDefined();
      const labelTextGroup = labelText?.parentElement;
      expect(labelTextGroup?.getAttribute("stroke-opacity")).toBe("0.25");
      expect(labelTextGroup?.getAttribute("fill-opacity")).toBe("0.25");
      expect(
        labelTextGroup?.parentElement?.getAttributeNS(null, "clip-path"),
      ).toBe(`url(#${frame.id})`);

      // foreignObject wrapper is frame-clipped and carries combined 0.25 opacity
      expect(embedWrapper.getAttributeNS(null, "clip-path")).toBe(
        `url(#${frame.id})`,
      );
      const embedInner = embedWrapper.firstElementChild;
      expect(embedInner?.getAttribute("opacity")).toBe("0.25");

      const foreignObject = embedWrapper.querySelector("foreignObject");
      expect(foreignObject).not.toBeNull();
      const div = foreignObject?.firstElementChild;
      expect(div?.tagName.toLowerCase()).toBe("div");
      expect(div?.namespaceURI).toBe(XHTML_NS);
      expect(div?.getAttribute("xmlns")).toBe(XHTML_NS);
      const iframe = div?.firstElementChild;
      expect(iframe?.tagName.toLowerCase()).toBe("iframe");
      expect(iframe?.namespaceURI).toBe(XHTML_NS);

      // XMLSerializer must emit valid XML without duplicate xmlns or ns0:clip-path
      const serialized = new XMLSerializer().serializeToString(svgWithEmbed);
      expect(serialized).not.toMatch(/ns\d+:clip-path/);
      const divOpenTag = serialized.match(/<div\b[^>]*>/);
      expect(divOpenTag).not.toBeNull();
      expect(divOpenTag![0].match(/\bxmlns=/g) ?? []).toHaveLength(1);
      const outerDivOpenTag = svgWithEmbed.outerHTML.match(/<div\b[^>]*>/);
      expect(outerDivOpenTag).not.toBeNull();
      expect(outerDivOpenTag![0].match(/\bxmlns=/g) ?? []).toHaveLength(1);
      expect(svgWithEmbed.outerHTML).toContain(`xmlns="${XHTML_NS}"`);

      // Also verify renderEmbeddables: false (fallback <a> node) gets frame-clipped & 0.25 opacity
      const svgFallback = await exportScene({
        type: "svg",
        data: { elements: [embeddable, frame], appState: {}, files: {} },
        config: { canvasBackgroundColor: false, renderEmbeddables: false },
      });
      const fallbackNodes = Array.from(
        svgFallback.querySelectorAll(`[data-id="${embeddable.id}"]`),
      );
      expect(fallbackNodes).toHaveLength(2);
      expect(fallbackNodes[1].getAttributeNS(null, "clip-path")).toBe(
        `url(#${frame.id})`,
      );
      expect(fallbackNodes[1].firstElementChild?.getAttribute("opacity")).toBe(
        "0.25",
      );
      expect(svgFallback.querySelector("a a")).toBeNull();
      expect(fallbackNodes[1].querySelector("a")).toBeNull();
      const fallbackOuterAnchor = fallbackNodes[1].closest("a");
      expect(fallbackOuterAnchor).not.toBeNull();
      expect(fallbackOuterAnchor?.getAttribute("href")).toBe(embeddable.link);
      expect(fallbackOuterAnchor?.getAttribute("target")).toBe("_blank");
      expect(fallbackOuterAnchor?.getAttribute("rel")).toBe(
        "noopener noreferrer",
      );
    });

    it("avoids invalid nested <a> tags for linked embeddable and iframe fallback exports (#141)", async () => {
      const genericEmbed: NonDeleted<ExcalidrawEmbeddableElement> = {
        ...API.createElement({
          type: "embeddable",
          id: "emb-generic-141",
          x: 0,
          y: 0,
          width: 240,
          height: 150,
        }),
        type: "embeddable",
        seed: 141_001,
        link: "https://example.com/embed",
      };
      const documentEmbed: NonDeleted<ExcalidrawEmbeddableElement> = {
        ...API.createElement({
          type: "embeddable",
          id: "emb-doc-141",
          x: 300,
          y: 0,
          width: 240,
          height: 150,
        }),
        type: "embeddable",
        seed: 141_002,
        link: "https://twitter.com/excalidraw/status/1234567890",
      };
      const linkedIframe: NonDeleted<ExcalidrawIframeElement> = {
        ...API.createElement({
          type: "iframe",
          id: "iframe-linked-141",
          x: 600,
          y: 0,
          width: 240,
          height: 150,
        }),
        type: "iframe",
        seed: 141_003,
        link: "https://example.com/frame",
      };
      const unlinkedEmbed: NonDeleted<ExcalidrawEmbeddableElement> = {
        ...API.createElement({
          type: "embeddable",
          id: "emb-unlinked-141",
          x: 900,
          y: 0,
          width: 240,
          height: 150,
        }),
        type: "embeddable",
        seed: 141_004,
        link: null,
      };

      // 1. renderEmbeddables: false -> linked embeddable & iframe promote target/rel
      //    onto outer <a> with zero nested <a>; unlinked embeddable keeps single <a>.
      const svgDisabled = await exportScene({
        type: "svg",
        data: {
          elements: [genericEmbed, linkedIframe, unlinkedEmbed],
          appState: {},
          files: {},
        },
        config: {
          canvasBackgroundColor: false,
          renderEmbeddables: false,
          skipInliningFonts: true,
        },
      });
      expect(svgDisabled.querySelector("a a")).toBeNull();
      const disabledAnchors = Array.from(svgDisabled.querySelectorAll("a"));
      expect(disabledAnchors).toHaveLength(3);

      const genericAnchor = svgDisabled
        .querySelector(`[data-id="${genericEmbed.id}"]`)
        ?.closest("a");
      expect(genericAnchor?.getAttribute("href")).toBe(genericEmbed.link);
      expect(genericAnchor?.getAttribute("target")).toBe("_blank");
      expect(genericAnchor?.getAttribute("rel")).toBe("noopener noreferrer");
      expect(genericAnchor?.querySelectorAll("a")).toHaveLength(0);

      const iframeAnchor = svgDisabled
        .querySelector(`[data-id="${linkedIframe.id}"]`)
        ?.closest("a");
      expect(iframeAnchor?.getAttribute("href")).toBe(linkedIframe.link);
      expect(iframeAnchor?.getAttribute("target")).toBe("_blank");
      expect(iframeAnchor?.getAttribute("rel")).toBe("noopener noreferrer");
      expect(iframeAnchor?.querySelectorAll("a")).toHaveLength(0);

      const unlinkedNodes = Array.from(
        svgDisabled.querySelectorAll(`[data-id="${unlinkedEmbed.id}"]`),
      );
      expect(unlinkedNodes).toHaveLength(2);
      expect(unlinkedNodes[1].closest("a")).toBeNull();
      const unlinkedInnerAnchor = unlinkedNodes[1].querySelector("a");
      expect(unlinkedInnerAnchor).not.toBeNull();
      expect(unlinkedInnerAnchor?.getAttribute("href")).toBe("");
      expect(unlinkedInnerAnchor?.getAttribute("target")).toBe("_blank");
      expect(unlinkedInnerAnchor?.getAttribute("rel")).toBe(
        "noopener noreferrer",
      );

      // 2. renderEmbeddables: true with embedLink.type === "document" (srcdoc fallback)
      //    must also promote target/rel onto outer <a> without nesting <a>.
      const svgDocument = await exportScene({
        type: "svg",
        data: {
          elements: [documentEmbed],
          appState: {},
          files: {},
        },
        config: {
          canvasBackgroundColor: false,
          renderEmbeddables: true,
          skipInliningFonts: true,
        },
      });
      expect(svgDocument.querySelector("foreignObject")).toBeNull();
      expect(svgDocument.querySelector("a a")).toBeNull();
      const docAnchors = Array.from(svgDocument.querySelectorAll("a"));
      expect(docAnchors).toHaveLength(1);
      expect(docAnchors[0].getAttribute("href")).toBe(documentEmbed.link);
      expect(docAnchors[0].getAttribute("target")).toBe("_blank");
      expect(docAnchors[0].getAttribute("rel")).toBe("noopener noreferrer");
    });

    it("roughSVGDrawWithPrecision matches RoughSVG.draw byte-for-byte and SHA-256 across all RoughJS op/fill/dash variants and float64 half-cent boundaries without calling toFixed on standard coords (#143)", () => {
      const sha256 = (s: string) =>
        createHash("sha256").update(s, "utf8").digest("hex");

      const svgRoot = document.createElementNS(SVG_NS, "svg");
      const rsvg = rough.svg(svgRoot);
      const drawOracle = (drawable: Drawable, precision?: number) => {
        if (typeof precision === "undefined") {
          return rsvg.draw(drawable);
        }
        return rsvg.draw({
          sets: drawable.sets,
          shape: drawable.shape,
          options: { ...drawable.options, fixedDecimalPlaceDigits: precision },
        });
      };

      // 1. All RoughJS drawable types: path, fillPath (rect/curve/polygon), fillSketch
      //    (fillWeight < 0 and >= 0), strokeLineDash/Offset, fillLineDash/Offset
      const baseOpts = rsvg.getDefaultOptions();
      const shapeDrawables: Drawable[] = [
        rsvg.generator.rectangle(10.1234, 20.5678, 120.912, 80.345, {
          seed: 143_001,
          fill: "#ff0000",
          fillStyle: "hachure",
          fillWeight: -1,
          strokeLineDash: [8, 4],
          strokeLineDashOffset: 2,
          fillLineDash: [6, 3],
          fillLineDashOffset: 1.5,
        }),
        rsvg.generator.ellipse(50.333, 60.666, 90.111, 70.777, {
          seed: 143_002,
          fill: "#00ff00",
          fillStyle: "solid",
          fillWeight: 2.5,
        }),
        rsvg.generator.polygon(
          [
            [0.123, 0.456],
            [80.789, 15.321],
            [40.654, 95.987],
          ],
          {
            seed: 143_003,
            fill: "#0000ff",
            fillStyle: "solid",
          },
        ),
        rsvg.generator.curve(
          [
            [1.111, 2.222],
            [30.333, 12.444],
            [60.555, 45.666],
            [10.777, 80.888],
          ],
          {
            seed: 143_004,
            fill: "#abcdef",
            fillStyle: "solid",
          },
        ),
        {
          shape: "path",
          sets: [{ type: "path", ops: [] }],
          options: { ...baseOpts, stroke: "#111", strokeWidth: 2 },
        },
      ];

      for (const drawable of shapeDrawables) {
        for (const precision of [
          MAX_DECIMALS_FOR_SVG_EXPORT,
          0,
          3,
          undefined,
        ]) {
          const expectedHtml = drawOracle(drawable, precision).outerHTML;
          const actualHtml = roughSVGDrawWithPrecision(
            rsvg,
            drawable,
            precision,
          ).outerHTML;
          expect(actualHtml).toBe(expectedHtml);
          expect(sha256(actualHtml)).toBe(sha256(expectedHtml));
        }
      }

      // 2. Exhaustive float64 half-cent & edge-value oracle parity (precision = 2)
      const edgeNums = [
        0,
        -0,
        1,
        -1,
        0.004,
        -0.004,
        0.0049999,
        -0.0049999,
        0.005,
        -0.005,
        0.0050001,
        -0.0050001,
        0.009,
        -0.009,
        0.01,
        -0.01,
        0.015,
        -0.015,
        0.145,
        -0.145,
        0.15,
        -0.15,
        1.005,
        -1.005,
        1.15,
        -1.15,
        2.675,
        -2.675,
        9.995,
        -9.995,
        9.999,
        -9.999,
        99.995,
        -99.995,
        1e-7,
        -1e-7,
        1e-6,
        -1e-6,
        5e-324,
        -5e-324,
        Number.EPSILON,
        9999999.994,
        9999999.995,
        9999999.996,
        9999999.999,
        -9999999.999,
        1e7,
        -1e7,
        1e20,
        1e21,
        1e25,
        1e308,
        -1e308,
        2147483647,
        -2147483648,
        2147483648,
        -2147483649,
        Number.MAX_SAFE_INTEGER,
        -Number.MAX_SAFE_INTEGER,
        NaN,
        Infinity,
        -Infinity,
      ];
      const halfCentNums: number[] = [...edgeNums];
      const perturbs = [
        0, 1e-12, -1e-12, 1e-9, -1e-9, 1e-7, -1e-7, 1e-5, -1e-5,
      ];
      for (let k = -500; k <= 500; k++) {
        const base = k * 0.005;
        for (const p of perturbs) {
          halfCentNums.push(base + p);
        }
      }

      const boundaryOps: OpSet["ops"] = [];
      for (let i = 0; i + 5 < halfCentNums.length; i += 6) {
        boundaryOps.push({
          op: "move",
          data: [halfCentNums[i], halfCentNums[i + 1]],
        });
        boundaryOps.push({
          op: "lineTo",
          data: [halfCentNums[i + 2], halfCentNums[i + 3]],
        });
        boundaryOps.push({
          op: "bcurveTo",
          data: [
            halfCentNums[i],
            halfCentNums[i + 1],
            halfCentNums[i + 2],
            halfCentNums[i + 3],
            halfCentNums[i + 4],
            halfCentNums[i + 5],
          ],
        });
      }
      const boundaryDrawable: Drawable = {
        shape: "path",
        sets: [{ type: "path", ops: boundaryOps }],
        options: { ...baseOpts, stroke: "#1e1e1e", strokeWidth: 2 },
      };
      const expectedBoundary = drawOracle(
        boundaryDrawable,
        MAX_DECIMALS_FOR_SVG_EXPORT,
      ).outerHTML;
      const actualBoundary = roughSVGDrawWithPrecision(
        rsvg,
        boundaryDrawable,
        MAX_DECIMALS_FOR_SVG_EXPORT,
      ).outerHTML;
      expect(actualBoundary).toBe(expectedBoundary);
      expect(sha256(actualBoundary)).toBe(sha256(expectedBoundary));

      // 3. Standard non-half-cent coordinates avoid Number.prototype.toFixed completely
      const standardDrawable: Drawable = {
        shape: "rectangle",
        sets: [
          {
            type: "path",
            ops: [
              { op: "move", data: [0, -0] },
              { op: "lineTo", data: [12.342, -56.789] },
              {
                op: "bcurveTo",
                data: [0.004, -0.004, 1.102, -1.102, 99.999, -99.999],
              },
              { op: "lineTo", data: [42, -17] },
            ],
          },
        ],
        options: { ...baseOpts, stroke: "#1e1e1e", strokeWidth: 2 },
      };
      const expectedStd = drawOracle(
        standardDrawable,
        MAX_DECIMALS_FOR_SVG_EXPORT,
      ).outerHTML;
      const toFixedSpy = vi.spyOn(Number.prototype, "toFixed");
      try {
        const actualStd = roughSVGDrawWithPrecision(
          rsvg,
          standardDrawable,
          MAX_DECIMALS_FOR_SVG_EXPORT,
        ).outerHTML;
        expect(actualStd).toBe(expectedStd);
        expect(sha256(actualStd)).toBe(sha256(expectedStd));
        expect(toFixedSpy).toHaveBeenCalledTimes(0);
      } finally {
        toFixedSpy.mockRestore();
      }

      // 4. Malformed short op data and spied rsvg.draw cleanly fall back identically
      const shortDataDrawable: Drawable = {
        shape: "path",
        sets: [
          {
            type: "path",
            ops: [
              { op: "move", data: [1.234] },
              { op: "bcurveTo", data: [1.234, 2.345] },
            ],
          },
        ],
        options: { ...baseOpts, stroke: "#1e1e1e", strokeWidth: 2 },
      };
      expect(
        roughSVGDrawWithPrecision(
          rsvg,
          shortDataDrawable,
          MAX_DECIMALS_FOR_SVG_EXPORT,
        ).outerHTML,
      ).toBe(
        drawOracle(shortDataDrawable, MAX_DECIMALS_FOR_SVG_EXPORT).outerHTML,
      );

      const drawSpy = vi.spyOn(rsvg, "draw");
      try {
        const spiedHtml = roughSVGDrawWithPrecision(
          rsvg,
          standardDrawable,
          MAX_DECIMALS_FOR_SVG_EXPORT,
        ).outerHTML;
        expect(drawSpy).toHaveBeenCalledTimes(1);
        expect(spiedHtml).toBe(expectedStd);
      } finally {
        drawSpy.mockRestore();
      }
    });

    it("propagates frame opacity to SVG frame stroke and both SVG and Canvas frame labels while preserving opaque defaults (#136)", async () => {
      const translucentFrame = {
        ...API.createElement({
          type: "frame",
          id: "frame-translucent-136",
          x: 0,
          y: 0,
          width: 200,
          height: 120,
          opacity: 40,
        }),
        name: "Translucent Frame",
      };
      const opaqueFrame = {
        ...API.createElement({
          type: "frame",
          id: "frame-opaque-136",
          x: 260,
          y: 0,
          width: 200,
          height: 120,
          opacity: 100,
        }),
        name: "Opaque Frame",
      };

      const svg = await exportScene({
        type: "svg",
        data: {
          elements: [translucentFrame, opaqueFrame],
          appState: {},
          files: {},
        },
        config: { canvasBackgroundColor: false },
      });

      const translucentRect = svg.querySelector(
        `rect[data-id="${translucentFrame.id}"]`,
      );
      expect(translucentRect?.getAttribute("stroke-opacity")).toBe("0.4");

      const opaqueRect = svg.querySelector(`rect[data-id="${opaqueFrame.id}"]`);
      expect(opaqueRect?.getAttribute("stroke-opacity")).toBeNull();

      const textEls = Array.from(svg.querySelectorAll("text"));
      const translucentLabel = textEls.find(
        (el) => el.textContent === "Translucent Frame",
      );
      expect(
        translucentLabel?.parentElement?.getAttribute("fill-opacity"),
      ).toBe("0.4");
      expect(
        translucentLabel?.parentElement?.getAttribute("stroke-opacity"),
      ).toBe("0.4");

      const opaqueLabel = textEls.find(
        (el) => el.textContent === "Opaque Frame",
      );
      expect(
        opaqueLabel?.parentElement?.getAttribute("fill-opacity"),
      ).toBeNull();

      // Canvas export must also assign frame opacity to the synthetic frame label
      const renderSpy = vi.spyOn(staticSceneModule, "renderStaticScene");
      try {
        await exportScene({
          type: "canvas",
          data: {
            elements: [translucentFrame, opaqueFrame],
            appState: {},
            files: {},
          },
          config: { canvasBackgroundColor: false },
        });
        expect(renderSpy).toHaveBeenCalledTimes(1);
        const { visibleElements } = renderSpy.mock.calls[0][0];
        const canvasTranslucentLabel = visibleElements.find(
          (el) => el.type === "text" && el.text === "Translucent Frame",
        );
        const canvasOpaqueLabel = visibleElements.find(
          (el) => el.type === "text" && el.text === "Opaque Frame",
        );
        expect(canvasTranslucentLabel?.opacity).toBe(40);
        expect(canvasOpaqueLabel?.opacity).toBe(100);
      } finally {
        renderSpy.mockRestore();
      }
    });

    it("anchors right-aligned RTL text to start at x=width while preserving LTR and left/center RTL alignment (#136)", async () => {
      const rtlRight = API.createElement({
        type: "text",
        id: "rtl-right-136",
        x: 0,
        y: 0,
        width: 200,
        height: 30,
        text: "שלום עולם",
        textAlign: "right",
      });
      const rtlLeft = API.createElement({
        type: "text",
        id: "rtl-left-136",
        x: 0,
        y: 50,
        width: 200,
        height: 30,
        text: "שלום עולם",
        textAlign: "left",
      });
      const rtlCenter = API.createElement({
        type: "text",
        id: "rtl-center-136",
        x: 0,
        y: 100,
        width: 200,
        height: 30,
        text: "שלום עולם",
        textAlign: "center",
      });
      const ltrLeft = API.createElement({
        type: "text",
        id: "ltr-left-136",
        x: 0,
        y: 150,
        width: 200,
        height: 30,
        text: "Hello World",
        textAlign: "left",
      });
      const ltrRight = API.createElement({
        type: "text",
        id: "ltr-right-136",
        x: 0,
        y: 200,
        width: 200,
        height: 30,
        text: "Hello World",
        textAlign: "right",
      });

      const svg = await exportScene({
        type: "svg",
        data: {
          elements: [rtlRight, rtlLeft, rtlCenter, ltrLeft, ltrRight],
          appState: {},
          files: {},
        },
        config: { canvasBackgroundColor: false },
      });

      const getTextNode = (id: string) =>
        svg.querySelector(`[data-id="${id}"] text`);

      expect(getTextNode(rtlRight.id)?.getAttribute("direction")).toBe("rtl");
      expect(getTextNode(rtlRight.id)?.getAttribute("text-anchor")).toBe(
        "start",
      );
      expect(getTextNode(rtlRight.id)?.getAttribute("x")).toBe("200");

      expect(getTextNode(rtlLeft.id)?.getAttribute("direction")).toBe("rtl");
      expect(getTextNode(rtlLeft.id)?.getAttribute("text-anchor")).toBe("end");
      expect(getTextNode(rtlLeft.id)?.getAttribute("x")).toBe("0");

      expect(getTextNode(rtlCenter.id)?.getAttribute("direction")).toBe("rtl");
      expect(getTextNode(rtlCenter.id)?.getAttribute("text-anchor")).toBe(
        "middle",
      );
      expect(getTextNode(rtlCenter.id)?.getAttribute("x")).toBe("100");

      expect(getTextNode(ltrLeft.id)?.getAttribute("direction")).toBe("ltr");
      expect(getTextNode(ltrLeft.id)?.getAttribute("text-anchor")).toBe(
        "start",
      );
      expect(getTextNode(ltrLeft.id)?.getAttribute("x")).toBe("0");

      expect(getTextNode(ltrRight.id)?.getAttribute("direction")).toBe("ltr");
      expect(getTextNode(ltrRight.id)?.getAttribute("text-anchor")).toBe("end");
      expect(getTextNode(ltrRight.id)?.getAttribute("x")).toBe("200");
    });

    it("places image <symbol> inside svg > defs for single-frame exports and linked images (#136)", async () => {
      const fileId = "file-sym-136" as FileId;
      const files: BinaryFiles = {
        [fileId]: {
          id: fileId,
          dataURL: TINY_PNG_DATA_URL,
          mimeType: MIME_TYPES.png,
          created: 1,
        },
      };

      // Part A: single-frame export with two images reusing the same fileId
      const frame = API.createElement({
        type: "frame",
        id: "frame-sym-136",
        x: 0,
        y: 0,
        width: 300,
        height: 200,
      });
      const frameImg1 = API.createElement({
        type: "image",
        id: "frame-img-1-136",
        x: 10,
        y: 10,
        width: 80,
        height: 80,
        fileId,
        status: "saved",
        frameId: frame.id,
      });
      const frameImg2 = API.createElement({
        type: "image",
        id: "frame-img-2-136",
        x: 120,
        y: 10,
        width: 80,
        height: 80,
        fileId,
        status: "saved",
        frameId: frame.id,
      });

      const frameSvg = await exportScene({
        type: "svg",
        data: {
          elements: [frameImg1, frameImg2, frame],
          appState: {},
          files,
        },
        config: { exportingFrame: frame, canvasBackgroundColor: false },
      });

      const frameDefs =
        Array.from(frameSvg.children).find(
          (el) => el.tagName.toLowerCase() === "defs",
        ) ?? null;
      expect(frameDefs).not.toBeNull();
      const frameSymbols = Array.from(frameSvg.querySelectorAll("symbol"));
      expect(frameSymbols).toHaveLength(1);
      expect(frameSymbols[0].parentElement).toBe(frameDefs);
      expect(frameSvg.querySelector("g[clip-path] symbol")).toBeNull();

      // Part B: linked image must also place <symbol> in svg > defs, never inside <a>
      const linkedImg = {
        ...API.createElement({
          type: "image",
          id: "linked-img-136",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          fileId,
          status: "saved",
        }),
        link: "https://example.com",
      };

      const linkedSvg = await exportScene({
        type: "svg",
        data: { elements: [linkedImg], appState: {}, files },
        config: { canvasBackgroundColor: false },
      });

      const linkedDefs =
        Array.from(linkedSvg.children).find(
          (el) => el.tagName.toLowerCase() === "defs",
        ) ?? null;
      expect(linkedDefs).not.toBeNull();
      const linkedSymbols = Array.from(linkedSvg.querySelectorAll("symbol"));
      expect(linkedSymbols).toHaveLength(1);
      expect(linkedSymbols[0].parentElement).toBe(linkedDefs);
      expect(linkedSvg.querySelector("a symbol")).toBeNull();
    });

    it("gathers rendered element.text glyphs (NFC/truncated) in Fonts font loading (#136)", async () => {
      const mockFonts = {
        has: () => true,
        add: vi.fn(),
        check: vi.fn((_font: string, _text?: string) => false),
        load: vi.fn(async (_font: string, _text?: string) => [] as FontFace[]),
      };
      const customDoc = document.implementation.createHTMLDocument();
      Object.defineProperty(customDoc, "fonts", {
        value: mockFonts,
        configurable: true,
      });

      const nfcTextElement: NonDeleted<ExcalidrawTextElement> = {
        ...API.createElement({
          type: "text",
          id: "nfc-text-136",
          text: "Caf\u00e9",
          fontFamily: FONT_FAMILY.Excalifont,
        }),
        text: "Caf\u00e9",
        originalText: "Cafe\u0301",
      };

      const truncatedTextElement: NonDeleted<ExcalidrawTextElement> = {
        ...API.createElement({
          type: "text",
          id: "trunc-text-136",
          text: "Hi...",
          fontFamily: FONT_FAMILY.Excalifont,
        }),
        text: "Hi...",
        originalText: "Hi there",
      };

      await Fonts.loadElementsFonts(
        [nfcTextElement, truncatedTextElement],
        customDoc,
      );

      expect(mockFonts.load).toHaveBeenCalledTimes(1);
      const loadedChars = mockFonts.load.mock.calls[0][1];
      expect(loadedChars).toContain("\u00e9");
      expect(loadedChars).toContain(".");
    });

    it("forwards config.environment.document to Fonts.loadElementsFonts during export (#136)", async () => {
      const customDoc = document.implementation.createHTMLDocument();
      const loadSpy = vi
        .spyOn(Fonts, "loadElementsFonts")
        .mockResolvedValue([]);
      try {
        await exportScene({
          type: "canvas",
          data: {
            elements: [
              API.createElement({
                type: "text",
                id: "doc-font-136",
                text: "Hello",
                fontFamily: FONT_FAMILY.Excalifont,
              }),
            ],
            appState: {},
            files: {},
          },
          config: {
            environment: {
              document: customDoc,
            },
          },
        });

        expect(loadSpy).toHaveBeenCalledTimes(1);
        expect(loadSpy.mock.calls[0][1]).toBe(customDoc);
      } finally {
        loadSpy.mockRestore();
      }
    });
  });
});
