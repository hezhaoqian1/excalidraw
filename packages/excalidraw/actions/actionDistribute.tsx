import {
  CaptureUpdateAction,
  distributeElements,
  getBoundTextElement,
  getNonDeletedElements,
  getSelectedElements,
  getSelectedGroupIds,
  isBoundToContainer,
  isFrameLikeElement,
  isSelectedViaGroup,
  updateFrameMembershipOfSelectedElements,
} from "@excalidraw/element";

import { CODES, KEYS, arrayToMap } from "@excalidraw/common";

import type {
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
} from "@excalidraw/element/types";

import type { Distribution } from "@excalidraw/element";

import { IconButton } from "../components/IconButton";
import {
  DistributeHorizontallyIcon,
  DistributeVerticallyIcon,
} from "../components/icons";

import { t } from "../i18n";

import { isSomeElementSelected } from "../scene";

import { getShortcutKey } from "../shortcut";

import { isElementEffectivelyLocked } from "./actionDeleteSelected";
import { register } from "./register";

import type { AppClassProperties, AppState, UIAppState } from "../types";

const hasSelectedElementsForDistributePanel = (
  elements: readonly ExcalidrawElement[],
  appState: UIAppState,
  app: AppClassProperties,
) =>
  elements === app.scene.getElementsIncludingDeleted()
    ? isSomeElementSelected(
        app.scene.getNonDeletedElements(),
        appState,
        app.scene.getNonDeletedElementsMap(),
      )
    : isSomeElementSelected(getNonDeletedElements(elements), appState);

const distributePredicateCache = new WeakMap<
  NonDeletedSceneElementsMap,
  {
    sceneNonce: number;
    selectedElementIds: UIAppState["selectedElementIds"];
    selectedGroupIds: UIAppState["selectedGroupIds"];
    editingGroupId: UIAppState["editingGroupId"];
    result: boolean;
  }
>();

export const distributeActionsPredicate = (
  appState: UIAppState,
  app: AppClassProperties,
) => {
  if (appState.viewModeEnabled) {
    return false;
  }
  const elementsMap = app.scene.getNonDeletedElementsMap();
  const hasNoInPlaceDeleted =
    typeof app.scene.hasInPlaceIsDeleted !== "function" ||
    !app.scene.hasInPlaceIsDeleted();
  const sceneNonce = app.scene.getSceneNonce();
  if (sceneNonce !== undefined && hasNoInPlaceDeleted) {
    const cached = distributePredicateCache.get(elementsMap);
    if (
      cached &&
      cached.sceneNonce === sceneNonce &&
      cached.selectedElementIds === appState.selectedElementIds &&
      cached.selectedGroupIds === appState.selectedGroupIds &&
      cached.editingGroupId === appState.editingGroupId
    ) {
      return cached.result;
    }
  }

  const nonDeletedElements = app.scene.getNonDeletedElements();
  let selectedElements: readonly NonDeletedExcalidrawElement[];
  if (hasNoInPlaceDeleted && nonDeletedElements.length === elementsMap.size) {
    const resolved: NonDeletedExcalidrawElement[] = [];
    const selectedIds = appState.selectedElementIds;
    for (const id in selectedIds) {
      if (
        Object.prototype.hasOwnProperty.call(selectedIds, id) &&
        selectedIds[id]
      ) {
        const el = elementsMap.get(id);
        if (el && !el.isDeleted) {
          resolved.push(el);
        }
      }
    }
    selectedElements = resolved;
  } else {
    selectedElements = getSelectedElements(elementsMap, appState);
  }

  const cacheResult = (result: boolean) => {
    if (sceneNonce !== undefined && hasNoInPlaceDeleted) {
      distributePredicateCache.set(elementsMap, {
        sceneNonce,
        selectedElementIds: appState.selectedElementIds,
        selectedGroupIds: appState.selectedGroupIds,
        editingGroupId: appState.editingGroupId,
        result,
      });
    }
    return result;
  };

  if (selectedElements.length <= 2) {
    return cacheResult(false);
  }

  const selectedGroupIds = getSelectedGroupIds(appState);
  const selectedGroupFlags = appState.selectedGroupIds;
  let isSingleSelectedGroupCase = selectedGroupIds.length === 1;
  if (isSingleSelectedGroupCase) {
    for (let i = 0; i < selectedElements.length; i++) {
      if (!isSelectedViaGroup(appState, selectedElements[i])) {
        isSingleSelectedGroupCase = false;
        break;
      }
    }
  }

  // Single zero-allocation pass: rejects frames & locked elements (including
  // bound text) while checking whether >= 3 distinct distribution buckets exist
  // (exact parity with `getSelectedElementsByGroup(...).length > 2`).
  let bucket0: string | null = null;
  let bucket1: string | null = null;
  let hasEnoughBuckets = false;
  for (let i = 0; i < selectedElements.length; i++) {
    const el = selectedElements[i];
    // TODO enable distributing frames when implemented properly
    if (isFrameLikeElement(el)) {
      return cacheResult(false);
    }
    if (isElementEffectivelyLocked(el, elementsMap)) {
      return cacheResult(false);
    }
    if (el.boundElements && el.boundElements.length > 0) {
      const boundText = getBoundTextElement(el, elementsMap);
      if (boundText && isElementEffectivelyLocked(boundText, elementsMap)) {
        return cacheResult(false);
      }
    }

    if (!hasEnoughBuckets && !isBoundToContainer(el)) {
      const groupIds = el.groupIds;
      let selectedGroupIndex = -1;
      for (let g = 0; g < groupIds.length; g++) {
        if (
          Object.prototype.hasOwnProperty.call(
            selectedGroupFlags,
            groupIds[g],
          ) &&
          selectedGroupFlags[groupIds[g]]
        ) {
          selectedGroupIndex = g;
          break;
        }
      }
      let bucketKey: string;
      if (selectedGroupIndex === -1) {
        bucketKey = `${el.id}_element`;
      } else {
        const keyIndex = isSingleSelectedGroupCase
          ? selectedGroupIndex - 1
          : selectedGroupIndex;
        bucketKey =
          keyIndex < 0 ? `${el.id}_element` : `${groupIds[keyIndex]}_group`;
      }
      if (bucket0 === null) {
        bucket0 = bucketKey;
      } else if (bucketKey !== bucket0) {
        if (bucket1 === null) {
          bucket1 = bucketKey;
        } else if (bucketKey !== bucket1) {
          hasEnoughBuckets = true;
        }
      }
    }
  }

  return cacheResult(hasEnoughBuckets);
};

