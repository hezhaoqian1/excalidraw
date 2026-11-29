import throttle from "lodash.throttle";

import { arrayToMap, isDevEnv, isTestEnv } from "@excalidraw/common";

import {
  orderByFractionalIndex,
  syncInvalidIndices,
  validateFractionalIndices,
} from "@excalidraw/element";

import type { OrderedExcalidrawElement } from "@excalidraw/element/types";

import type { MakeBrand } from "@excalidraw/common/utility-types";

import type { AppState } from "../types";

export type ReconciledExcalidrawElement = OrderedExcalidrawElement &
  MakeBrand<"ReconciledElement">;

export type RemoteExcalidrawElement = OrderedExcalidrawElement &
  MakeBrand<"RemoteExcalidrawElement">;

const isElementLocallyEdited = (
  localAppState: AppState,
  local: OrderedExcalidrawElement,
): boolean => {
  // Not a text in its editor: the editor holds the draft and writes it on top
  // of whatever the scene has by then, so the newest write wins on every
  // client. Discarded, a remote copy isn't sent again and clients diverge.
  if (
    local.id === localAppState.resizingElement?.id ||
    local.id === localAppState.newElement?.id ||
    local.id === localAppState.multiElement?.id
  ) {
    return true;
  }

  const containerId = "containerId" in local ? local.containerId : null;

  if (
    localAppState.resizingElement &&
    containerId &&
    containerId === localAppState.resizingElement.id
  ) {
    return true;
  }

  if (
    localAppState.isCropping &&
    local.id === localAppState.croppingElementId
  ) {
    return true;
  }

  const linearEditor = localAppState.selectedLinearElement;
  if (
    linearEditor &&
    (linearEditor.isDragging || linearEditor.draggedFocusPointBinding) &&
    (local.id === linearEditor.elementId ||
      (containerId && containerId === linearEditor.elementId))
  ) {
    return true;
  }

  const selectedElementIds = localAppState.selectedElementIds;
  if (
    selectedElementIds &&
    (localAppState.selectedElementsAreBeingDragged ||
      localAppState.isResizing ||
      localAppState.isRotating)
  ) {
    if (
      selectedElementIds[local.id] ||
      (containerId && selectedElementIds[containerId]) ||
      (localAppState.selectedElementsAreBeingDragged &&
        local.frameId &&
        selectedElementIds[local.frameId])
    ) {
      return true;
    }
  }

  return false;
};

export const shouldDiscardRemoteElement = (
  localAppState: AppState,
  local: OrderedExcalidrawElement | undefined,
  remote: RemoteExcalidrawElement,
): boolean => {
  if (!local) {
    return false;
  }

  if (isElementLocallyEdited(localAppState, local)) {
    return true;
  }

  const localVersionValid = Number.isFinite(local.version);
  const remoteVersionValid = Number.isFinite(remote.version);
  const localNonceValid = Number.isFinite(local.versionNonce);
  const remoteNonceValid = Number.isFinite(remote.versionNonce);

  const localValid = localVersionValid && localNonceValid;
  const remoteValid = remoteVersionValid && remoteNonceValid;

  if (localValid && !remoteValid) {
    return true;
  }
  if (!localValid && remoteValid) {
    return false;
  }

  if (localVersionValid !== remoteVersionValid) {
    return localVersionValid;
  }
  if (localVersionValid && remoteVersionValid) {
    if (local.version > remote.version) {
      return true;
    }
    if (local.version < remote.version) {
      return false;
    }
  }

  // resolve conflicting edits deterministically by taking the one with
  // the lowest finite versionNonce
  if (localNonceValid !== remoteNonceValid) {
    return localNonceValid;
  }
  if (!localNonceValid && !remoteNonceValid) {
    return true;
  }

  return local.versionNonce <= remote.versionNonce;
};

const validateIndicesThrottled = throttle(
  (
    orderedElements: readonly OrderedExcalidrawElement[],
    localElements: readonly OrderedExcalidrawElement[],
    remoteElements: readonly RemoteExcalidrawElement[],
  ) => {
    if (isDevEnv() || isTestEnv() || window?.DEBUG_FRACTIONAL_INDICES) {
      // create new instances due to the mutation
      const elements = syncInvalidIndices(
        orderedElements.map((x) => ({ ...x })),
      );

      validateFractionalIndices(elements, {
        // throw in dev & test only, to remain functional on `DEBUG_FRACTIONAL_INDICES`
        shouldThrow: isTestEnv() || isDevEnv(),
        includeBoundTextValidation: true,
        reconciliationContext: {
          localElements,
          remoteElements,
        },
      });
    }
  },
  1000 * 60,
  { leading: true, trailing: false },
);

export const reconcileElements = (
  localElements: readonly OrderedExcalidrawElement[],
  remoteElements: readonly RemoteExcalidrawElement[],
  localAppState: AppState,
): ReconciledExcalidrawElement[] => {
  const localElementsMap = arrayToMap(localElements);
  const reconciledElements: OrderedExcalidrawElement[] = [];
  const added = new Set<string>();

  // process remote elements
  for (const remoteElement of remoteElements) {
    if (!added.has(remoteElement.id)) {
      const localElement = localElementsMap.get(remoteElement.id);
      const discardRemoteElement = shouldDiscardRemoteElement(
        localAppState,
        localElement,
        remoteElement,
      );

      if (localElement && discardRemoteElement) {
        reconciledElements.push(localElement);
        added.add(localElement.id);
      } else {
        reconciledElements.push(remoteElement);
        added.add(remoteElement.id);
      }
    }
  }

  // process remaining local elements
  for (const localElement of localElements) {
    if (!added.has(localElement.id)) {
      reconciledElements.push(localElement);
      added.add(localElement.id);
    }
  }

  const orderedElements = orderByFractionalIndex(reconciledElements);

  validateIndicesThrottled(orderedElements, localElements, remoteElements);

  // de-duplicate indices
  syncInvalidIndices(orderedElements);

  return orderedElements as ReconciledExcalidrawElement[];
};
