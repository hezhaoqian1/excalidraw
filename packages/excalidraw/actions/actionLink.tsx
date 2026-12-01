import {
  getNonDeletedElements,
  isEmbeddableElement,
} from "@excalidraw/element";

import { KEYS, arrayToMap } from "@excalidraw/common";

import { CaptureUpdateAction } from "@excalidraw/element";

import { IconButton } from "../components/IconButton";
import { getContextMenuLabel } from "../components/hyperlink/Hyperlink";
import { LinkIcon } from "../components/icons";
import { t } from "../i18n";
import { getSelectedElements } from "../scene";
import { getShortcutKey } from "../shortcut";

import { isElementEffectivelyLocked } from "./actionDeleteSelected";
import { register } from "./register";

export const actionLink = register({
  name: "hyperlink",
  label: (elements, appState) =>
    getContextMenuLabel(getNonDeletedElements(elements), appState),
  icon: LinkIcon,
  perform: (elements, appState, _, app) => {
    if (appState.viewModeEnabled || appState.showHyperlinkPopup === "editor") {
      return false;
    }

    const isSceneElements =
      Boolean(app) && elements === app.scene.getElementsIncludingDeleted();
    const elementsMap = isSceneElements
      ? app.scene.getNonDeletedElementsMap()
      : arrayToMap(elements);
    const selectedElements = isSceneElements
      ? app.scene.getSelectedElements(appState)
      : getSelectedElements(elements, appState);
    if (
      selectedElements.length !== 1 ||
      isElementEffectivelyLocked(selectedElements[0], elementsMap)
    ) {
      return false;
    }

    return {
      elements,
      appState: {
        ...appState,
        showHyperlinkPopup: "editor",
        openMenu: null,
      },
      captureUpdate: CaptureUpdateAction.EVENTUALLY,
    };
  },
  trackEvent: { category: "hyperlink", action: "click" },
  keyTest: (event) => event[KEYS.CTRL_OR_CMD] && event.key === KEYS.K,
  predicate: (elements, appState, _, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const isSceneElements =
      Boolean(app) && elements === app.scene.getElementsIncludingDeleted();
    const elementsMap = isSceneElements
      ? app.scene.getNonDeletedElementsMap()
      : arrayToMap(elements);
    const selectedElements = isSceneElements
      ? app.scene.getSelectedElements(appState)
      : getSelectedElements(elements, appState);
    return (
      selectedElements.length === 1 &&
      !isElementEffectivelyLocked(selectedElements[0], elementsMap)
    );
  },
  PanelComponent: ({ elements, appState, updateData, app }) => {
    if (appState.viewModeEnabled) {
      return null;
    }
    const isSceneElements =
      elements === app.scene.getElementsIncludingDeleted();
    const elementsMap = isSceneElements
      ? app.scene.getNonDeletedElementsMap()
      : arrayToMap(elements);
    const selectedElements = isSceneElements
      ? app.scene.getSelectedElements(appState)
      : getSelectedElements(elements, appState);
    if (
      selectedElements.length !== 1 ||
      isElementEffectivelyLocked(selectedElements[0], elementsMap)
    ) {
      return null;
    }
    const nonDeletedElements = isSceneElements
      ? app.scene.getNonDeletedElements()
      : getNonDeletedElements(elements);

    return (
      <IconButton
        type="toggle"
        icon={LinkIcon}
        aria-label={t(getContextMenuLabel(nonDeletedElements, appState))}
        title={`${
          isEmbeddableElement(selectedElements[0])
            ? t("labels.link.labelEmbed")
            : t("labels.link.label")
        } - ${getShortcutKey("CtrlOrCmd+K")}`}
        onSelect={() => updateData(null)}
        checked={selectedElements.length === 1 && !!selectedElements[0].link}
      />
    );
  },
});
