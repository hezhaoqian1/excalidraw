import { act, render } from "@testing-library/react";
import React from "react";
import { describe, expect, it, vi } from "vitest";

import { Emitter, arrayToMap } from "@excalidraw/common";
import {
  AppStateDelta,
  CaptureUpdateAction,
  ElementsDelta,
  Store,
  StoreDelta,
  StoreSnapshot,
  newElement,
  newElementWith,
  syncInvalidIndices,
} from "@excalidraw/element";

import type {
  OrderedExcalidrawElement,
  SceneElementsMap,
} from "@excalidraw/element/types";

import { getDefaultAppState } from "../appState";
import { History, HistoryChangedEvent, HistoryDelta } from "../history";
import { useEmitter } from "../hooks/useEmitter";

import type App from "../components/App";
import type { AppState } from "../types";

const createTestRect = (id: string, x: number): OrderedExcalidrawElement => {
  const base = newElement({
    type: "rectangle",
    x,
    y: 0,
    width: 100,
    height: 80,
    strokeColor: "#000000",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 2,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    roundness: null,
    locked: false,
  });
  const [ordered] = syncInvalidIndices([{ ...base, id }]);
  return ordered;
};

const createHistorySetup = () => {
  const store = new Store({} as unknown as App);
  const history = new History(store);
  const appState = getDefaultAppState() as AppState;
  return { store, history, appState };
};

