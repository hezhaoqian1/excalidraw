import {
  CaptureUpdateAction,
  alignElements,
  getBoundTextElement,
  getNonDeletedElements,
  getSelectedElements,
  getSelectedGroupIds,
  isBoundToContainer,
  isFrameLikeElement,
  isSelectedViaGroup,
  updateFrameMembershipOfSelectedElements,
} from "@excalidraw/element";

import { KEYS, arrayToMap } from "@excalidraw/common";

import type {
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
} from "@excalidraw/element/types";

import type { Alignment } from "@excalidraw/element";

import { IconButton } from "../components/IconButton";
import {
  AlignBottomIcon,
  AlignLeftIcon,
  AlignRightIcon,
  AlignTopIcon,
  CenterHorizontallyIcon,
  CenterVerticallyIcon,
} from "../components/icons";

import { t } from "../i18n";

import { isSomeElementSelected } from "../scene";

import { getShortcutKey } from "../shortcut";

import { isElementEffectivelyLocked } from "./actionDeleteSelected";
import { register } from "./register";

import type { AppClassProperties, AppState, UIAppState } from "../types";

const hasSelectedElementsForAlignPanel = (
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

const alignPredicateCache = new WeakMap<
  NonDeletedSceneElementsMap,
  {
    sceneNonce: number;
    selectedElementIds: UIAppState["selectedElementIds"];
    selectedGroupIds: UIAppState["selectedGroupIds"];
    editingGroupId: UIAppState["editingGroupId"];
    result: boolean;
  }
>();

export const alignActionsPredicate = (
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
    const cached = alignPredicateCache.get(elementsMap);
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
      alignPredicateCache.set(elementsMap, {
        sceneNonce,
        selectedElementIds: appState.selectedElementIds,
        selectedGroupIds: appState.selectedGroupIds,
        editingGroupId: appState.editingGroupId,
        result,
      });
    }
    return result;
  };

  if (selectedElements.length <= 1) {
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
  // bound text) while checking whether >= 2 distinct alignment buckets exist
  // (exact parity with `getSelectedElementsByGroup(...).length > 1`).
  let firstBucketKey: string | null = null;
  let hasMultipleBuckets = false;
  for (let i = 0; i < selectedElements.length; i++) {
    const el = selectedElements[i];
    // TODO enable aligning frames when implemented properly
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

    if (!hasMultipleBuckets && !isBoundToContainer(el)) {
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
      if (firstBucketKey === null) {
        firstBucketKey = bucketKey;
      } else if (bucketKey !== firstBucketKey) {
        hasMultipleBuckets = true;
      }
    }
  }

  return cacheResult(hasMultipleBuckets);
};

