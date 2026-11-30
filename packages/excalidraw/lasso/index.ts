import {
  type GlobalPoint,
  type LineSegment,
  pointFrom,
} from "@excalidraw/math";

import {
  getElementLineSegments,
  getSelectedElements,
  isElementInGroup,
  isEmbeddableElement,
} from "@excalidraw/element";

import {
  arrayToMap,
  easeOut,
  isShallowEqual,
  setColorAlpha,
} from "@excalidraw/common";

import type {
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import { getSelectionStateForElements } from "../components/App.selection";

import { AnimatedTrail } from "../animatedTrail";
import { getSelectionColor } from "../renderer/helpers";

import { getLassoSelectedElementIds } from "./utils";

import type App from "../components/App";

type CanvasTranslate = {
  scrollX: number;
  scrollY: number;
  zoom: number;
};

export class LassoTrail extends AnimatedTrail {
  private intersectedElements: Set<ExcalidrawElement["id"]> = new Set();
  private enclosedElements: Set<ExcalidrawElement["id"]> = new Set();
  private elementsSegments: Map<string, LineSegment<GlobalPoint>[]> | null =
    null;
  private canvasTranslate: CanvasTranslate | null = null;
  private keepPreviousSelection: boolean = false;

  constructor(app: App) {
    super(app, {
      animateTrail: true,
      streamline: 0.4,
      sizeMapping: (c) => {
        const DECAY_TIME = Infinity;
        const DECAY_LENGTH = 5000;
        const t = Math.max(
          0,
          1 - (performance.now() - c.pressure) / DECAY_TIME,
        );
        const l =
          (DECAY_LENGTH -
            Math.min(DECAY_LENGTH, c.totalLength - c.currentIndex)) /
          DECAY_LENGTH;

        return Math.min(easeOut(l), easeOut(t));
      },
      // same color as the marquee selection (theme-aware, host-overridable)
      fill: () => setColorAlpha(getSelectionColor(app.interactiveCanvas), 0.05),
      stroke: () => getSelectionColor(app.interactiveCanvas),
    });
  }

  startPath(x: number, y: number, keepPreviousSelection = false) {
    // clear any existing trails just in case
    this.endPath();

    super.startPath(x, y);
    this.intersectedElements.clear();
    this.enclosedElements.clear();

    this.keepPreviousSelection = keepPreviousSelection;

    if (!this.keepPreviousSelection) {
      this.app.setState({
        selectedElementIds: {},
        selectedGroupIds: {},
        editingGroupId: null,
        selectedLinearElement: null,
        showHyperlinkPopup: false,
      });
    }
  }

  selectElementsFromIds = (ids: string[]) => {
    this.app.setState((prevState) => {
      const nonDeletedElements = this.app.scene.getNonDeletedElements();
      const nonDeletedElementsMap = this.app.scene.getNonDeletedElementsMap();
      const baseState = this.keepPreviousSelection
        ? prevState
        : { ...prevState, selectedGroupIds: {}, editingGroupId: null };
      const editingGroupId = baseState.editingGroupId;
      const targetIds = new Set<ExcalidrawElement["id"]>();

      if (this.keepPreviousSelection) {
        for (const id of Object.keys(prevState.selectedElementIds)) {
          if (prevState.selectedElementIds[id]) {
            targetIds.add(id);
          }
        }
      }
      for (const id of ids) {
        const element = nonDeletedElementsMap.get(id);
        if (
          element &&
          (!editingGroupId || isElementInGroup(element, editingGroupId))
        ) {
          targetIds.add(id);
        }
      }

      const targetElements: NonDeletedExcalidrawElement[] = [];
      for (const id of targetIds) {
        const element = nonDeletedElementsMap.get(id);
        if (element) {
          targetElements.push(element);
        }
      }

      const nextSelection = getSelectionStateForElements(
        targetElements,
        nonDeletedElements,
        baseState,
      );
      const finalSelectedElements = getSelectedElements(
        nonDeletedElements,
        nextSelection,
      );

      return {
        ...nextSelection,
        showHyperlinkPopup:
          finalSelectedElements.length === 1 &&
          (finalSelectedElements[0].link ||
            isEmbeddableElement(finalSelectedElements[0]))
            ? "info"
            : false,
      };
    });
  };

  addPointToPath = (x: number, y: number, keepPreviousSelection = false) => {
    super.addPointToPath(x, y);

    this.keepPreviousSelection = keepPreviousSelection;

    this.updateSelection();
  };

  private updateSelection = () => {
    const lassoPath = super
      .getCurrentTrail()
      ?.originalPoints?.map((p) => pointFrom<GlobalPoint>(p[0], p[1]));

    const currentCanvasTranslate: CanvasTranslate = {
      scrollX: this.app.state.scrollX,
      scrollY: this.app.state.scrollY,
      zoom: this.app.state.zoom.value,
    };

    if (
      !this.elementsSegments ||
      !isShallowEqual(currentCanvasTranslate, this.canvasTranslate ?? {})
    ) {
      this.canvasTranslate = currentCanvasTranslate;
      this.elementsSegments = new Map();
      const visibleElementsMap = arrayToMap(this.app.visibleElements);
      for (const element of this.app.visibleElements) {
        const segments = getElementLineSegments(element, visibleElementsMap);
        this.elementsSegments.set(element.id, segments);
      }
    }

    if (lassoPath) {
      const { selectedElementIds } = getLassoSelectedElementIds({
        lassoPath,
        elements: this.app.visibleElements,
        elementsMap: this.app.scene.getNonDeletedElementsMap(),
        elementsSegments: this.elementsSegments,
        intersectedElements: this.intersectedElements,
        enclosedElements: this.enclosedElements,
        simplifyDistance: 5 / this.app.state.zoom.value,
        mode: this.app.state.boxSelectionMode,
        editingGroupId: this.keepPreviousSelection
          ? this.app.state.editingGroupId
          : null,
      });

      this.selectElementsFromIds(selectedElementIds);
    }
  };

  endPath(): void {
    super.endPath();
    super.clearTrails();
    this.intersectedElements.clear();
    this.enclosedElements.clear();
    this.elementsSegments = null;
  }
}
