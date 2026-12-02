import { useEffect, useRef, useState } from "react";

import type { Emitter } from "@excalidraw/common";

export const useEmitter = <TEvent extends unknown>(
  emitter: Emitter<[TEvent]>,
  initialState: TEvent,
) => {
  const initialStateRef = useRef(initialState);
  initialStateRef.current = initialState;

  const [state, setState] = useState<{
    emitter: Emitter<[TEvent]>;
    event: TEvent;
  }>(() => ({
    emitter,
    event: initialState,
  }));

  useEffect(() => {
    let active = true;
    setState((prev) =>
      prev.emitter === emitter
        ? prev
        : { emitter, event: initialStateRef.current },
    );

    const unsubscribe = emitter.on((event) => {
      if (!active) {
        return;
      }
      setState((prev) =>
        prev.emitter === emitter && Object.is(prev.event, event)
          ? prev
          : { emitter, event },
      );
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [emitter]);

  return state.emitter === emitter ? state.event : initialState;
};
