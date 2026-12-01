import { getNonDeletedElements } from "@excalidraw/element";

import { isFrameLikeElement } from "@excalidraw/element";

import { CODES, KEYS, arrayToMap } from "@excalidraw/common";

import { updateFrameMembershipOfSelectedElements } from "@excalidraw/element";

import { distributeElements } from "@excalidraw/element";

import { CaptureUpdateAction } from "@excalidraw/element";

import { getSelectedElementsByGroup } from "@excalidraw/element";

import type { ExcalidrawElement } from "@excalidraw/element/types";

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

export const distributeActionsPredicate = (
  appState: UIAppState,
  app: AppClassProperties,
) => {
  if (appState.viewModeEnabled) {
    return false;
  }
  const elementsMap = app.scene.getNonDeletedElementsMap();
  const selectedElements = app.scene.getSelectedElements(appState);
  if (
    getSelectedElementsByGroup(selectedElements, elementsMap, appState)
      .length <= 2 ||
    // TODO enable distributing frames when implemented properly
    selectedElements.some((el) => isFrameLikeElement(el))
  ) {
    return false;
  }
  const expandedSelected = app.scene.getSelectedElements({
    selectedElementIds: appState.selectedElementIds,
    includeBoundTextElement: true,
    includeElementsInFrames: true,
  });
  return !expandedSelected.some((el) =>
    isElementEffectivelyLocked(el, elementsMap),
  );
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
      visible={isSomeElementSelected(getNonDeletedElements(elements), appState)}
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
      visible={isSomeElementSelected(getNonDeletedElements(elements), appState)}
    />
  ),
});
