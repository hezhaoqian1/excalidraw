import {
  CaptureUpdateAction,
  getNonDeletedElements,
  isBoundToContainer,
} from "@excalidraw/element";

import { KEYS } from "@excalidraw/common";

import { getSelectionStateForElements } from "../components/App.selection";

import { selectAllIcon } from "../components/icons";

import { register } from "./register";

export const actionSelectAll = register({
  name: "selectAll",
  label: "labels.selectAll",
  icon: selectAllIcon,
  trackEvent: { category: "canvas" },
  viewMode: false,
  perform: (elements, appState) => {
    if (appState.selectedLinearElement?.isEditing) {
      return false;
    }

    const nonDeletedElements = getNonDeletedElements(elements);
    const selectableElements = nonDeletedElements.filter(
      (element) => !isBoundToContainer(element) && !element.locked,
    );

    return {
      appState: {
        ...appState,
        ...getSelectionStateForElements(
          selectableElements,
          nonDeletedElements,
          {
            ...appState,
            editingGroupId: null,
          },
        ),
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event) => event[KEYS.CTRL_OR_CMD] && event.key === KEYS.A,
});
