import clsx from "clsx";
import { useEffect, useRef, useState } from "react";

import { EVENT, KEYS, POINTER_BUTTON, cloneJSON } from "@excalidraw/common";

import { CaptureUpdateAction } from "@excalidraw/element";

import type {
  ElementsMap,
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type { Scene } from "@excalidraw/element";

import { useApp, useExcalidrawSetAppState } from "../App";
import { InlineIcon } from "../InlineIcon";

import { buildStatsOriginalElementsMap, SMALLEST_DELTA } from "./utils";

import "./DragInput.scss";

import type { StatsInputProperty } from "./utils";
import type { AppState } from "../../types";

export type DragInputCallbackType<
  P extends StatsInputProperty,
  E = NonDeletedExcalidrawElement,
> = (props: {
  accumulatedChange: number;
  instantChange: number;
  originalElements: readonly E[];
  originalElementsMap: ElementsMap;
  shouldKeepAspectRatio: boolean;
  shouldChangeByStepSize: boolean;
  scene: Scene;
  nextValue?: number;
  property: P;
  originalAppState: AppState;
  setInputValue: (value: number) => void;
  app: ReturnType<typeof useApp>;
  setAppState: ReturnType<typeof useExcalidrawSetAppState>;
}) => void;

export type DragFinishedCallbackType<E = ExcalidrawElement> = (props: {
  app: ReturnType<typeof useApp>;
  setAppState: ReturnType<typeof useExcalidrawSetAppState>;
  originalElements: readonly E[] | null;
  originalAppState: AppState;
}) => void;

interface StatsDragInputProps<
  T extends StatsInputProperty,
  E = ExcalidrawElement,
> {
  label: string | React.ReactNode;
  icon?: React.ReactNode;
  value: number | "Mixed";
  elements: readonly E[];
  editable?: boolean;
  shouldKeepAspectRatio?: boolean;
  dragInputCallback: DragInputCallbackType<T, E>;
  property: T;
  scene: Scene;
  appState: AppState;
  /** how many px you need to drag to get 1 unit change */
  sensitivity?: number;
  dragFinishedCallback?: DragFinishedCallbackType;
}

const StatsDragInput = <
  T extends StatsInputProperty,
  E extends ExcalidrawElement = ExcalidrawElement,
>({
  label,
  icon,
  dragInputCallback,
  value,
  elements,
  editable = true,
  shouldKeepAspectRatio,
  property,
  scene,
  appState,
  sensitivity = 1,
  dragFinishedCallback,
}: StatsDragInputProps<T, E>) => {
  const app = useApp();
  const ownerDocument = app.ownerDocument;
  const ownerWindow = app.ownerWindow;
  const setAppState = useExcalidrawSetAppState();
  const inputRef = useRef<HTMLInputElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);

  const isEditingBlocked = () =>
    appState.viewModeEnabled ||
    app.state.viewModeEnabled ||
    !app.isInteractionEnabled();
  const isViewMode = isEditingBlocked();
  const canEdit = editable && !isViewMode;
  const isEditingBlockedRef = useRef(isEditingBlocked);
  isEditingBlockedRef.current = isEditingBlocked;

  const valueString = value.toString();
  const [prevPropValueString, setPrevPropValueString] = useState(valueString);
  const [inputValue, setInputValue] = useState(valueString);

  if (valueString !== prevPropValueString) {
    setPrevPropValueString(valueString);
    setInputValue(valueString);
  }

  const stateRef = useRef<{
    originalAppState: AppState;
    hasAppStateSnapshot: boolean;
    originalElements: readonly E[];
    lastUpdatedValue: string;
    updatePending: boolean;
  }>(null!);
  if (!stateRef.current) {
    stateRef.current = {
      originalAppState: appState,
      hasAppStateSnapshot: false,
      originalElements: elements,
      lastUpdatedValue: inputValue,
      updatePending: false,
    };
  }

  useEffect(() => {
    stateRef.current.lastUpdatedValue = valueString;
  }, [valueString]);

  const handleInputValue = (
    updatedValue: string,
    elements: readonly E[],
    appState: AppState,
  ) => {
    if (isEditingBlocked()) {
      stateRef.current.updatePending = false;
      stateRef.current.hasAppStateSnapshot = false;
      return false;
    }
    if (!stateRef.current.updatePending) {
      stateRef.current.hasAppStateSnapshot = false;
      return false;
    }
    stateRef.current.updatePending = false;
    stateRef.current.hasAppStateSnapshot = false;

    const parsed = Number(updatedValue);
    // Number.isFinite also rejects "Infinity"/"1e999", which `isNaN` lets
    // through — non-finite values corrupt element geometry (NaN/Infinity
    // don't survive the JSON round-trip on save)
    if (!Number.isFinite(parsed)) {
      setInputValue(value.toString());
      return;
    }

    const rounded = Number(parsed.toFixed(2));
    const original = Number(value);

    // only update when
    // 1. original was "Mixed" and we have a new value
    // 2. original was not "Mixed" and the difference between a new value and previous value is greater
    //    than the smallest delta allowed, which is 0.01
    // reason: idempotent to avoid unnecessary
    if (isNaN(original) || Math.abs(rounded - original) >= SMALLEST_DELTA) {
      stateRef.current.lastUpdatedValue = updatedValue;
      // Build a selective relational-closure snapshot (seeds + frames/children
      // + bound texts/arrows) rather than deep-copying all 10k scene elements.
      const originalElementsMap = buildStatsOriginalElementsMap(
        elements,
        app.scene,
      );
      dragInputCallback({
        accumulatedChange: 0,
        instantChange: 0,
        originalElements: elements,
        originalElementsMap,
        shouldKeepAspectRatio: shouldKeepAspectRatio!!,
        shouldChangeByStepSize: false,
        scene,
        nextValue: rounded,
        property,
        originalAppState: appState,
        setInputValue: (value) => setInputValue(String(value)),
        app,
        setAppState,
      });
      app.syncActionResult({
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
    }
  };

  const callbacksRef = useRef<
    Partial<{
      handleInputValue: typeof handleInputValue;
      cancelScrub: (commit: boolean) => void;
    }>
  >({});
  callbacksRef.current.handleInputValue = handleInputValue;

  useEffect(() => {
    if (isViewMode) {
      stateRef.current.updatePending = false;
      stateRef.current.hasAppStateSnapshot = false;
      setInputValue(value.toString());
      if (labelRef.current) {
        labelRef.current.style.cursor = "";
      }
      callbacksRef.current.cancelScrub?.(true);
    }
  }, [isViewMode, value]);

  // make sure that clicking on canvas (which umounts the component)
  // updates current input value (blur isn't triggered)
  useEffect(() => {
    const input = inputRef.current;
    const callbacks = callbacksRef.current;
    return () => {
      const nextValue = input?.value;
      if (nextValue && !isEditingBlockedRef.current()) {
        callbacks.handleInputValue?.(
          nextValue,
          stateRef.current.originalElements,
          stateRef.current.originalAppState,
        );
      } else {
        stateRef.current.updatePending = false;
        stateRef.current.hasAppStateSnapshot = false;
      }

      // Tear down any active label scrub so window listeners, cursor class,
      // and Undo/Redo scrub guard never leak on unmount.
      callbacks.cancelScrub?.(true);
    };
  }, [
    // we need to track change of `editable` state as mount/unmount
    // because react doesn't trigger `blur` when a an input is blurred due
    // to being disabled (https://github.com/facebook/react/issues/9142).
    // As such, if we keep rendering disabled inputs, then change in selection
    // to an element that has a given property as non-editable would not trigger
    // blur/unmount and wouldn't update the value.
    editable,
    ownerWindow,
  ]);

  if (!editable) {
    return null;
  }

  return (
    <div
      className={clsx("drag-input-container", !canEdit && "disabled")}
      data-testid={label}
    >
      <div
        className="drag-input-label"
        ref={labelRef}
        onPointerDown={(event) => {
          if (
            !canEdit ||
            isEditingBlocked() ||
            (event.button !== POINTER_BUTTON.MAIN &&
              event.button !== POINTER_BUTTON.TOUCH)
          ) {
            return;
          }
          if (inputRef.current) {
            // Finish any previous active scrub before adding the resize cursor
            // class and snapshotting originalElementsMap for the new scrub.
            app.cancelStatsInputScrub?.(true);
            ownerDocument.body.classList.add("excalidraw-cursor-resize");

            let startValue = Number(inputRef.current.value);
            if (isNaN(startValue)) {
              startValue = 0;
            }

            let lastPointer: {
              x: number;
              y: number;
            } | null = null;

            let originalElementsMap: ElementsMap | null =
              buildStatsOriginalElementsMap(elements, app.scene);

            let originalElements: readonly E[] | null = elements.map(
              (element) => originalElementsMap!.get(element.id) as E,
            );

            const originalAppState: AppState = cloneJSON(appState);

            let accumulatedChange = 0;
            let stepChange = 0;
            let didScrub = false;
            let ended = false;

            const onPointerMove = (event: PointerEvent) => {
              if (isEditingBlockedRef.current()) {
                finishScrub(didScrub, false);
                return;
              }
              if (
                lastPointer &&
                originalElementsMap !== null &&
                originalElements !== null
              ) {
                const instantChange = event.clientX - lastPointer.x;

                if (instantChange !== 0) {
                  stepChange += instantChange;

                  if (Math.abs(stepChange) >= sensitivity) {
                    stepChange =
                      Math.sign(stepChange) *
                      Math.floor(Math.abs(stepChange) / sensitivity);

                    accumulatedChange += stepChange;
                    didScrub = true;

                    dragInputCallback({
                      accumulatedChange,
                      instantChange: stepChange,
                      originalElements,
                      originalElementsMap,
                      shouldKeepAspectRatio: shouldKeepAspectRatio!!,
                      shouldChangeByStepSize: event.shiftKey,
                      property,
                      scene,
                      originalAppState,
                      setInputValue: (value) => setInputValue(String(value)),
                      app,
                      setAppState,
                    });

                    stepChange = 0;
                  }
                }
              }

              lastPointer = {
                x: event.clientX,
                y: event.clientY,
              };
            };

            const finishScrub = (commit: boolean, forceCommit = false) => {
              if (ended) {
                return;
              }
              ended = true;

              ownerWindow.removeEventListener(
                EVENT.POINTER_MOVE,
                onPointerMove,
                false,
              );
              ownerWindow.removeEventListener(
                EVENT.POINTER_UP,
                onPointerUp,
                false,
              );
              ownerWindow.removeEventListener(
                EVENT.POINTER_CANCEL,
                onPointerCancel,
                false,
              );
              ownerDocument.body.classList.remove("excalidraw-cursor-resize");
              app.endStatsInputScrub?.(cancelScrub);
              if (callbacksRef.current.cancelScrub === cancelScrub) {
                callbacksRef.current.cancelScrub = undefined;
              }

              const capturedOriginalElements = originalElements;
              lastPointer = null;
              accumulatedChange = 0;
              stepChange = 0;
              originalElements = null;
              originalElementsMap = null;

              if (commit && (forceCommit || didScrub)) {
                app.syncActionResult({
                  captureUpdate: CaptureUpdateAction.IMMEDIATELY,
                });

                // Notify implementors
                dragFinishedCallback?.({
                  app,
                  setAppState,
                  originalElements: capturedOriginalElements,
                  originalAppState,
                });
              }
            };

            const cancelScrub = (commit: boolean) => {
              finishScrub(commit, false);
            };

            const onPointerUp = () => {
              if (isEditingBlockedRef.current()) {
                finishScrub(didScrub, false);
                return;
              }
              finishScrub(true, true);
            };

            const onPointerCancel = () => {
              finishScrub(didScrub, false);
            };

            app.beginStatsInputScrub?.(cancelScrub);
            callbacksRef.current.cancelScrub = cancelScrub;

            ownerWindow.addEventListener(
              EVENT.POINTER_MOVE,
              onPointerMove,
              false,
            );
            ownerWindow.addEventListener(EVENT.POINTER_UP, onPointerUp, false);
            ownerWindow.addEventListener(
              EVENT.POINTER_CANCEL,
              onPointerCancel,
              false,
            );
          }
        }}
        onPointerEnter={() => {
          if (labelRef.current) {
            labelRef.current.style.cursor =
              canEdit && !isEditingBlocked() ? "ew-resize" : "";
          }
        }}
      >
        {icon ? <InlineIcon icon={icon} /> : label}
      </div>
      <input
        className="drag-input"
        autoComplete="off"
        spellCheck="false"
        onKeyDown={(event) => {
          if (canEdit && !isEditingBlocked()) {
            const eventTarget = event.currentTarget;
            if (
              eventTarget instanceof ownerWindow.HTMLInputElement &&
              event.key === KEYS.ENTER
            ) {
              handleInputValue(eventTarget.value, elements, appState);
              app.focusContainer();
            }
          }
        }}
        ref={inputRef}
        value={inputValue}
        onChange={(event) => {
          if (!canEdit || isEditingBlocked()) {
            return;
          }
          if (!stateRef.current.hasAppStateSnapshot) {
            stateRef.current.originalElements = elements;
            stateRef.current.originalAppState = cloneJSON(appState);
            stateRef.current.hasAppStateSnapshot = true;
          }
          stateRef.current.updatePending = true;
          setInputValue(event.target.value);
        }}
        onFocus={(event) => {
          if (!canEdit || isEditingBlocked()) {
            return;
          }
          event.target.select();
          stateRef.current.originalElements = elements;
          stateRef.current.originalAppState = cloneJSON(appState);
          stateRef.current.hasAppStateSnapshot = true;
        }}
        onBlur={(event) => {
          if (!canEdit || isEditingBlocked()) {
            stateRef.current.updatePending = false;
            stateRef.current.hasAppStateSnapshot = false;
            setInputValue(value.toString());
            return;
          }
          if (!inputValue) {
            stateRef.current.updatePending = false;
            stateRef.current.hasAppStateSnapshot = false;
            setInputValue(value.toString());
          } else {
            handleInputValue(
              event.target.value,
              stateRef.current.originalElements,
              stateRef.current.originalAppState,
            );
          }
        }}
        disabled={!canEdit}
      />
    </div>
  );
};

export default StatsDragInput;