const alignSelectedElements = (
  elements: readonly ExcalidrawElement[],
  appState: Readonly<AppState>,
  app: AppClassProperties,
  alignment: Alignment,
) => {
  const selectedElements = app.scene.getSelectedElements(appState);

  const updatedElements = alignElements(
    selectedElements,
    alignment,
    app.scene,
    appState,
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

export const actionAlignTop = register({
  name: "alignTop",
  label: "labels.alignTop",
  icon: AlignTopIcon,
  trackEvent: { category: "element" },
  predicate: (elements, appState, appProps, app) =>
    alignActionsPredicate(appState, app),
  perform: (elements, appState, _, app) => {
    if (!alignActionsPredicate(appState, app)) {
      return false;
    }
    return {
      appState,
      elements: alignSelectedElements(elements, appState, app, {
        position: "start",
        axis: "y",
      }),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event, appState, _elements, app) =>
    event[KEYS.CTRL_OR_CMD] &&
    event.shiftKey &&
    event.key === KEYS.ARROW_UP &&
    alignActionsPredicate(appState, app),
  PanelComponent: ({ elements, appState, updateData, app }) => (
    <IconButton
      hidden={!alignActionsPredicate(appState, app)}
      type="button"
      icon={AlignTopIcon}
      onClick={() => updateData(null)}
      title={`${t("labels.alignTop")} — ${getShortcutKey(
        "CtrlOrCmd+Shift+Up",
      )}`}
      aria-label={t("labels.alignTop")}
      visible={hasSelectedElementsForAlignPanel(elements, appState, app)}
    />
  ),
});

export const actionAlignBottom = register({
  name: "alignBottom",
  label: "labels.alignBottom",
  icon: AlignBottomIcon,
  trackEvent: { category: "element" },
  predicate: (elements, appState, appProps, app) =>
    alignActionsPredicate(appState, app),
  perform: (elements, appState, _, app) => {
    if (!alignActionsPredicate(appState, app)) {
      return false;
    }
    return {
      appState,
      elements: alignSelectedElements(elements, appState, app, {
        position: "end",
        axis: "y",
      }),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event, appState, _elements, app) =>
    event[KEYS.CTRL_OR_CMD] &&
    event.shiftKey &&
    event.key === KEYS.ARROW_DOWN &&
    alignActionsPredicate(appState, app),
  PanelComponent: ({ elements, appState, updateData, app }) => (
    <IconButton
      hidden={!alignActionsPredicate(appState, app)}
      type="button"
      icon={AlignBottomIcon}
      onClick={() => updateData(null)}
      title={`${t("labels.alignBottom")} — ${getShortcutKey(
        "CtrlOrCmd+Shift+Down",
      )}`}
      aria-label={t("labels.alignBottom")}
      visible={hasSelectedElementsForAlignPanel(elements, appState, app)}
    />
  ),
});

export const actionAlignLeft = register({
  name: "alignLeft",
  label: "labels.alignLeft",
  icon: AlignLeftIcon,
  trackEvent: { category: "element" },
  predicate: (elements, appState, appProps, app) =>
    alignActionsPredicate(appState, app),
  perform: (elements, appState, _, app) => {
    if (!alignActionsPredicate(appState, app)) {
      return false;
    }
    return {
      appState,
      elements: alignSelectedElements(elements, appState, app, {
        position: "start",
        axis: "x",
      }),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event, appState, _elements, app) =>
    event[KEYS.CTRL_OR_CMD] &&
    event.shiftKey &&
    event.key === KEYS.ARROW_LEFT &&
    alignActionsPredicate(appState, app),
  PanelComponent: ({ elements, appState, updateData, app }) => (
    <IconButton
      hidden={!alignActionsPredicate(appState, app)}
      type="button"
      icon={AlignLeftIcon}
      onClick={() => updateData(null)}
      title={`${t("labels.alignLeft")} — ${getShortcutKey(
        "CtrlOrCmd+Shift+Left",
      )}`}
      aria-label={t("labels.alignLeft")}
      visible={hasSelectedElementsForAlignPanel(elements, appState, app)}
    />
  ),
});

export const actionAlignRight = register({
  name: "alignRight",
  label: "labels.alignRight",
  icon: AlignRightIcon,
  trackEvent: { category: "element" },
  predicate: (elements, appState, appProps, app) =>
    alignActionsPredicate(appState, app),
  perform: (elements, appState, _, app) => {
    if (!alignActionsPredicate(appState, app)) {
      return false;
    }
    return {
      appState,
      elements: alignSelectedElements(elements, appState, app, {
        position: "end",
        axis: "x",
      }),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event, appState, _elements, app) =>
    event[KEYS.CTRL_OR_CMD] &&
    event.shiftKey &&
    event.key === KEYS.ARROW_RIGHT &&
    alignActionsPredicate(appState, app),
  PanelComponent: ({ elements, appState, updateData, app }) => (
    <IconButton
      hidden={!alignActionsPredicate(appState, app)}
      type="button"
      icon={AlignRightIcon}
      onClick={() => updateData(null)}
      title={`${t("labels.alignRight")} — ${getShortcutKey(
        "CtrlOrCmd+Shift+Right",
      )}`}
      aria-label={t("labels.alignRight")}
      visible={hasSelectedElementsForAlignPanel(elements, appState, app)}
    />
  ),
});

export const actionAlignVerticallyCentered = register({
  name: "alignVerticallyCentered",
  label: "labels.centerVertically",
  icon: CenterVerticallyIcon,
  trackEvent: { category: "element" },
  predicate: (elements, appState, appProps, app) =>
    alignActionsPredicate(appState, app),
  perform: (elements, appState, _, app) => {
    if (!alignActionsPredicate(appState, app)) {
      return false;
    }
    return {
      appState,
      elements: alignSelectedElements(elements, appState, app, {
        position: "center",
        axis: "y",
      }),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ elements, appState, updateData, app }) => (
    <IconButton
      hidden={!alignActionsPredicate(appState, app)}
      type="button"
      icon={CenterVerticallyIcon}
      onClick={() => updateData(null)}
      title={t("labels.centerVertically")}
      aria-label={t("labels.centerVertically")}
      visible={hasSelectedElementsForAlignPanel(elements, appState, app)}
    />
  ),
});

export const actionAlignHorizontallyCentered = register({
  name: "alignHorizontallyCentered",
  label: "labels.centerHorizontally",
  icon: CenterHorizontallyIcon,
  trackEvent: { category: "element" },
  predicate: (elements, appState, appProps, app) =>
    alignActionsPredicate(appState, app),
  perform: (elements, appState, _, app) => {
    if (!alignActionsPredicate(appState, app)) {
      return false;
    }
    return {
      appState,
      elements: alignSelectedElements(elements, appState, app, {
        position: "center",
        axis: "x",
      }),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ elements, appState, updateData, app }) => (
    <IconButton
      hidden={!alignActionsPredicate(appState, app)}
      type="button"
      icon={CenterHorizontallyIcon}
      onClick={() => updateData(null)}
      title={t("labels.centerHorizontally")}
      aria-label={t("labels.centerHorizontally")}
      visible={hasSelectedElementsForAlignPanel(elements, appState, app)}
    />
  ),
});
