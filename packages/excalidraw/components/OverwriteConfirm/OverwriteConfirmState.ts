import { atom, editorJotaiStore } from "../../editor-jotai";

import type React from "react";

export type OverwriteConfirmState =
  | {
      active: true;
      title: string;
      description: React.ReactNode;
      actionLabel: string;
      color: "danger" | "warning";

      onClose: () => void;
      onConfirm: () => void;
      onReject: () => void;
    }
  | { active: false };

export const overwriteConfirmStateAtom = atom<OverwriteConfirmState>({
  active: false,
});

export async function openConfirmModal({
  title,
  description,
  actionLabel,
  color,
}: {
  title: string;
  description: React.ReactNode;
  actionLabel: string;
  color: "danger" | "warning";
}) {
  const prevState = editorJotaiStore.get(overwriteConfirmStateAtom);
  if (prevState.active) {
    prevState.onClose();
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const settle = (result: boolean) => {
      if (settled) {
        return;
      }
      settled = true;
      if (editorJotaiStore.get(overwriteConfirmStateAtom) === nextState) {
        editorJotaiStore.set(overwriteConfirmStateAtom, { active: false });
      }
      resolve(result);
    };

    const nextState: OverwriteConfirmState = {
      active: true,
      onConfirm: () => settle(true),
      onClose: () => settle(false),
      onReject: () => settle(false),
      title,
      description,
      actionLabel,
      color,
    };

    editorJotaiStore.set(overwriteConfirmStateAtom, nextState);
  });
}