describe("Wave 13 #120: History & useEmitter hardening", () => {
  describe("History.clear()", () => {
    it("emits HistoryChangedEvent(true, true) when undo or redo stack is non-empty, and does not emit when both are already empty", () => {
      const { history, appState } = createHistorySetup();
      const listener = vi.fn();
      history.onHistoryChangedEmitter.on(listener);

      // Clearing when already empty must NOT trigger emitter
      history.clear();
      expect(listener).not.toHaveBeenCalled();

      // Record an entry so undoStack is non-empty -> clear() emits (true, true) once
      const rectA = createTestRect("clear-r1", 0);
      const snap0 = StoreSnapshot.empty();
      const snap1 = snap0.maybeClone(
        CaptureUpdateAction.IMMEDIATELY,
        arrayToMap([rectA]) as SceneElementsMap,
        appState,
      );
      history.record(StoreDelta.calculate(snap0, snap1));
      listener.mockClear();

      expect(history.isUndoStackEmpty).toBe(false);
      history.clear();

      expect(history.isUndoStackEmpty).toBe(true);
      expect(history.isRedoStackEmpty).toBe(true);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(
        new HistoryChangedEvent(true, true),
      );

      // Double-clear when now empty must NOT emit again
      listener.mockClear();
      history.clear();
      expect(listener).not.toHaveBeenCalled();

      // Non-empty redoStack alone -> clear() emits (true, true) once
      history.redoStack.push(HistoryDelta.calculate(snap1, snap0));
      expect(history.isUndoStackEmpty).toBe(true);
      expect(history.isRedoStackEmpty).toBe(false);
      history.clear();

      expect(history.isRedoStackEmpty).toBe(true);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(
        new HistoryChangedEvent(true, true),
      );
    });
  });

  describe("History.perform() empty-stack guard & micro-action buffering", () => {
    it("does not trigger onHistoryChangedEmitter when undo() or redo() is called on empty stacks", () => {
      const { history, appState } = createHistorySetup();
      const listener = vi.fn();
      history.onHistoryChangedEmitter.on(listener);

      const emptyMap = new Map() as SceneElementsMap;
      expect(history.undo(emptyMap, appState)).toBeUndefined();
      expect(history.redo(emptyMap, appState)).toBeUndefined();
      expect(listener).not.toHaveBeenCalled();
    });

    it("does not leak micro-actions from earlier invisible iterations when a later entry throws, while preserving corrupted-entry stack movement and single change event", () => {
      const { store, history, appState } = createHistorySetup();
      const rect0 = createTestRect("leak-r1", 0);
      const rect1 = newElementWith(rect0, { x: 50 });

      const map0 = arrayToMap([rect0]) as SceneElementsMap;
      const map1 = arrayToMap([rect1]) as SceneElementsMap;

      const snap0 = StoreSnapshot.empty().maybeClone(
        CaptureUpdateAction.IMMEDIATELY,
        map0,
        appState,
      );
      const snap1 = snap0.maybeClone(
        CaptureUpdateAction.IMMEDIATELY,
        map1,
        appState,
      );
      store.snapshot = snap1;

      const entryInvisible = HistoryDelta.inverse(
        StoreDelta.calculate(snap0, snap1),
      );
      const origApplyTo = entryInvisible.applyTo.bind(entryInvisible);
      vi.spyOn(entryInvisible, "applyTo").mockImplementation(
        (elements, state, snapshot, renderEnv) => {
          const [nextEls, nextState] = origApplyTo(
            elements,
            state,
            snapshot,
            renderEnv,
          );
          // Simulate non-visible step so perform() loops to the next entry
          return [nextEls, nextState, false];
        },
      );

      const corruptedEntry = HistoryDelta.inverse(
        StoreDelta.create(ElementsDelta.empty(), AppStateDelta.empty()),
      );
      vi.spyOn(corruptedEntry.elements, "applyTo").mockImplementation(() => {
        throw new Error("Corrupted entry #2");
      });

      // LIFO stack: entryInvisible is popped first, corruptedEntry second
      history.undoStack.push(corruptedEntry, entryInvisible);

      const scheduleMicroActionSpy = vi.spyOn(store, "scheduleMicroAction");
      const historyChangedListener = vi.fn();
      history.onHistoryChangedEmitter.on(historyChangedListener);

      expect(() => history.undo(map1, appState)).toThrow("Corrupted entry #2");

      // Critical: entry #1's micro-action MUST NOT leak into store!
      expect(scheduleMicroActionSpy).not.toHaveBeenCalled();
      expect(store.hasScheduledActions()).toBe(false);

      // Both popped entries moved to opposite stack so user is never wedged
      expect(history.undoStack).toHaveLength(0);
      expect(history.redoStack).toHaveLength(2);

      // onHistoryChangedEmitter still fired once for the stack change
      expect(historyChangedListener).toHaveBeenCalledTimes(1);
      expect(historyChangedListener).toHaveBeenCalledWith(
        new HistoryChangedEvent(true, false),
      );
    });

    it("flushes buffered micro-actions in exact iteration order when a multi-step perform() succeeds", () => {
      const { store, history, appState } = createHistorySetup();
      const rect0 = createTestRect("ok-r1", 0);
      const rect1 = newElementWith(rect0, { x: 40 });
      const rect2 = newElementWith(rect1, { x: 90 });

      const map0 = arrayToMap([rect0]) as SceneElementsMap;
      const map1 = arrayToMap([rect1]) as SceneElementsMap;
      const map2 = arrayToMap([rect2]) as SceneElementsMap;

      const snap0 = StoreSnapshot.empty().maybeClone(
        CaptureUpdateAction.IMMEDIATELY,
        map0,
        appState,
      );
      const snap1 = snap0.maybeClone(
        CaptureUpdateAction.IMMEDIATELY,
        map1,
        appState,
      );
      const snap2 = snap1.maybeClone(
        CaptureUpdateAction.IMMEDIATELY,
        map2,
        appState,
      );
      store.snapshot = snap2;

      const step1Invisible = HistoryDelta.inverse(
        StoreDelta.calculate(snap1, snap2),
      );
      const origStep1ApplyTo = step1Invisible.applyTo.bind(step1Invisible);
      vi.spyOn(step1Invisible, "applyTo").mockImplementation(
        (elements, state, snapshot, renderEnv) => {
          const [nextEls, nextState] = origStep1ApplyTo(
            elements,
            state,
            snapshot,
            renderEnv,
          );
          return [nextEls, nextState, false];
        },
      );
      const step2Visible = HistoryDelta.inverse(
        StoreDelta.calculate(snap0, snap1),
      );

      // LIFO stack: step1Invisible popped first, step2Visible popped second
      history.undoStack.push(step2Visible, step1Invisible);

      const scheduleMicroActionSpy = vi.spyOn(store, "scheduleMicroAction");
      const historyChangedListener = vi.fn();
      history.onHistoryChangedEmitter.on(historyChangedListener);

      const result = history.undo(map2, appState);
      expect(result).toBeDefined();
      const [nextElements] = result!;
      expect(nextElements.get("ok-r1")?.x).toBe(0);

      // Both micro-actions flushed in exact iteration order (step1 then step2)
      expect(scheduleMicroActionSpy).toHaveBeenCalledTimes(2);
      const firstCall = scheduleMicroActionSpy.mock.calls[0][0];
      const secondCall = scheduleMicroActionSpy.mock.calls[1][0];
      expect(
        "delta" in firstCall &&
          firstCall.delta.elements.updated["ok-r1"]?.inserted.x,
      ).toBe(40);
      expect(
        "delta" in secondCall &&
          secondCall.delta.elements.updated["ok-r1"]?.inserted.x,
      ).toBe(0);

      expect(history.undoStack).toHaveLength(0);
      expect(history.redoStack).toHaveLength(2);
      expect(historyChangedListener).toHaveBeenCalledTimes(1);
      expect(historyChangedListener).toHaveBeenCalledWith(
        new HistoryChangedEvent(true, false),
      );
    });
  });

  describe("useEmitter", () => {
    it("resets immediately to new initialState when emitter changes, unsubscribes old emitter, receives new emitter events, and avoids extra renders when emitter is stable", () => {
      const emitterA = new Emitter<[string]>();
      const emitterB = new Emitter<[string]>();
      const observedValues: string[] = [];
      let renderCount = 0;

      const Harness = ({
        emitter,
        initialState,
      }: {
        emitter: Emitter<[string]>;
        initialState: string;
      }) => {
        renderCount += 1;
        const value = useEmitter(emitter, initialState);
        observedValues.push(value);
        return <div data-testid="emitter-val">{value}</div>;
      };

      const { getByTestId, rerender, unmount } = render(
        <Harness emitter={emitterA} initialState="init-A" />,
      );

      expect(getByTestId("emitter-val").textContent).toBe("init-A");
      expect(renderCount).toBe(1);

      // Re-rendering with the SAME emitter and a different initialState causes zero extra renders
      // and preserves the current value
      rerender(<Harness emitter={emitterA} initialState="ignored-init-A2" />);
      expect(getByTestId("emitter-val").textContent).toBe("init-A");
      expect(renderCount).toBe(2);

      // Trigger event on emitterA
      act(() => {
        emitterA.trigger("event-A1");
      });
      expect(getByTestId("emitter-val").textContent).toBe("event-A1");
      expect(renderCount).toBe(3);

      // Re-rendering with the SAME emitter after an event still causes zero extra renders
      rerender(<Harness emitter={emitterA} initialState="ignored-init-A3" />);
      expect(getByTestId("emitter-val").textContent).toBe("event-A1");
      expect(renderCount).toBe(4);

      // Switch to emitterB: MUST immediately render "init-B" (never stale "event-A1"!)
      observedValues.length = 0;
      rerender(<Harness emitter={emitterB} initialState="init-B" />);
      expect(observedValues[0]).toBe("init-B");
      expect(getByTestId("emitter-val").textContent).toBe("init-B");

      // Old emitterA MUST be unsubscribed and ignored
      expect(emitterA.subscribers).toHaveLength(0);
      expect(emitterB.subscribers).toHaveLength(1);
      act(() => {
        emitterA.trigger("stale-A2");
      });
      expect(getByTestId("emitter-val").textContent).toBe("init-B");

      // New emitterB delivers events cleanly
      act(() => {
        emitterB.trigger("event-B1");
      });
      expect(getByTestId("emitter-val").textContent).toBe("event-B1");

      unmount();
      expect(emitterB.subscribers).toHaveLength(0);
    });
  });
});