const distributeSelectedElements = (
  elements: readonly ExcalidrawElement[],
  appState: Readonly<AppState>,
  app: AppClassProperties,
  distribution: Distribution,
) => {
  const selectedElements = app.scene.getSelectedElements(appState);

  const updatedElements = distributeElements(
    selectedElements,
    app.scene.getNonDeletedElementsMap(),
    distribution,
    appState,
    app.scene,
    app.renderEnvironment,
  );

  if (elements === app.scene.getElementsIncludingDeleted()) {
    const sceneMap = app.scene.getElementsMapIncludingDeleted();
    let allSameRef = true;
    for (let i = 0; i < updatedElements.length; i++) {
      const el = updatedElements[i];
      if (sceneMap.get(el.id) !== el) {
        allSameRef = false;
        break;
      }
    }
    if (allSameRef) {
      const updated = updateFrameMembershipOfSelectedElements(
        elements,
        appState,
        app,
      );
      return updated === elements ? elements.slice() : updated;
    }
  }

  const updatedElementsMap = arrayToMap(updatedElements);

  return updateFrameMembershipOfSelectedElements(
    elements.map((element) => updatedElementsMap.get(element.id) || element),
    appState,
    app,
  );
};

export const distributeHorizontally = register({
  name: "distributeHorizontally",
  label: "labels.distributeHorizontally",
  trackEvent: { category: "element" },
  predicate: (_elements, appState, _appProps, app) =>
    distributeActionsPredicate(appState, app),
  perform: (elements, appState, _, app) => {
    if (!distributeActionsPredicate(appState, app)) {
      return false;
    }
    return {
      appState,
      elements: distributeSelectedElements(elements, appState, app, {
        space: "between",
        axis: "x",
      }),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event, appState, _elements, app) =>
    !event[KEYS.CTRL_OR_CMD] &&
    !event.shiftKey &&
    event.altKey &&
    event.code === CODES.H &&
    distributeActionsPredicate(appState, app),
  PanelComponent: ({ elements, appState, updateData, app }) => (
    <IconButton
      hidden={!distributeActionsPredicate(appState, app)}
      type="button"
      icon={DistributeHorizontallyIcon}
      onClick={() => updateData(null)}
      title={`${t("labels.distributeHorizontally")} — ${getShortcutKey(
        "Alt+H",
      )}`}
      aria-label={t("labels.distributeHorizontally")}
      visible={hasSelectedElementsForDistributePanel(elements, appState, app)}
    />
  ),
});

export const distributeVertically = register({
  name: "distributeVertically",
  label: "labels.distributeVertically",
  trackEvent: { category: "element" },
  predicate: (_elements, appState, _appProps, app) =>
    distributeActionsPredicate(appState, app),
  perform: (elements, appState, _, app) => {
    if (!distributeActionsPredicate(appState, app)) {
      return false;
    }
    return {
      appState,
      elements: distributeSelectedElements(elements, appState, app, {
        space: "between",
        axis: "y",
      }),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event, appState, _elements, app) =>
    !event[KEYS.CTRL_OR_CMD] &&
    !event.shiftKey &&
    event.altKey &&
    event.code === CODES.V &&
    distributeActionsPredicate(appState, app),
  PanelComponent: ({ elements, appState, updateData, app }) => (
    <IconButton
      hidden={!distributeActionsPredicate(appState, app)}
      type="button"
      icon={DistributeVerticallyIcon}
      onClick={() => updateData(null)}
      title={`${t("labels.distributeVertically")} — ${getShortcutKey("Alt+V")}`}
      aria-label={t("labels.distributeVertically")}
      visible={hasSelectedElementsForDistributePanel(elements, appState, app)}
    />
  ),
});
