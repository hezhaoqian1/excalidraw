import {
  BOUND_TEXT_PADDING,
  FRAME_STYLE,
  MAX_DECIMALS_FOR_SVG_EXPORT,
  SVG_NS,
  THEME,
  DARK_THEME_FILTER,
  getFontFamilyString,
  isRTL,
  isTestEnv,
  getVerticalOffset,
  applyDarkModeFilter,
  MIME_TYPES,
  STICKY_NOTE_EDGE_SHADOW_OPACITY,
  STICKY_NOTE_EDGE_SHADOW_WIDTH,
  STICKY_NOTE_FOOTER,
  STICKY_NOTE_SHADOW_OPACITY,
} from "@excalidraw/common";
import { normalizeLink, toValidURL } from "@excalidraw/common";
import { hashString } from "@excalidraw/element";
import { getUncroppedWidthAndHeight } from "@excalidraw/element";
import {
  createPlaceholderEmbeddableLabel,
  getEmbedLink,
} from "@excalidraw/element";
import { LinearElementEditor } from "@excalidraw/element";
import { getBoundTextElement, getContainerElement } from "@excalidraw/element";
import { getLineHeightInPx } from "@excalidraw/element";
import {
  isArrowElement,
  isIframeLikeElement,
  isInitializedImageElement,
  isTextElement,
} from "@excalidraw/element";

import { getContainingFrame, isFrameClippable } from "@excalidraw/element";

import { getCornerRadius, isPathALoop } from "@excalidraw/element";

import { ShapeCache } from "@excalidraw/element";
import {
  getStickyNoteFooter,
  getStickyNotePathCommands,
  type StickyNotePathCommand,
} from "@excalidraw/element";

import {
  getElementAbsoluteCoords,
  getElementBounds,
} from "@excalidraw/element";

import { RoughSVG } from "roughjs/bin/svg";

