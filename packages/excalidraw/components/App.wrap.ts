import {
  CaptureUpdateAction,
  fixBindingsAfterDeletion,
  getBoundTextElement,
  getNonDeletedElements,
  hasBoundTextElement,
  isArrowElement,
  isBindableElement,
  isBoundToContainer,
  isTextBindableContainer,
  isTextElement,
  normalizeStickyNoteFontSize,
  reanchorTransferredBinding,
  redrawTextBoundingBox,
  updateBoundElements,
  updateOriginalContainerCache,
} from "@excalidraw/element";

import type {
  ExcalidrawArrowElement,
  ExcalidrawElement,
  ExcalidrawTextContainer,
  ExcalidrawTextElement,
  FixedPointBinding,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type { Radians } from "@excalidraw/math";

import {
  bindTextToContainer,
  getStickyNoteInk,
  pushContainerBelowText,
  pushTextAboveContainer,
  unbindTextFromContainer,
  wrapTextsInContainers,
} from "../actions/actionBoundText";
import {
  isElementEffectivelyLocked,
  isElementOrBoundTextLocked,
} from "../actions/actionDeleteSelected";
import {
  canWrapElementsInFrame,
  getFrameToUnwrap,
  hasLockedFrameChild,
  unwrapFrame,
  wrapInFrame,
} from "../actions/actionFrame";

import { getSelectionStateForElements } from "./App.selection";

import type { ActionResult } from "../actions/types";
import type { AppState, UIAppState } from "../types";
import type App from "./App";

/** a container unwrapping freed the text of, and how the text sat in it */
type UnwrappedContainer = {
  containerId: ExcalidrawTextContainer["id"];
  textId: ExcalidrawTextElement["id"];
  /** whether the container was removed (one that wrapping made) */
  isRemoved: boolean;
  baseFontSize: ExcalidrawTextElement["baseFontSize"];
  labelPosition: ExcalidrawTextElement["labelPosition"];
  autoResize: ExcalidrawTextElement["autoResize"];
  /**
   * the freed text as it landed, to tell how far it moved since (it doesn't
   * auto-resize, so a font size change doesn't move it) and whether it was
   * resized or rotated
   */
  text: Pick<
    ExcalidrawTextElement,
    "x" | "y" | "width" | "height" | "fontSize" | "angle"
  >;
  /** the arrows bound to a removed container, before and after transfer onto text */
  arrows: (Pick<
    ExcalidrawArrowElement,
    "id" | "startBinding" | "endBinding"
  > & {
    transferredStartBinding: FixedPointBinding | null;
    transferredEndBinding: FixedPointBinding | null;
  })[];
};

const bindingsEqual = (
  a: FixedPointBinding | null,
  b: FixedPointBinding | null,
): boolean => {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return (
    a.elementId === b.elementId &&
    a.mode === b.mode &&
    a.fixedPoint[0] === b.fixedPoint[0] &&
    a.fixedPoint[1] === b.fixedPoint[1]
  );
};

/**
 * Wraps the selection in what fits it, or unwraps it, preferring containers
 * over frames:
 *
 * 1. a text and a container without one: binds the text to the container
 * 2. texts, with any labeled containers: wraps each text in a new container
 * 3. labeled containers: unbinds their texts, keeping both selected
 * 4. a frame with any of its children, or all of a frame's children: removes
 *    the frame
 * 5. anything else without a frame: wraps it in a frame
 *
 * While the selection it left stands, the next toggle takes (2) and (3) back:
 * the new containers (2) are removed rather than kept, and the unwrapped texts
 * (3) go back into their containers as they sat in them, bringing the removed
 * containers back.
 */
export class AppWrap {
  /** what the last toggle did, to take back while its selection stands */
  private last: {
    selectedElementIds: AppState["selectedElementIds"];
    /** the containers it wrapped texts in (or brought back) */
    created?: ReadonlySet<ExcalidrawElement["id"]>;
    /** the containers it unwrapped */
    unwrapped?: readonly UnwrappedContainer[];
  } | null = null;

  constructor(private app: App) {}

  private canRewrap(unwrapped: readonly UnwrappedContainer[]): boolean {
    const allElementsMap = this.app.scene.getElementsMapIncludingDeleted();
    for (const entry of unwrapped) {
      const container = allElementsMap.get(entry.containerId);
      const text = allElementsMap.get(entry.textId);
      if (
        !container ||
        container.isDeleted !== entry.isRemoved ||
        !isTextBindableContainer(container) ||
        hasBoundTextElement(container) ||
        isElementEffectivelyLocked(container, allElementsMap) ||
        !text ||
        text.isDeleted ||
        !isTextElement(text) ||
        text.containerId ||
        isElementEffectivelyLocked(text, allElementsMap)
      ) {
        return false;
      }
    }
    return unwrapped.length > 0;
  }

  canToggle = (appState: Readonly<UIAppState>): boolean => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const last =
      this.last?.selectedElementIds === appState.selectedElementIds
        ? this.last
        : null;
    if (last?.unwrapped && this.canRewrap(last.unwrapped)) {
      return true;
    }

    const elementsMap = this.app.scene.getNonDeletedElementsMap();
    const selectedElements = this.app.scene
      .getSelectedElements(appState)
      .filter((element) => !isBoundToContainer(element));

    if (selectedElements.length === 0) {
      return false;
    }

    const texts = selectedElements.filter(
      (
        element,
      ): element is NonDeletedExcalidrawElement & ExcalidrawTextElement =>
        isTextElement(element),
    );
    const labeledContainers = selectedElements.filter((element) =>
      hasBoundTextElement(element),
    );

    if (selectedElements.length === 2 && texts.length === 1) {
      const container = selectedElements.find(
        (element) => element !== texts[0],
      )!;
      if (
        isTextBindableContainer(container) &&
        !hasBoundTextElement(container)
      ) {
        return (
          !isElementEffectivelyLocked(texts[0], elementsMap) &&
          !isElementEffectivelyLocked(container, elementsMap)
        );
      }
    }

    if (
      texts.length &&
      texts.length + labeledContainers.length === selectedElements.length
    ) {
      return texts.some(
        (element) => !isElementEffectivelyLocked(element, elementsMap),
      );
    }

    if (labeledContainers.length === selectedElements.length) {
      return labeledContainers.some(
        (element) =>
          !isElementOrBoundTextLocked(element, elementsMap) &&
          getBoundTextElement(element, elementsMap) !== null,
      );
    }

    let cachedChildrenByFrameId:
      | ReturnType<App["scene"]["getNonDeletedChildrenByFrameId"]>
      | undefined;
    const getChildrenByFrameId = () => {
      if (cachedChildrenByFrameId === undefined) {
        cachedChildrenByFrameId =
          this.app.scene.getNonDeletedElements().length === elementsMap.size &&
          typeof this.app.scene.getNonDeletedChildrenByFrameId === "function"
            ? this.app.scene.getNonDeletedChildrenByFrameId()
            : null;
      }
      return cachedChildrenByFrameId;
    };
    const frameToUnwrap = getFrameToUnwrap(
      selectedElements,
      elementsMap,
      getChildrenByFrameId,
    );
    if (frameToUnwrap) {
      return !hasLockedFrameChild(
        frameToUnwrap.id,
        elementsMap,
        getChildrenByFrameId(),
      );
    }

    return (
      canWrapElementsInFrame(selectedElements, elementsMap) &&
      !selectedElements.some((element) =>
        isElementOrBoundTextLocked(element, elementsMap),
      )
    );
  };

  toggle = (
    elements: readonly ExcalidrawElement[],
    appState: Readonly<AppState>,
  ): ActionResult => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const last =
      this.last?.selectedElementIds === appState.selectedElementIds
        ? this.last
        : null;
    this.last = null;

    if (last?.unwrapped) {
      const rewrapped = this.rewrap(elements, appState, last.unwrapped);
      if (rewrapped) {
        return rewrapped;
      }
    }

    const elementsMap = this.app.scene.getNonDeletedElementsMap();
    const selectedElements = this.app.scene
      .getSelectedElements(appState)
      .filter((element) => !isBoundToContainer(element));

    if (selectedElements.length === 0) {
      return false;
    }

    const texts = selectedElements.filter(
      (
        element,
      ): element is NonDeletedExcalidrawElement & ExcalidrawTextElement =>
        isTextElement(element),
    );
    const labeledContainers = selectedElements.filter((element) =>
      hasBoundTextElement(element),
    );

    if (selectedElements.length === 2 && texts.length === 1) {
      const container = selectedElements.find(
        (element) => element !== texts[0],
      )!;
      if (
        isTextBindableContainer(container) &&
        !hasBoundTextElement(container)
      ) {
        if (
          isElementEffectivelyLocked(texts[0], elementsMap) ||
          isElementEffectivelyLocked(container, elementsMap)
        ) {
          return false;
        }
        return bindTextToContainer(
          elements,
          appState,
          texts[0],
          container,
          this.app,
        );
      }
    }

    if (
      texts.length &&
      texts.length + labeledContainers.length === selectedElements.length
    ) {
      const unlockedTexts = texts.filter(
        (element) => !isElementEffectivelyLocked(element, elementsMap),
      );
      if (unlockedTexts.length === 0) {
        return false;
      }
      const result = wrapTextsInContainers(
        elements,
        appState,
        unlockedTexts,
        this.app,
      );
      if (!result) {
        return result;
      }
      const created = Object.keys(result.appState?.selectedElementIds ?? {});
      // the labeled containers stay selected, to unwrap next along with the
      // new ones
      const selectedElementIds = Object.fromEntries(
        [...created, ...labeledContainers.map((element) => element.id)].map(
          (id) => [id, true] as const,
        ),
      );
      this.last = { selectedElementIds, created: new Set(created) };

      return {
        ...result,
        appState: { ...result.appState, selectedElementIds },
      };
    }

    if (labeledContainers.length === selectedElements.length) {
      const unlockedLabeledContainers = labeledContainers.filter(
        (element) =>
          !isElementOrBoundTextLocked(element, elementsMap) &&
          getBoundTextElement(element, elementsMap) !== null,
      );
      if (unlockedLabeledContainers.length === 0) {
        return false;
      }
      return this.unwrap(
        elements,
        appState,
        unlockedLabeledContainers,
        last?.created,
      );
    }

    let cachedChildrenByFrameId:
      | ReturnType<App["scene"]["getNonDeletedChildrenByFrameId"]>
      | undefined;
    const getChildrenByFrameId = () => {
      if (cachedChildrenByFrameId === undefined) {
        cachedChildrenByFrameId =
          this.app.scene.getNonDeletedElements().length === elementsMap.size &&
          typeof this.app.scene.getNonDeletedChildrenByFrameId === "function"
            ? this.app.scene.getNonDeletedChildrenByFrameId()
            : null;
      }
      return cachedChildrenByFrameId;
    };
    const frameToUnwrap = getFrameToUnwrap(
      selectedElements,
      elementsMap,
      getChildrenByFrameId,
    );
    if (frameToUnwrap) {
      if (
        hasLockedFrameChild(
          frameToUnwrap.id,
          elementsMap,
          getChildrenByFrameId(),
        )
      ) {
        return false;
      }
      return unwrapFrame(elements, appState, frameToUnwrap, this.app);
    }

    if (
      canWrapElementsInFrame(selectedElements, elementsMap) &&
      !selectedElements.some((element) =>
        isElementOrBoundTextLocked(element, elementsMap),
      )
    ) {
      return wrapInFrame(elements, appState, selectedElements, this.app);
    }

    return false;
  };

  /**
   * frees the containers' texts, keeping the containers selected along with
   * them — except the `created` ones, removed with their arrows moved onto the
   * texts
   */
  private unwrap(
    elements: readonly ExcalidrawElement[],
    appState: Readonly<AppState>,
    containers: readonly NonDeletedExcalidrawElement[],
    created: ReadonlySet<ExcalidrawElement["id"]> | undefined,
  ): ActionResult {
    const { scene } = this.app;
    const elementsMap = scene.getNonDeletedElementsMap();
    const freed: NonDeletedExcalidrawElement[] = [];
    const removed: ExcalidrawElement[] = [];
    const unwrapped: UnwrappedContainer[] = [];
    const textsWithTransferredArrows: NonDeletedExcalidrawElement[] = [];

    for (const container of containers) {
      if (isElementOrBoundTextLocked(container, elementsMap)) {
        continue;
      }
      const text = getBoundTextElement(container, elementsMap);
      if (!text) {
        continue;
      }
      const isRemoved = !!created?.has(container.id);
      const arrows = isRemoved
        ? (container.boundElements ?? []).flatMap(({ id }) => {
            const arrow = elementsMap.get(id);
            return arrow &&
              isArrowElement(arrow) &&
              !arrow.isDeleted &&
              (arrow.startBinding?.elementId === container.id ||
                arrow.endBinding?.elementId === container.id)
              ? [arrow]
              : [];
          })
        : [];

      const { baseFontSize, labelPosition, autoResize } = text;
      unbindTextFromContainer(container, text, this.app, {
        updateBoundArrows: !isRemoved,
        informMutation: false,
      });

      const savedArrows: UnwrappedContainer["arrows"] = [];

      if (isRemoved) {
        if (arrows.length) {
          const existingTextBoundIds = new Set(
            (text.boundElements ?? []).map((b) => b.id),
          );
          const nextTextBoundElements = [...(text.boundElements ?? [])];
          for (const arrow of arrows) {
            const prevStartBinding = arrow.startBinding;
            const prevEndBinding = arrow.endBinding;
            const nextStartBinding =
              prevStartBinding?.elementId === container.id
                ? reanchorTransferredBinding(
                    arrow,
                    text,
                    "start",
                    prevStartBinding,
                    elementsMap,
                    appState.zoom,
                  )
                : prevStartBinding;
            const nextEndBinding =
              prevEndBinding?.elementId === container.id
                ? reanchorTransferredBinding(
                    arrow,
                    text,
                    "end",
                    prevEndBinding,
                    elementsMap,
                    appState.zoom,
                  )
                : prevEndBinding;
            savedArrows.push({
              id: arrow.id,
              startBinding: prevStartBinding,
              endBinding: prevEndBinding,
              transferredStartBinding: nextStartBinding,
              transferredEndBinding: nextEndBinding,
            });
            scene.mutateElement(
              arrow,
              {
                startBinding: nextStartBinding,
                endBinding: nextEndBinding,
              },
              { informMutation: false, isDragging: false },
            );
            if (!existingTextBoundIds.has(arrow.id)) {
              nextTextBoundElements.push({
                id: arrow.id,
                type: "arrow" as const,
              });
              existingTextBoundIds.add(arrow.id);
            }
          }
          scene.mutateElement(
            text,
            { boundElements: nextTextBoundElements },
            { informMutation: false, isDragging: false },
          );
          textsWithTransferredArrows.push(text);
        }
        scene.mutateElement(
          container as ExcalidrawElement,
          {
            isDeleted: true,
            boundElements: container.boundElements?.filter(
              ({ id }) => !arrows.some((arrow) => arrow.id === id),
            ),
          },
          { informMutation: false, isDragging: false },
        );
        removed.push(container);
      } else {
        freed.push(container);
      }

      unwrapped.push({
        containerId: container.id,
        textId: text.id,
        isRemoved,
        baseFontSize,
        labelPosition,
        autoResize,
        text: {
          x: text.x,
          y: text.y,
          width: text.width,
          height: text.height,
          fontSize: text.fontSize,
          angle: text.angle,
        },
        arrows: savedArrows,
      });

      freed.push(text);
    }

    if (unwrapped.length === 0) {
      return false;
    }

    fixBindingsAfterDeletion(elements, removed);

    if (textsWithTransferredArrows.length) {
      const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
      for (const text of textsWithTransferredArrows) {
        updateBoundElements(text, scene, {
          updatedArrowIds,
          renderEnvironment: this.app.renderEnvironment,
          informMutation: false,
        });
      }
    }

    // also drops the line editor of an unwrapped arrow
    const selection = getSelectionStateForElements(
      freed,
      getNonDeletedElements(elements),
      appState,
    );
    this.last = {
      selectedElementIds: selection.selectedElementIds,
      unwrapped,
    };

    return {
      elements,
      appState: { ...appState, ...selection },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  }

  /**
   * puts the unwrapped texts back into their containers as they sat in them,
   * bringing back the removed containers along with their arrows — `null`
   * when any of them is gone
   */
  private rewrap(
    elements: readonly ExcalidrawElement[],
    appState: Readonly<AppState>,
    unwrapped: readonly UnwrappedContainer[],
  ): ActionResult | null {
    const { scene } = this.app;
    const allElementsMap = scene.getElementsMapIncludingDeleted();

    const pairs = [];
    for (const entry of unwrapped) {
      const container = allElementsMap.get(entry.containerId);
      const text = allElementsMap.get(entry.textId);
      if (
        !container ||
        container.isDeleted !== entry.isRemoved ||
        !isTextBindableContainer(container) ||
        hasBoundTextElement(container) ||
        isElementEffectivelyLocked(container, allElementsMap) ||
        !text ||
        text.isDeleted ||
        !isTextElement(text) ||
        text.containerId ||
        isElementEffectivelyLocked(text, allElementsMap)
      ) {
        return null;
      }
      pairs.push({ entry, container, text });
    }

    for (const { entry, container } of pairs) {
      if (entry.isRemoved) {
        scene.mutateElement(
          container,
          { isDeleted: false },
          { informMutation: false, isDragging: false },
        );
      }
    }
    // so that the restored containers resolve as bindings again
    scene.replaceAllElements(scene.getElementsIncludingDeleted());

    const elementsMap = scene.getNonDeletedElementsMap();
    const containers: NonDeletedExcalidrawElement[] = [];

    let nextElements: readonly ExcalidrawElement[] =
      scene.getElementsIncludingDeleted();

    for (const { entry, text } of pairs) {
      const container = elementsMap.get(entry.containerId)!;
      const liveTextArrowIds = new Set<ExcalidrawElement["id"]>();

      for (const binding of text.boundElements ?? []) {
        if (binding.type !== "arrow") {
          continue;
        }
        const arrow = elementsMap.get(binding.id);
        if (
          arrow &&
          isArrowElement(arrow) &&
          !arrow.isDeleted &&
          (arrow.startBinding?.elementId === text.id ||
            arrow.endBinding?.elementId === text.id)
        ) {
          liveTextArrowIds.add(arrow.id);
        }
      }
      for (const { id } of entry.arrows) {
        const arrow = elementsMap.get(id);
        if (
          arrow &&
          isArrowElement(arrow) &&
          !arrow.isDeleted &&
          (arrow.startBinding?.elementId === text.id ||
            arrow.endBinding?.elementId === text.id)
        ) {
          liveTextArrowIds.add(arrow.id);
        }
      }

      const textUnchanged =
        entry.isRemoved &&
        text.x === entry.text.x &&
        text.y === entry.text.y &&
        text.width === entry.text.width &&
        text.height === entry.text.height &&
        text.angle === entry.text.angle &&
        text.fontSize === entry.text.fontSize;

      if (entry.isRemoved) {
        // the container comes back wherever its text went in the meantime
        scene.mutateElement(
          container,
          {
            frameId: text.frameId,
            groupIds: text.groupIds.slice(),
            x: container.x + text.x - entry.text.x,
            y: container.y + text.y - entry.text.y,
            angle: text.angle,
          },
          { informMutation: false, isDragging: false },
        );
      }

      const canTransferArrows = isBindableElement(container);

      if (!canTransferArrows) {
        for (const arrowId of liveTextArrowIds) {
          const arrow = elementsMap.get(arrowId);
          if (!arrow || !isArrowElement(arrow) || arrow.isDeleted) {
            continue;
          }
          const nextStartBinding =
            arrow.startBinding?.elementId === text.id
              ? null
              : arrow.startBinding;
          const nextEndBinding =
            arrow.endBinding?.elementId === text.id ? null : arrow.endBinding;
          if (
            nextStartBinding !== arrow.startBinding ||
            nextEndBinding !== arrow.endBinding
          ) {
            scene.mutateElement(
              arrow,
              {
                startBinding: nextStartBinding,
                endBinding: nextEndBinding,
              },
              { informMutation: false, isDragging: false },
            );
          }
        }
      }

      const nextContainerBoundElements = [...(container.boundElements ?? [])];
      const existingBoundIds = new Set(
        nextContainerBoundElements.map((b) => b.id),
      );
      if (!existingBoundIds.has(text.id)) {
        nextContainerBoundElements.push({
          id: text.id,
          type: "text" as const,
        });
        existingBoundIds.add(text.id);
      }
      if (canTransferArrows) {
        for (const arrowId of liveTextArrowIds) {
          if (!existingBoundIds.has(arrowId)) {
            nextContainerBoundElements.push({
              id: arrowId,
              type: "arrow" as const,
            });
            existingBoundIds.add(arrowId);
          }
        }
      }

      const stickyInk = getStickyNoteInk(text, container);
      scene.mutateElement(
        container,
        {
          boundElements: nextContainerBoundElements,
          ...(stickyInk ? { strokeColor: stickyInk } : null),
        },
        { informMutation: false, isDragging: false },
      );
      scene.mutateElement(
        text,
        {
          containerId: container.id,
          ...(!entry.isRemoved
            ? {
                frameId: container.frameId,
                groupIds: container.groupIds.slice(),
              }
            : null),
          // a note's label keeps the size picked while it was unwrapped
          baseFontSize:
            entry.baseFontSize !== null && text.fontSize !== entry.text.fontSize
              ? normalizeStickyNoteFontSize(text.fontSize)
              : entry.baseFontSize,
          labelPosition: entry.labelPosition,
          autoResize: entry.autoResize,
          ...(stickyInk ? { strokeColor: stickyInk } : null),
          // a label carries no arrows of its own
          boundElements: null,
          angle: (isArrowElement(container) ? 0 : container.angle) as Radians,
        },
        { informMutation: false, isDragging: false },
      );
      // the height to go back to when unbound
      const originalContainerHeight = container.height;
      redrawTextBoundingBox(
        text,
        container,
        scene,
        this.app.renderEnvironment,
        {
          informMutation: false,
        },
      );
      if (!isArrowElement(container)) {
        updateOriginalContainerCache(container.id, originalContainerHeight);
      }

      if (canTransferArrows && liveTextArrowIds.size > 0) {
        const savedArrowsById = new Map(
          entry.arrows.map((saved) => [saved.id, saved]),
        );
        for (const arrowId of liveTextArrowIds) {
          const arrow = elementsMap.get(arrowId);
          if (!arrow || !isArrowElement(arrow) || arrow.isDeleted) {
            continue;
          }
          const saved = savedArrowsById.get(arrowId);
          const nextStartBinding =
            arrow.startBinding?.elementId === text.id
              ? textUnchanged &&
                saved?.startBinding?.elementId === container.id &&
                bindingsEqual(arrow.startBinding, saved.transferredStartBinding)
                ? saved.startBinding
                : reanchorTransferredBinding(
                    arrow,
                    container,
                    "start",
                    arrow.startBinding,
                    elementsMap,
                    appState.zoom,
                  )
              : arrow.startBinding;
          const nextEndBinding =
            arrow.endBinding?.elementId === text.id
              ? textUnchanged &&
                saved?.endBinding?.elementId === container.id &&
                bindingsEqual(arrow.endBinding, saved.transferredEndBinding)
                ? saved.endBinding
                : reanchorTransferredBinding(
                    arrow,
                    container,
                    "end",
                    arrow.endBinding,
                    elementsMap,
                    appState.zoom,
                  )
              : arrow.endBinding;
          if (
            nextStartBinding !== arrow.startBinding ||
            nextEndBinding !== arrow.endBinding
          ) {
            scene.mutateElement(
              arrow,
              {
                startBinding: nextStartBinding,
                endBinding: nextEndBinding,
              },
              { informMutation: false, isDragging: false },
            );
          }
        }
      }

      // a removed container joins its text, which may have changed layers
      nextElements = entry.isRemoved
        ? pushContainerBelowText(nextElements, container, text)
        : pushTextAboveContainer(nextElements, container, text);

      containers.push(container);
    }

    const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
    for (const container of containers) {
      if (isBindableElement(container)) {
        updateBoundElements(container, scene, {
          updatedArrowIds,
          renderEnvironment: this.app.renderEnvironment,
          informMutation: false,
        });
      }
    }

    const selection = getSelectionStateForElements(
      containers,
      getNonDeletedElements(nextElements),
      appState,
    );
    this.last = {
      selectedElementIds: selection.selectedElementIds,
      // removed again by the next toggle
      created: new Set(
        unwrapped
          .filter((entry) => entry.isRemoved)
          .map((entry) => entry.containerId),
      ),
    };

    return {
      elements: nextElements,
      // with the line editor of an arrow
      appState: { ...appState, ...selection },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  }
}
