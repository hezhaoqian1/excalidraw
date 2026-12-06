import {
  type GlobalPoint,
  type LineSegment,
  pointFrom,
} from "@excalidraw/math";

import { isElementInGroup, isEmbeddableElement } from "@excalidraw/element";

import { easeOut, isShallowEqual, setColorAlpha } from "@excalidraw/common";

import type {
  ExcalidrawElement,
  GroupId,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
} from "@excalidraw/element/types";

import { getSelectionStateForElements } from "../components/App.selection";

import { AnimatedTrail } from "../animatedTrail";
import { getSelectionColor } from "../renderer/helpers";

import { getLassoSelectedElementIds } from "./utils";

import type App from "../components/App";
import type { AppState } from "../types";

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
  private elementsSegmentsNonce: number | undefined = undefined;
  private groupMemberCountCache: {
    elementsMap: NonDeletedSceneElementsMap;
    sceneNonce: number | undefined;
    editingGroupId: GroupId | null;
    counts: Map<GroupId, number>;
  } | null = null;
  private lastAppliedSelection: {
    ids: string[];
    keepPreviousSelection: boolean;
    editingGroupId: GroupId | null;
    sceneNonce: number | undefined;
    elementsMap: NonDeletedSceneElementsMap;
    producedSelectedElementIds: Record<ExcalidrawElement["id"], true>;
    producedSelectedGroupIds: Record<GroupId, boolean>;
    producedEditingGroupId: GroupId | null;
    producedShowHyperlinkPopup: AppState["showHyperlinkPopup"];
  } | null = null;
  private selectionUpdateSeq = 0;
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
    this.groupMemberCountCache = null;
    this.lastAppliedSelection = null;
    this.selectionUpdateSeq++;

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
    const sceneNonce = this.app.scene.getSceneNonce();
    const currentElementsMap = this.app.scene.getNonDeletedElementsMap();
    const keepPreviousSelection = this.keepPreviousSelection;
    const last = this.lastAppliedSelection;
    if (
      last &&
      sceneNonce !== undefined &&
      last.keepPreviousSelection === keepPreviousSelection &&
      last.sceneNonce === sceneNonce &&
      last.elementsMap === currentElementsMap &&
      last.producedSelectedElementIds === this.app.state.selectedElementIds &&
      last.producedSelectedGroupIds === this.app.state.selectedGroupIds &&
      last.producedEditingGroupId === this.app.state.editingGroupId &&
      last.producedShowHyperlinkPopup === this.app.state.showHyperlinkPopup &&
      last.editingGroupId ===
        (keepPreviousSelection ? this.app.state.editingGroupId : null) &&
      last.ids.length === ids.length
    ) {
      let sameIds = true;
      for (let i = 0; i < ids.length; i++) {
        if (last.ids[i] !== ids[i]) {
          sameIds = false;
          break;
        }
      }
      if (sameIds) {
        return;
      }
    }

    // Invalidate immediately before queuing async/batched setState so a
    // subsequent pointermove before React flushes can never match a stale
    // pre-queue snapshot and drop the latest selection.
    this.lastAppliedSelection = null;
    const seq = ++this.selectionUpdateSeq;
    const idsSnapshot = ids.slice();

    this.app.setState((prevState) => {
      const nonDeletedElements = this.app.scene.getNonDeletedElements();
      const nonDeletedElementsMap = this.app.scene.getNonDeletedElementsMap();
      const baseState = keepPreviousSelection
        ? prevState
        : { ...prevState, selectedGroupIds: {}, editingGroupId: null };
      const editingGroupId = baseState.editingGroupId;
      const targetIds = new Set<ExcalidrawElement["id"]>();

      if (keepPreviousSelection) {
        for (const id of Object.keys(prevState.selectedElementIds)) {
          if (prevState.selectedElementIds[id]) {
            targetIds.add(id);
          }
        }
      }
      for (const id of idsSnapshot) {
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
        false,
        nonDeletedElementsMap,
        this.app.scene,
      );
      let soleSelectedElement: NonDeletedExcalidrawElement | null = null;
      const nextSelectedIds = nextSelection.selectedElementIds;
      for (const id in nextSelectedIds) {
        if (
          Object.prototype.hasOwnProperty.call(nextSelectedIds, id) &&
          nextSelectedIds[id]
        ) {
          const el = nonDeletedElementsMap.get(id);
          if (el) {
            if (soleSelectedElement !== null) {
              soleSelectedElement = null;
              break;
            }
            soleSelectedElement = el;
          }
        }
      }

      const nextShowHyperlinkPopup: AppState["showHyperlinkPopup"] =
        soleSelectedElement !== null &&
        (soleSelectedElement.link || isEmbeddableElement(soleSelectedElement))
          ? "info"
          : false;

      if (seq === this.selectionUpdateSeq) {
        const committedNonce = this.app.scene.getSceneNonce();
        if (committedNonce !== undefined) {
          this.lastAppliedSelection = {
            ids: idsSnapshot,
            keepPreviousSelection,
            editingGroupId,
            sceneNonce: committedNonce,
            elementsMap: nonDeletedElementsMap,
            producedSelectedElementIds: nextSelection.selectedElementIds,
            producedSelectedGroupIds: nextSelection.selectedGroupIds,
            producedEditingGroupId: nextSelection.editingGroupId,
            producedShowHyperlinkPopup: nextShowHyperlinkPopup,
          };
        }
      }

      return {
        ...nextSelection,
        showHyperlinkPopup: nextShowHyperlinkPopup,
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

    const sceneNonce = this.app.scene.getSceneNonce();
    if (
      !this.elementsSegments ||
      sceneNonce === undefined ||
      this.elementsSegmentsNonce !== sceneNonce ||
      !isShallowEqual(currentCanvasTranslate, this.canvasTranslate ?? {})
    ) {
      this.canvasTranslate = currentCanvasTranslate;
      this.elementsSegmentsNonce = sceneNonce;
      // Populated lazily inside getLassoSelectedElementIds only for elements
      // whose AABB actually passes the lasso bounds test.
      this.elementsSegments = new Map();
    }

    if (lassoPath) {
      const nonDeletedElementsMap = this.app.scene.getNonDeletedElementsMap();
      const editingGroupId = this.keepPreviousSelection
        ? this.app.state.editingGroupId
        : null;
      const groupMemberCounts =
        this.groupMemberCountCache &&
        sceneNonce !== undefined &&
        this.groupMemberCountCache.elementsMap === nonDeletedElementsMap &&
        this.groupMemberCountCache.sceneNonce === sceneNonce &&
        this.groupMemberCountCache.editingGroupId === editingGroupId
          ? this.groupMemberCountCache.counts
          : undefined;
      const onGroupMemberCountsBuilt =
        sceneNonce !== undefined
          ? (counts: Map<GroupId, number>) => {
              this.groupMemberCountCache = {
                elementsMap: nonDeletedElementsMap,
                sceneNonce,
                editingGroupId,
                counts,
              };
            }
          : undefined;

      const getElementsByGroupId =
        (Boolean(editingGroupId) ||
          this.app.state.boxSelectionMode === "contain") &&
        this.app.scene.getNonDeletedElements().length ===
          nonDeletedElementsMap.size &&
        typeof this.app.scene.getNonDeletedElementsByGroupId === "function"
          ? () => this.app.scene.getNonDeletedElementsByGroupId()
          : undefined;

      const { selectedElementIds } = getLassoSelectedElementIds({
        lassoPath,
        elements: this.app.visibleElements,
        elementsMap: nonDeletedElementsMap,
        elementsSegments: this.elementsSegments,
        intersectedElements: this.intersectedElements,
        enclosedElements: this.enclosedElements,
        simplifyDistance: 5 / this.app.state.zoom.value,
        mode: this.app.state.boxSelectionMode,
        editingGroupId,
        lazySegments: true,
        groupMemberCounts,
        onGroupMemberCountsBuilt,
        getElementsByGroupId,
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
    this.elementsSegmentsNonce = undefined;
    this.groupMemberCountCache = null;
    this.lastAppliedSelection = null;
    this.selectionUpdateSeq++;
  }
}