import type {
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  ExcalidrawTextElementWithContainer,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type { RenderableElementsMap, SVGRenderConfig } from "../scene/types";
import type { AppState, BinaryFiles } from "../types";

import type { Drawable, OpSet } from "roughjs/bin/core";

type SvgRenderSession = {
  ownerDocument: Document;
  isTest: boolean;
  isDarkTheme: boolean;
  defsHost: Element;
  cachedDefs: Element | null;
  knownIds: Set<string>;
};

const XHTML_NS = "http://www.w3.org/1999/xhtml";
const XMLNS_NS = "http://www.w3.org/2000/xmlns/";

const getSvgDefsHost = (svgRoot: SVGElement): Element => {
  if (svgRoot.ownerSVGElement) {
    return svgRoot.ownerSVGElement;
  }
  let node: Element | null = svgRoot;
  while (node) {
    if (node.tagName.toLowerCase() === "svg") {
      return node;
    }
    node = node.parentElement;
  }
  return svgRoot;
};

const ROUGH_FIXED2_SUFFIX = Array.from({ length: 100 }, (_, i) =>
  i === 0 ? "" : i % 10 === 0 ? `.${i / 10}` : i < 10 ? `.0${i}` : `.${i}`,
);

const formatRoughFixed2 = (d: number): string => {
  if ((d | 0) === d) {
    return `${d}`;
  }
  const abs = d < 0 ? -d : d;
  // For |d| < 1e7, |fl(abs * 100) - 100 * abs| <= 0.5 * ulp(1e9) = 2^-24 (~5.96e-8).
  // Staying > 1e-5 away from the 0.5 half-cent boundary (>165x margin) proves
  // exact agreement with ECMA-262 `${+d.toFixed(2)}` (including -0.004 -> "0",
  // trailing-zero stripping, and 9999999.999 -> "10000000").
  if (abs < 1e7) {
    const scaled = abs * 100;
    const floor = scaled | 0;
    const rem = scaled - floor;
    if (rem < 0.49999 || rem > 0.50001) {
      const t = rem > 0.5 ? floor + 1 : floor;
      if (t === 0) {
        return "0";
      }
      const whole = (t / 100) | 0;
      const frac = t - whole * 100;
      return d < 0
        ? `-${whole}${ROUGH_FIXED2_SUFFIX[frac]}`
        : `${whole}${ROUGH_FIXED2_SUFFIX[frac]}`;
    }
  }
  return `${+d.toFixed(2)}`;
};

const roughOpsToPathFast = (
  rsvg: RoughSVG,
  drawing: OpSet,
  fixedDecimals?: number,
): string => {
  const ops = drawing.ops;
  const len = ops.length;
  if (!len) {
    return "";
  }

  let path = "";
  if (fixedDecimals === 2) {
    for (let i = 0; i < len; i++) {
      const item = ops[i];
      const data = item.data;
      switch (item.op) {
        case "move": {
          if (
            data.length < 2 ||
            typeof data[0] !== "number" ||
            typeof data[1] !== "number"
          ) {
            return rsvg.opsToPath(drawing, fixedDecimals);
          }
          path += `M${formatRoughFixed2(data[0])} ${formatRoughFixed2(
            data[1],
          )} `;
          break;
        }
        case "bcurveTo": {
          if (
            data.length < 6 ||
            typeof data[0] !== "number" ||
            typeof data[1] !== "number" ||
            typeof data[2] !== "number" ||
            typeof data[3] !== "number" ||
            typeof data[4] !== "number" ||
            typeof data[5] !== "number"
          ) {
            return rsvg.opsToPath(drawing, fixedDecimals);
          }
          path += `C${formatRoughFixed2(data[0])} ${formatRoughFixed2(
            data[1],
          )}, ${formatRoughFixed2(data[2])} ${formatRoughFixed2(
            data[3],
          )}, ${formatRoughFixed2(data[4])} ${formatRoughFixed2(data[5])} `;
          break;
        }
        case "lineTo": {
          if (
            data.length < 2 ||
            typeof data[0] !== "number" ||
            typeof data[1] !== "number"
          ) {
            return rsvg.opsToPath(drawing, fixedDecimals);
          }
          path += `L${formatRoughFixed2(data[0])} ${formatRoughFixed2(
            data[1],
          )} `;
          break;
        }
        default:
          return rsvg.opsToPath(drawing, fixedDecimals);
      }
    }
  } else if (typeof fixedDecimals === "number" && fixedDecimals >= 0) {
    if (!Number.isInteger(fixedDecimals) || fixedDecimals > 100) {
      return rsvg.opsToPath(drawing, fixedDecimals);
    }
    for (let i = 0; i < len; i++) {
      const item = ops[i];
      const data = item.data;
      switch (item.op) {
        case "move": {
          if (
            data.length < 2 ||
            typeof data[0] !== "number" ||
            typeof data[1] !== "number"
          ) {
            return rsvg.opsToPath(drawing, fixedDecimals);
          }
          path += `M${+data[0].toFixed(fixedDecimals)} ${+data[1].toFixed(
            fixedDecimals,
          )} `;
          break;
        }
        case "bcurveTo": {
          if (
            data.length < 6 ||
            typeof data[0] !== "number" ||
            typeof data[1] !== "number" ||
            typeof data[2] !== "number" ||
            typeof data[3] !== "number" ||
            typeof data[4] !== "number" ||
            typeof data[5] !== "number"
          ) {
            return rsvg.opsToPath(drawing, fixedDecimals);
          }
          path += `C${+data[0].toFixed(fixedDecimals)} ${+data[1].toFixed(
            fixedDecimals,
          )}, ${+data[2].toFixed(fixedDecimals)} ${+data[3].toFixed(
            fixedDecimals,
          )}, ${+data[4].toFixed(fixedDecimals)} ${+data[5].toFixed(
            fixedDecimals,
          )} `;
          break;
        }
        case "lineTo": {
          if (
            data.length < 2 ||
            typeof data[0] !== "number" ||
            typeof data[1] !== "number"
          ) {
            return rsvg.opsToPath(drawing, fixedDecimals);
          }
          path += `L${+data[0].toFixed(fixedDecimals)} ${+data[1].toFixed(
            fixedDecimals,
          )} `;
          break;
        }
        default:
          return rsvg.opsToPath(drawing, fixedDecimals);
      }
    }
  } else {
    for (let i = 0; i < len; i++) {
      const item = ops[i];
      const data = item.data;
      switch (item.op) {
        case "move":
          path += `M${data[0]} ${data[1]} `;
          break;
        case "bcurveTo":
          path += `C${data[0]} ${data[1]}, ${data[2]} ${data[3]}, ${data[4]} ${data[5]} `;
          break;
        case "lineTo":
          path += `L${data[0]} ${data[1]} `;
          break;
        default:
          return rsvg.opsToPath(drawing, fixedDecimals);
      }
    }
    return path.trim();
  }

  return path.length > 0 && path.charCodeAt(path.length - 1) === 32
    ? path.slice(0, -1)
    : path.trim();
};

const getRoughSvgOwnerDocument = (
  rsvg: RoughSVG,
  ownerDocument?: Document,
): Document | null => {
  if (ownerDocument) {
    return ownerDocument;
  }
  return (
    (rsvg as unknown as { svg?: SVGSVGElement }).svg?.ownerDocument ?? null
  );
};

export const roughSVGDrawWithPrecision = (
  rsvg: RoughSVG,
  drawable: Drawable,
  precision?: number,
  ownerDocument?: Document,
): SVGGElement => {
  const doc = getRoughSvgOwnerDocument(rsvg, ownerDocument);
  if (
    !doc ||
    rsvg.draw !== RoughSVG.prototype.draw ||
    rsvg.opsToPath !== RoughSVG.prototype.opsToPath
  ) {
    if (typeof precision === "undefined") {
      return rsvg.draw(drawable);
    }
    const pshape: Drawable = {
      sets: drawable.sets,
      shape: drawable.shape,
      options: { ...drawable.options, fixedDecimalPlaceDigits: precision },
    };
    return rsvg.draw(pshape);
  }

  const sets = drawable.sets || [];
  const o = drawable.options || rsvg.getDefaultOptions();
  const effectivePrecision =
    typeof precision === "undefined"
      ? drawable.options?.fixedDecimalPlaceDigits
      : precision;
  const g = doc.createElementNS(SVG_NS, "g") as SVGGElement;

  for (let i = 0; i < sets.length; i++) {
    const drawing = sets[i];
    let path: SVGPathElement | null = null;
    switch (drawing.type) {
      case "path": {
        path = doc.createElementNS(SVG_NS, "path") as SVGPathElement;
        path.setAttribute(
          "d",
          roughOpsToPathFast(rsvg, drawing, effectivePrecision),
        );
        path.setAttribute("stroke", o.stroke);
        path.setAttribute("stroke-width", `${o.strokeWidth}`);
        path.setAttribute("fill", "none");
        if (o.strokeLineDash) {
          path.setAttribute(
            "stroke-dasharray",
            o.strokeLineDash.join(" ").trim(),
          );
        }
        if (o.strokeLineDashOffset) {
          path.setAttribute("stroke-dashoffset", `${o.strokeLineDashOffset}`);
        }
        break;
      }
      case "fillPath": {
        path = doc.createElementNS(SVG_NS, "path") as SVGPathElement;
        path.setAttribute(
          "d",
          roughOpsToPathFast(rsvg, drawing, effectivePrecision),
        );
        path.setAttribute("stroke", "none");
        path.setAttribute("stroke-width", "0");
        path.setAttribute("fill", o.fill || "");
        if (drawable.shape === "curve" || drawable.shape === "polygon") {
          path.setAttribute("fill-rule", "evenodd");
        }
        break;
      }
      case "fillSketch": {
        let fweight = o.fillWeight;
        if (fweight < 0) {
          fweight = o.strokeWidth / 2;
        }
        path = doc.createElementNS(SVG_NS, "path") as SVGPathElement;
        path.setAttribute(
          "d",
          roughOpsToPathFast(rsvg, drawing, effectivePrecision),
        );
        path.setAttribute("stroke", o.fill || "");
        path.setAttribute("stroke-width", `${fweight}`);
        path.setAttribute("fill", "none");
        if (o.fillLineDash) {
          path.setAttribute(
            "stroke-dasharray",
            o.fillLineDash.join(" ").trim(),
          );
        }
        if (o.fillLineDashOffset) {
          path.setAttribute("stroke-dashoffset", `${o.fillLineDashOffset}`);
        }
        break;
      }
    }
    if (path) {
      g.appendChild(path);
    }
  }

  return g;
};

const maybeWrapNodesInFrameClipPath = (
  element: Readonly<NonDeletedExcalidrawElement>,
  nodes: SVGElement[],
  frameRendering: AppState["frameRendering"],
  elementsMap: RenderableElementsMap,
  containingFrame: ExcalidrawFrameLikeElement | null,
  ownerDocument: Document,
) => {
  if (
    !containingFrame ||
    !frameRendering.enabled ||
    !frameRendering.clip ||
    !isFrameClippable(element, elementsMap)
  ) {
    return null;
  }
  const g = ownerDocument.createElementNS(SVG_NS, "g");
  g.setAttribute("clip-path", `url(#${containingFrame.id})`);
  for (let i = 0; i < nodes.length; i++) {
    g.appendChild(nodes[i]);
  }
  return g;
};

const renderElementToSvg = (
  element: Readonly<NonDeletedExcalidrawElement>,
  elementsMap: RenderableElementsMap,
  rsvg: RoughSVG,
  svgRoot: SVGElement,
  files: BinaryFiles,
  offsetX: number,
  offsetY: number,
  renderConfig: SVGRenderConfig,
  session: SvgRenderSession,
) => {
  const { ownerDocument, isTest, isDarkTheme } = session;
  let cx: number;
  let cy: number;
  if (
    element.type === "line" ||
    element.type === "arrow" ||
    element.type === "freedraw"
  ) {
    const [x1, y1, x2, y2] = getElementAbsoluteCoords(element, elementsMap);
    cx = (x2 - x1) / 2 - (element.x - x1);
    cy = (y2 - y1) / 2 - (element.y - y1);
  } else if (element.type === "text") {
    const container = element.containerId
      ? getContainerElement(element, elementsMap)
      : null;
    if (isArrowElement(container)) {
      const [x1, y1, x2, y2] = getElementAbsoluteCoords(container, elementsMap);

      const boundTextCoords = LinearElementEditor.getBoundTextElementPosition(
        container,
        element as ExcalidrawTextElementWithContainer,
        elementsMap,
      );
      cx = (x2 - x1) / 2 - (boundTextCoords.x - x1);
      cy = (y2 - y1) / 2 - (boundTextCoords.y - y1);
      offsetX = offsetX + boundTextCoords.x - element.x;
      offsetY = offsetY + boundTextCoords.y - element.y;
    } else if (
      Number.isFinite(element.x) &&
      Number.isFinite(element.y) &&
      Number.isFinite(element.width) &&
      Number.isFinite(element.height)
    ) {
      // Exact IEEE-754 parity with `(x2 - x1) / 2 - (element.x - x1)`
      const x1 = element.x;
      const y1 = element.y;
      cx = (x1 + element.width - x1) / 2;
      cy = (y1 + element.height - y1) / 2;
    } else {
      const [x1, y1, x2, y2] = getElementAbsoluteCoords(element, elementsMap);
      cx = (x2 - x1) / 2 - (element.x - x1);
      cy = (y2 - y1) / 2 - (element.y - y1);
    }
  } else if (
    Number.isFinite(element.x) &&
    Number.isFinite(element.y) &&
    Number.isFinite(element.width) &&
    Number.isFinite(element.height)
  ) {
    // Exact IEEE-754 parity with `(x2 - x1) / 2 - (element.x - x1)`
    const x1 = element.x;
    const y1 = element.y;
    cx = (x1 + element.width - x1) / 2;
    cy = (y1 + element.height - y1) / 2;
  } else {
    const [x1, y1, x2, y2] = getElementAbsoluteCoords(element, elementsMap);
    cx = (x2 - x1) / 2 - (element.x - x1);
    cy = (y2 - y1) / 2 - (element.y - y1);
  }
  const degree = (180 * element.angle) / Math.PI;

  // element to append node to, most of the time svgRoot
  let root = svgRoot;
  let rootAnchorTag: SVGElement | null = null;

  // if the element has a link, create an anchor tag and make that the new root
  if (element.link) {
    const anchorTag = ownerDocument.createElementNS(SVG_NS, "a");
    anchorTag.setAttribute("href", normalizeLink(element.link));
    root.appendChild(anchorTag);
    root = anchorTag;
    rootAnchorTag = anchorTag;
  }

  const addToRoot = (node: SVGElement, element: ExcalidrawElement) => {
    if (isTest) {
      node.setAttribute("data-id", element.id);
    }
    root.appendChild(node);
  };

  const containingFrame = element.frameId
    ? getContainingFrame(element, elementsMap)
    : null;
  const opacity = ((containingFrame?.opacity ?? 100) * element.opacity) / 10000;

  switch (element.type) {
    case "selection": {
      // Since this is used only during editing experience, which is canvas based,
      // this should not happen
      throw new Error("Selection rendering is not supported for SVG");
    }
    case "stickynote": {
      const getPathData = (commands: StickyNotePathCommand[]) =>
        commands
          .map((command) => {
            if (command.type === "move") {
              return `M ${command.point.x} ${command.point.y}`;
            }
            if (command.type === "line") {
              return `L ${command.point.x} ${command.point.y}`;
            }
            return `Q ${command.control.x} ${command.control.y} ${command.point.x} ${command.point.y}`;
          })
          .join(" ")
          .concat(" Z");

      const createPath = (
        commands: StickyNotePathCommand[],
        fill: string,
        fillOpacity?: number,
      ) => {
        const path = svgRoot.ownerDocument.createElementNS(SVG_NS, "path");
        path.setAttribute("d", getPathData(commands));
        path.setAttribute("fill", fill);
        if (typeof fillOpacity !== "undefined") {
          path.setAttribute("fill-opacity", `${fillOpacity}`);
        }
        path.setAttribute("stroke", "none");
        return path;
      };

      const group = svgRoot.ownerDocument.createElementNS(SVG_NS, "g");
      group.setAttribute(
        "transform",
        `translate(${offsetX || 0} ${
          offsetY || 0
        }) rotate(${degree} ${cx} ${cy})`,
      );
      if (opacity !== 1) {
        group.setAttribute("opacity", `${opacity}`);
      }

      const shadow = createPath(
        getStickyNotePathCommands(element, { shadow: true }),
        "#000",
        STICKY_NOTE_SHADOW_OPACITY,
      );
      const commands = getStickyNotePathCommands(element);
      const rect = createPath(
        commands,
        applyDarkModeFilter(
          element.backgroundColor,
          renderConfig.theme === THEME.DARK,
        ),
      );
      const clipPath = ownerDocument.createElementNS(SVG_NS, "clipPath");
      const stickyClipId = `sticky-note-clipPath-${element.id}`;
      clipPath.setAttribute("id", stickyClipId);
      session.knownIds.add(stickyClipId);
      clipPath.setAttribute("clipPathUnits", "userSpaceOnUse");
      clipPath.appendChild(createPath(commands, "#000"));
      addToRoot(clipPath, element);

      const edgeShadow = createPath(commands, "none");
      edgeShadow.setAttribute("stroke", "#000");
      edgeShadow.setAttribute(
        "stroke-opacity",
        `${STICKY_NOTE_EDGE_SHADOW_OPACITY}`,
      );
      edgeShadow.setAttribute(
        "stroke-width",
        `${STICKY_NOTE_EDGE_SHADOW_WIDTH * 2}`,
      );
      edgeShadow.setAttribute("clip-path", `url(#${clipPath.id})`);

      group.appendChild(shadow);
      group.appendChild(rect);
      group.appendChild(edgeShadow);

      const footer = getStickyNoteFooter(element);
      if (footer) {
        const dateText = svgRoot.ownerDocument.createElementNS(SVG_NS, "text");
        dateText.setAttribute("x", `${footer.x}`);
        dateText.setAttribute("y", `${footer.y}`);
        dateText.setAttribute("font-family", STICKY_NOTE_FOOTER.fontFamily);
        dateText.setAttribute("font-size", `${STICKY_NOTE_FOOTER.fontSize}px`);
        // `text-anchor` is logical in SVG: pin the direction so an RTL host
        // page can't flip the label to the left edge
        dateText.setAttribute("text-anchor", "end");
        dateText.setAttribute("direction", "ltr");
        dateText.setAttribute(
          "fill",
          applyDarkModeFilter(
            element.strokeColor,
            renderConfig.theme === THEME.DARK,
          ),
        );
        dateText.setAttribute("fill-opacity", `${STICKY_NOTE_FOOTER.opacity}`);
        dateText.textContent = footer.text;
        group.appendChild(dateText);
      }

      const g = maybeWrapNodesInFrameClipPath(
        element,
        [group],
        renderConfig.frameRendering,
        elementsMap,
        containingFrame,
        ownerDocument,
      );

      addToRoot(g || group, element);
      break;
    }
    case "rectangle":
    case "diamond":
    case "ellipse": {
      const shape = ShapeCache.generateElementShape(element, renderConfig);
      const node = roughSVGDrawWithPrecision(
        rsvg,
        shape,
        MAX_DECIMALS_FOR_SVG_EXPORT,
        ownerDocument,
      );
      if (opacity !== 1) {
        node.setAttribute("stroke-opacity", `${opacity}`);
        node.setAttribute("fill-opacity", `${opacity}`);
      }
      node.setAttribute("stroke-linecap", "round");
      node.setAttribute(
        "transform",
        `translate(${offsetX || 0} ${
          offsetY || 0
        }) rotate(${degree} ${cx} ${cy})`,
      );

      const g = maybeWrapNodesInFrameClipPath(
        element,
        [node],
        renderConfig.frameRendering,
        elementsMap,
        containingFrame,
        ownerDocument,
      );

      addToRoot(g || node, element);
      break;
    }
    case "iframe":
    case "embeddable": {
      // render placeholder rectangle
      const shape = ShapeCache.generateElementShape(element, renderConfig);
      const node = roughSVGDrawWithPrecision(
        rsvg,
        shape,
        MAX_DECIMALS_FOR_SVG_EXPORT,
        ownerDocument,
      );
      if (opacity !== 1) {
        node.setAttribute("stroke-opacity", `${opacity}`);
        node.setAttribute("fill-opacity", `${opacity}`);
      }
      node.setAttribute("stroke-linecap", "round");
      node.setAttribute(
        "transform",
        `translate(${offsetX || 0} ${
          offsetY || 0
        }) rotate(${degree} ${cx} ${cy})`,
      );
      const placeholderG = maybeWrapNodesInFrameClipPath(
        element,
        [node],
        renderConfig.frameRendering,
        elementsMap,
        containingFrame,
        ownerDocument,
      );
      addToRoot(placeholderG || node, element);

      const label = createPlaceholderEmbeddableLabel(
        element,
        renderConfig.renderEnvironment,
      );
      renderElementToSvg(
        label,
        elementsMap,
        rsvg,
        root,
        files,
        label.x + offsetX - element.x,
        label.y + offsetY - element.y,
        renderConfig,
        session,
      );

      // render embeddable element + iframe
      const embeddableNode = roughSVGDrawWithPrecision(
        rsvg,
        shape,
        MAX_DECIMALS_FOR_SVG_EXPORT,
        ownerDocument,
      );
      if (opacity !== 1) {
        embeddableNode.setAttribute("opacity", `${opacity}`);
      }
      embeddableNode.setAttribute("stroke-linecap", "round");
      embeddableNode.setAttribute(
        "transform",
        `translate(${offsetX || 0} ${
          offsetY || 0
        }) rotate(${degree} ${cx} ${cy})`,
      );
      while (embeddableNode.firstChild) {
        embeddableNode.removeChild(embeddableNode.firstChild);
      }
      const radius = getCornerRadius(
        Math.min(element.width, element.height),
        element,
      );

      const embedLink = getEmbedLink(toValidURL(element.link || ""));

      // if rendering embeddables explicitly disabled or
      // embedding documents via srcdoc (which doesn't seem to work for SVGs)
      // replace with a link instead
      if (
        renderConfig.renderEmbeddables === false ||
        embedLink?.type === "document"
      ) {
        if (rootAnchorTag) {
          // Promote link attributes onto the existing outer <a> instead of
          // nesting an invalid empty <a> inside it.
          rootAnchorTag.setAttribute("target", "_blank");
          rootAnchorTag.setAttribute("rel", "noopener noreferrer");
        } else {
          const anchorTag = ownerDocument.createElementNS(SVG_NS, "a");
          anchorTag.setAttribute("href", normalizeLink(element.link || ""));
          anchorTag.setAttribute("target", "_blank");
          anchorTag.setAttribute("rel", "noopener noreferrer");
          anchorTag.style.borderRadius = `${radius}px`;

          embeddableNode.appendChild(anchorTag);
        }
      } else {
        const foreignObject = ownerDocument.createElementNS(
          SVG_NS,
          "foreignObject",
        );
        foreignObject.style.width = `${element.width}px`;
        foreignObject.style.height = `${element.height}px`;
        foreignObject.style.border = "none";
        const div = foreignObject.ownerDocument.createElementNS(
          XHTML_NS,
          "div",
        );
        div.setAttributeNS(XMLNS_NS, "xmlns", XHTML_NS);
        div.style.width = "100%";
        div.style.height = "100%";
        const iframe = div.ownerDocument.createElementNS(
          XHTML_NS,
          "iframe",
        ) as HTMLIFrameElement;
        iframe.src = embedLink?.link ?? "";
        iframe.style.width = "100%";
        iframe.style.height = "100%";
        iframe.style.border = "none";
        iframe.style.borderRadius = `${radius}px`;
        iframe.style.top = "0";
        iframe.style.left = "0";
        iframe.allowFullscreen = true;
        div.appendChild(iframe);
        foreignObject.appendChild(div);

        embeddableNode.appendChild(foreignObject);
      }
      const embeddableG = maybeWrapNodesInFrameClipPath(
        element,
        [embeddableNode],
        renderConfig.frameRendering,
        elementsMap,
        containingFrame,
        ownerDocument,
      );
      addToRoot(embeddableG || embeddableNode, element);
      break;
    }
    case "line":
    case "arrow": {
      const boundText =
        element.boundElements && element.boundElements.length > 0
          ? getBoundTextElement(element, elementsMap)
          : null;
      let maskPath: SVGElement | null = null;
      if (boundText) {
        maskPath = ownerDocument.createElementNS(SVG_NS, "mask");
        const maskId = `mask-${element.id}`;
        maskPath.setAttribute("id", maskId);
        session.knownIds.add(maskId);
        const maskRectVisible = ownerDocument.createElementNS(SVG_NS, "rect");
        offsetX = offsetX || 0;
        offsetY = offsetY || 0;
        // Pin the mask to user space; the default maskUnits="objectBoundingBox"
        // collapses to zero area for axis-aligned arrows (zero-size bbox),
        // hiding the whole line from SVG exports (#11439).
        maskPath.setAttribute("maskUnits", "userSpaceOnUse");

        const MASK_BLEED = 100;
        const [minX, minY, maxX, maxY] = getElementBounds(element, elementsMap);
        const svgMinX = minX + renderConfig.offsetX;
        const svgMinY = minY + renderConfig.offsetY;
        const svgMaxX = maxX + renderConfig.offsetX;
        const svgMaxY = maxY + renderConfig.offsetY;

        let maskAreaX = 0;
        let maskAreaY = 0;
        let maskAreaWidth = element.width + MASK_BLEED + offsetX;
        let maskAreaHeight = element.height + MASK_BLEED + offsetY;

        let hasNegativeLocalPoint = false;
        for (let p = 0; p < element.points.length; p++) {
          const pt = element.points[p];
          if (pt[0] < 0 || pt[1] < 0) {
            hasNegativeLocalPoint = true;
            break;
          }
        }
        const fitsLegacyBounds =
          element.angle === 0 &&
          offsetX >= 0 &&
          offsetY >= 0 &&
          !hasNegativeLocalPoint &&
          Number.isFinite(svgMinX) &&
          Number.isFinite(svgMinY) &&
          Number.isFinite(svgMaxX) &&
          Number.isFinite(svgMaxY) &&
          Number.isFinite(maskAreaWidth) &&
          Number.isFinite(maskAreaHeight) &&
          svgMinX >= 0 &&
          svgMinY >= 0 &&
          svgMaxX <= maskAreaWidth &&
          svgMaxY <= maskAreaHeight;

        if (!fitsLegacyBounds) {
          const safeMinX = Number.isFinite(svgMinX) ? svgMinX : offsetX;
          const safeMinY = Number.isFinite(svgMinY) ? svgMinY : offsetY;
          const safeMaxX = Number.isFinite(svgMaxX)
            ? svgMaxX
            : offsetX +
              (Number.isFinite(element.width) ? Math.max(0, element.width) : 0);
          const safeMaxY = Number.isFinite(svgMaxY)
            ? svgMaxY
            : offsetY +
              (Number.isFinite(element.height)
                ? Math.max(0, element.height)
                : 0);

          maskAreaX = safeMinX - MASK_BLEED;
          maskAreaY = safeMinY - MASK_BLEED;
          maskAreaWidth = Math.max(0, safeMaxX - safeMinX) + MASK_BLEED * 2;
          maskAreaHeight = Math.max(0, safeMaxY - safeMinY) + MASK_BLEED * 2;
        }

        maskPath.setAttribute("x", `${maskAreaX}`);
        maskPath.setAttribute("y", `${maskAreaY}`);
        maskPath.setAttribute("width", `${maskAreaWidth}`);
        maskPath.setAttribute("height", `${maskAreaHeight}`);
        maskRectVisible.setAttribute("x", `${maskAreaX}`);
        maskRectVisible.setAttribute("y", `${maskAreaY}`);
        maskRectVisible.setAttribute("fill", "#fff");
        maskRectVisible.setAttribute("width", `${maskAreaWidth}`);
        maskRectVisible.setAttribute("height", `${maskAreaHeight}`);

        maskPath.appendChild(maskRectVisible);
        const maskRectInvisible = svgRoot.ownerDocument.createElementNS(
          SVG_NS,
          "rect",
        );
        const boundTextCoords = LinearElementEditor.getBoundTextElementPosition(
          element,
          boundText,
          elementsMap,
        );

        // the same padded hole the canvas renderers cut around the label
        const maskX =
          offsetX + boundTextCoords.x - element.x - BOUND_TEXT_PADDING;
        const maskY =
          offsetY + boundTextCoords.y - element.y - BOUND_TEXT_PADDING;

        maskRectInvisible.setAttribute("x", maskX.toString());
        maskRectInvisible.setAttribute("y", maskY.toString());
        maskRectInvisible.setAttribute("fill", "#000");
        maskRectInvisible.setAttribute(
          "width",
          `${boundText.width + BOUND_TEXT_PADDING * 2}`,
        );
        maskRectInvisible.setAttribute(
          "height",
          `${boundText.height + BOUND_TEXT_PADDING * 2}`,
        );
        maskRectInvisible.setAttribute("opacity", "1");
        maskPath.appendChild(maskRectInvisible);
      }
      const group = svgRoot.ownerDocument.createElementNS(SVG_NS, "g");
      if (boundText) {
        group.setAttribute("mask", `url(#mask-${element.id})`);
      }
      group.setAttribute("stroke-linecap", "round");

      const shapes = ShapeCache.generateElementShape(element, renderConfig);
      shapes.forEach((shape) => {
        const node = roughSVGDrawWithPrecision(
          rsvg,
          shape,
          MAX_DECIMALS_FOR_SVG_EXPORT,
          ownerDocument,
        );
        if (opacity !== 1) {
          node.setAttribute("stroke-opacity", `${opacity}`);
          node.setAttribute("fill-opacity", `${opacity}`);
        }
        node.setAttribute(
          "transform",
          `translate(${offsetX || 0} ${
            offsetY || 0
          }) rotate(${degree} ${cx} ${cy})`,
        );
        if (
          element.type === "line" &&
          isPathALoop(element.points) &&
          element.backgroundColor !== "transparent"
        ) {
          node.setAttribute("fill-rule", "evenodd");
        }
        group.appendChild(node);
      });

      const nodesToWrap = maskPath ? [group, maskPath] : [group];
      const g = maybeWrapNodesInFrameClipPath(
        element,
        nodesToWrap,
        renderConfig.frameRendering,
        elementsMap,
        containingFrame,
        ownerDocument,
      );
      if (g) {
        addToRoot(g, element);
      } else {
        addToRoot(group, element);
        if (maskPath) {
          root.append(maskPath);
        }
      }
      break;
    }
    case "freedraw": {
      const wrapper = svgRoot.ownerDocument.createElementNS(SVG_NS, "g");

      const shapes = ShapeCache.generateElementShape(element, renderConfig);
      // always ordered as [background, stroke]
      for (const shape of shapes) {
        if (typeof shape === "string") {
          // stroke (SVGPathString)

          const path = svgRoot.ownerDocument.createElementNS(SVG_NS, "path");
          path.setAttribute(
            "fill",
            applyDarkModeFilter(
              element.strokeColor,
              renderConfig.theme === THEME.DARK,
            ),
          );
          path.setAttribute("d", shape);
          wrapper.appendChild(path);
        } else {
          // background (Drawable)

          const bgNode = roughSVGDrawWithPrecision(
            rsvg,
            shape,
            MAX_DECIMALS_FOR_SVG_EXPORT,
            ownerDocument,
          );

          // if children wrapped in <g>, unwrap it
          if (bgNode.nodeName === "g") {
            while (bgNode.firstChild) {
              wrapper.appendChild(bgNode.firstChild);
            }
          } else {
            wrapper.appendChild(bgNode);
          }
        }
      }
      if (opacity !== 1) {
        wrapper.setAttribute("stroke-opacity", `${opacity}`);
        wrapper.setAttribute("fill-opacity", `${opacity}`);
      }
      wrapper.setAttribute(
        "transform",
        `translate(${offsetX || 0} ${
          offsetY || 0
        }) rotate(${degree} ${cx} ${cy})`,
      );
      wrapper.setAttribute("stroke", "none");

      const g = maybeWrapNodesInFrameClipPath(
        element,
        [wrapper],
        renderConfig.frameRendering,
        elementsMap,
        containingFrame,
        ownerDocument,
      );

      addToRoot(g || wrapper, element);
      break;
    }
    case "image": {
      const width = Math.round(element.width);
      const height = Math.round(element.height);
      const fileData =
        isInitializedImageElement(element) && files[element.fileId];
      if (fileData) {
        const { reuseImages = true } = renderConfig;

        let symbolId = `image-${fileData.id}`;

        let uncroppedWidth = element.width;
        let uncroppedHeight = element.height;
        if (element.crop) {
          ({ width: uncroppedWidth, height: uncroppedHeight } =
            getUncroppedWidthAndHeight(element));

          symbolId = `image-crop-${fileData.id}-${hashString(
            `${uncroppedWidth}x${uncroppedHeight}`,
          )}`;
        }

        if (!reuseImages) {
          symbolId = `image-${element.id}`;
        }

        if (!session.knownIds.has(symbolId)) {
          const symbol = ownerDocument.createElementNS(SVG_NS, "symbol");
          symbol.id = symbolId;
          session.knownIds.add(symbolId);

          const image = ownerDocument.createElementNS(SVG_NS, "image");
          image.setAttribute("href", fileData.dataURL);
          image.setAttribute("preserveAspectRatio", "none");

          if (element.crop || !reuseImages) {
            image.setAttribute("width", `${uncroppedWidth}`);
            image.setAttribute("height", `${uncroppedHeight}`);
          } else {
            image.setAttribute("width", "100%");
            image.setAttribute("height", "100%");
          }

          symbol.appendChild(image);

          const defsTarget = session.cachedDefs || session.defsHost;
          defsTarget.prepend(symbol);
        }

        const use = ownerDocument.createElementNS(SVG_NS, "use");
        use.setAttribute("href", `#${symbolId}`);

        let normalizedCropX = 0;
        let normalizedCropY = 0;

        if (element.crop) {
          const nextCropX =
            Number.isFinite(element.crop.naturalWidth) &&
            element.crop.naturalWidth > 0 &&
            Number.isFinite(uncroppedWidth) &&
            uncroppedWidth > 0
              ? element.crop.x / (element.crop.naturalWidth / uncroppedWidth)
              : 0;
          const nextCropY =
            Number.isFinite(element.crop.naturalHeight) &&
            element.crop.naturalHeight > 0 &&
            Number.isFinite(uncroppedHeight) &&
            uncroppedHeight > 0
              ? element.crop.y / (element.crop.naturalHeight / uncroppedHeight)
              : 0;
          normalizedCropX = Number.isFinite(nextCropX) ? nextCropX : 0;
          normalizedCropY = Number.isFinite(nextCropY) ? nextCropY : 0;
        }

        const adjustedCenterX = cx + normalizedCropX;
        const adjustedCenterY = cy + normalizedCropY;

        use.setAttribute("width", `${width + normalizedCropX}`);
        use.setAttribute("height", `${height + normalizedCropY}`);
        use.setAttribute("opacity", `${opacity}`);

        // We first apply `scale` transforms (horizontal/vertical mirroring)
        // on the <use> element, then apply translation and rotation
        // on the <g> element which wraps the <use>.
        // Doing this separately is a quick hack to to work around compositing
        // the transformations correctly (the transform-origin was not being
        // applied correctly).
        if (element.scale[0] !== 1 || element.scale[1] !== 1) {
          use.setAttribute(
            "transform",
            `translate(${adjustedCenterX} ${adjustedCenterY}) scale(${
              element.scale[0]
            } ${
              element.scale[1]
            }) translate(${-adjustedCenterX} ${-adjustedCenterY})`,
          );
        }

        const g = svgRoot.ownerDocument.createElementNS(SVG_NS, "g");

        if (
          renderConfig.theme === THEME.DARK &&
          fileData.mimeType === MIME_TYPES.svg
        ) {
          g.setAttribute("filter", DARK_THEME_FILTER);
        }

        if (element.crop) {
          const mask = ownerDocument.createElementNS(SVG_NS, "mask");
          const cropMaskId = `mask-image-crop-${element.id}`;
          mask.setAttribute("id", cropMaskId);
          session.knownIds.add(cropMaskId);
          mask.setAttribute("maskUnits", "userSpaceOnUse");
          mask.setAttribute("x", `${normalizedCropX}`);
          mask.setAttribute("y", `${normalizedCropY}`);
          mask.setAttribute("width", `${width}`);
          mask.setAttribute("height", `${height}`);
          mask.setAttribute("fill", "#fff");
          const maskRect = svgRoot.ownerDocument.createElementNS(
            SVG_NS,
            "rect",
          );

          maskRect.setAttribute("x", `${normalizedCropX}`);
          maskRect.setAttribute("y", `${normalizedCropY}`);
          maskRect.setAttribute("width", `${width}`);
          maskRect.setAttribute("height", `${height}`);

          mask.appendChild(maskRect);
          root.appendChild(mask);
          g.setAttribute("mask", `url(#${mask.id})`);
        }

        g.appendChild(use);
        g.setAttribute(
          "transform",
          `translate(${offsetX - normalizedCropX} ${
            offsetY - normalizedCropY
          }) rotate(${degree} ${adjustedCenterX} ${adjustedCenterY})`,
        );

        if (element.roundness) {
          const clipPath = ownerDocument.createElementNS(SVG_NS, "clipPath");
          const imageClipId = `image-clipPath-${element.id}`;
          clipPath.id = imageClipId;
          session.knownIds.add(imageClipId);
          clipPath.setAttribute("clipPathUnits", "userSpaceOnUse");
          const clipRect = svgRoot.ownerDocument.createElementNS(
            SVG_NS,
            "rect",
          );
          const radius = getCornerRadius(
            Math.min(element.width, element.height),
            element,
          );
          const clipOffsetX = element.crop ? normalizedCropX : 0;
          const clipOffsetY = element.crop ? normalizedCropY : 0;
          clipRect.setAttribute("x", `${clipOffsetX}`);
          clipRect.setAttribute("y", `${clipOffsetY}`);
          clipRect.setAttribute("width", `${element.width}`);
          clipRect.setAttribute("height", `${element.height}`);
          clipRect.setAttribute("rx", `${radius}`);
          clipRect.setAttribute("ry", `${radius}`);
          clipPath.appendChild(clipRect);
          addToRoot(clipPath, element);

          g.setAttribute("clip-path", `url(#${clipPath.id})`);
        }

        const clipG = maybeWrapNodesInFrameClipPath(
          element,
          [g],
          renderConfig.frameRendering,
          elementsMap,
          containingFrame,
          ownerDocument,
        );
        addToRoot(clipG || g, element);
      }
      break;
    }
    // frames are not rendered and only acts as a container
    case "frame":
    case "magicframe": {
      if (
        renderConfig.frameRendering.enabled &&
        renderConfig.frameRendering.outline
      ) {
        const rect = svgRoot.ownerDocument.createElementNS(SVG_NS, "rect");

        rect.setAttribute(
          "transform",
          `translate(${offsetX || 0} ${
            offsetY || 0
          }) rotate(${degree} ${cx} ${cy})`,
        );

        rect.setAttribute("width", `${element.width}px`);
        rect.setAttribute("height", `${element.height}px`);
        // Rounded corners
        rect.setAttribute("rx", FRAME_STYLE.radius.toString());
        rect.setAttribute("ry", FRAME_STYLE.radius.toString());

        rect.setAttribute("fill", "none");
        rect.setAttribute(
          "stroke",
          applyDarkModeFilter(
            FRAME_STYLE.strokeColor,
            renderConfig.theme === THEME.DARK,
          ),
        );
        rect.setAttribute("stroke-width", FRAME_STYLE.strokeWidth.toString());
        if (opacity !== 1) {
          rect.setAttribute("stroke-opacity", `${opacity}`);
        }

        addToRoot(rect, element);
      }
      break;
    }
    default: {
      if (isTextElement(element)) {
        const node = svgRoot.ownerDocument.createElementNS(SVG_NS, "g");
        if (opacity !== 1) {
          node.setAttribute("stroke-opacity", `${opacity}`);
          node.setAttribute("fill-opacity", `${opacity}`);
        }

        node.setAttribute(
          "transform",
          `translate(${offsetX || 0} ${
            offsetY || 0
          }) rotate(${degree} ${cx} ${cy})`,
        );
        const lines = element.text.replace(/\r\n?/g, "\n").split("\n");
        const lineHeightPx = getLineHeightInPx(
          element.fontSize,
          element.lineHeight,
        );
        const horizontalOffset =
          element.textAlign === "center"
            ? element.width / 2
            : element.textAlign === "right"
            ? element.width
            : 0;
        const verticalOffset = getVerticalOffset(
          element.fontFamily,
          element.fontSize,
          lineHeightPx,
        );
        const direction = isRTL(element.text) ? "rtl" : "ltr";
        const textAnchor =
          element.textAlign === "center"
            ? "middle"
            : (element.textAlign === "right") !== (direction === "rtl")
            ? "end"
            : "start";
        const fontFamily = getFontFamilyString(element);
        const fontSizeStr = `${element.fontSize}px`;
        const fillColor = applyDarkModeFilter(element.strokeColor, isDarkTheme);
        const xStr = `${horizontalOffset}`;
        for (let i = 0; i < lines.length; i++) {
          const text = ownerDocument.createElementNS(SVG_NS, "text");
          text.textContent = lines[i];
          text.setAttribute("x", xStr);
          text.setAttribute("y", `${i * lineHeightPx + verticalOffset}`);
          text.setAttribute("font-family", fontFamily);
          text.setAttribute("font-size", fontSizeStr);
          text.setAttribute("fill", fillColor);
          text.setAttribute("text-anchor", textAnchor);
          text.setAttribute("style", "white-space: pre;");
          text.setAttribute("direction", direction);
          text.setAttribute("dominant-baseline", "alphabetic");
          node.appendChild(text);
        }

        const g = maybeWrapNodesInFrameClipPath(
          element,
          [node],
          renderConfig.frameRendering,
          elementsMap,
          containingFrame,
          ownerDocument,
        );

        addToRoot(g || node, element);
      } else {
        // @ts-ignore
        throw new Error(`Unimplemented type ${element.type}`);
      }
    }
  }
};

export const renderSceneToSvg = (
  elements: readonly NonDeletedExcalidrawElement[],
  elementsMap: RenderableElementsMap,
  rsvg: RoughSVG,
  svgRoot: SVGElement,
  files: BinaryFiles,
  renderConfig: SVGRenderConfig,
) => {
  if (!svgRoot) {
    return;
  }

  const defsHost = getSvgDefsHost(svgRoot);
  const knownIds = new Set<string>();
  const existingWithIds = defsHost.querySelectorAll("[id]");
  for (let i = 0; i < existingWithIds.length; i++) {
    const id = existingWithIds[i].id;
    if (id) {
      knownIds.add(id);
    }
  }

  const session: SvgRenderSession = {
    ownerDocument: svgRoot.ownerDocument,
    isTest: isTestEnv(),
    isDarkTheme: renderConfig.theme === THEME.DARK,
    defsHost,
    cachedDefs: defsHost.querySelector("defs"),
    knownIds,
  };

  const iframeElements: NonDeletedExcalidrawElement[] = [];
  const offsetX = renderConfig.offsetX;
  const offsetY = renderConfig.offsetY;

  // render non-iframe elements in a single pass, collecting rare iframes for
  // the top-layer pass below
  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    if (element.isDeleted) {
      continue;
    }
    if (isIframeLikeElement(element)) {
      iframeElements.push(element);
      continue;
    }
    if (
      isTextElement(element) &&
      element.containerId &&
      elementsMap.has(element.containerId)
    ) {
      // will be rendered with the container
      continue;
    }

    try {
      renderElementToSvg(
        element,
        elementsMap,
        rsvg,
        svgRoot,
        files,
        element.x + offsetX,
        element.y + offsetY,
        renderConfig,
        session,
      );

      const boundTextElement =
        element.boundElements && element.boundElements.length > 0
          ? getBoundTextElement(element, elementsMap)
          : null;
      if (boundTextElement?.isDeleted === false) {
        renderElementToSvg(
          boundTextElement as Readonly<NonDeletedExcalidrawElement>,
          elementsMap,
          rsvg,
          svgRoot,
          files,
          boundTextElement.x + offsetX,
          boundTextElement.y + offsetY,
          renderConfig,
          session,
        );
      } else if (boundTextElement) {
        // SAFETY: This should never happen, but log it just in case
        console.error(
          "[NONDELETED][INVARIANT] Skipped rendering deleted bound text element",
        );
      }
    } catch (error: any) {
      console.error(error);
    }
  }

  // render embeddables on top
  for (let i = 0; i < iframeElements.length; i++) {
    const element = iframeElements[i];
    try {
      renderElementToSvg(
        element,
        elementsMap,
        rsvg,
        svgRoot,
        files,
        element.x + offsetX,
        element.y + offsetY,
        renderConfig,
        session,
      );
    } catch (error: any) {
      console.error(error);
    }
  }
};
