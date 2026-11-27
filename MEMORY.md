# Lab Operational Memory (`MEMORY.md`)

> Branch: `ai-lab/excalidraw-pro` (base: `master` `dabd83c`, fork remote: `github` -> `hezhaoqian1/excalidraw`) Workspace: `D:\oss-labs\excalidraw` Dev Server Port: `16573` (`http://127.0.0.1:16573`) Last Updated: `2026-11-27 22:15 +08:00`

---

## 1. Persistent Subagent Registry (REUSE ONLY — NEVER RECREATE)

| Slot | Agent Type | Role | Persistent `conversationId` | Ownership & Rules |
| --- | --- | --- | --- | --- |
| Slot 1 | `canvas-core-agent` | Core Geometry / Perf / UX Engineer (`EnableWriteTools: true`) | `e419a58a-c985-4add-a6db-739ca8ea8817` | `packages/*/src/*` & `packages/excalidraw/*` production code + scratch scripts. No native test weakening, no `tests/lab/`, no `git commit`. |
| Slot 2 | `geom-test-agent` | Fuzz, Edge & 2,000-Element Benchmark Engineer (`EnableWriteTools: true`) | `58f3f313-04ad-40dc-bb65-8c72b1fe327f` | `packages/*/tests/lab/*` only. No production code edits, no native test edits, no `git commit`. |
| Slot 3 | `reviewer-agent` | Read-Only Red-Team Core Maintainer (`EnableWriteTools: false`) | `4035d08c-c5dc-4b76-ba36-5bf76246414d` | Strictly read-only. Audits + mandatory pre-commit `VERDICT: APPROVE` / `REQUEST_CHANGES` gate. |

---

## 2. Background Infrastructure & Git Policy

- **5-Minute Daemon Heartbeat**: `9079c920-2e04-49fe-9d82-55f8f770f9cb/task-3` (`CronExpression: "*/5 * * * *"`, `IsDaemon: true`).
- **GitHub Fork Push Policy**: After EVERY `git commit`, run `git push github ai-lab/excalidraw-pro`. NEVER force push, NEVER push other branches, NEVER push to `origin` (`excalidraw/excalidraw`).
- **Windows Toolchain Note**: Always use `yarn.cmd` and `.\node_modules\.bin\<tool>.cmd`; chain PowerShell 5.1 commands with `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE };`.

---

## 3. Current Execution State (`22:15 +08:00`)

- **14 Red-Team-Approved Commits Landed & Pushed to `github/ai-lab/excalidraw-pro`** (`0` native `.snap` edits, `tsc` 0 errors across entire monorepo + 93 lab tests).
- **2,000-Sequence + 16,819 `.excalidraw` JSON Round-Trip Fuzzer**: **`1,948 / 2,000` passing** (`0 / 16,819` JSON save/reopen drift, `7/7` focused P0/P1 tests green!). **Only 1 category left**: `52 / 2,000` `[redo-state-mismatch]` (`seed=70106`: `resizeMultipleElements` shrinks labeled diamond narrower than bound text's `minWidth`, then Redo `redrawTextBoundingBox` widens it from `38.75 -> 40.00`).
- **Immediate Sequence**:
  1. Fix `seed=70106` (Commit #15) -> hit **`2,000 / 2,000` (0 failures)** -> commit & push **together with `undoRedoStateMachine.fuzz.test.ts`**.
  2. Launch `:16573` for **real Playwright Undo/Redo + `.excalidraw` export check** (`verify_16573_undo_redo.mjs`), archiving proof screenshots in `lab-verification/screenshots/` + pushing to `github`, AND **real Playwright 2,000-element + Frame drag stutter baseline (`tag="before"`)** (`verify_16573_large_canvas_drag.mjs`) recording `p50`/`p95`/`max` frame times & `.excalidraw` SHA-256 — then immediately tear down `:16573` & Chromium!
  3. Optimize Large-Canvas 2,000-element + Frame drag (`frame.ts`, `dragElements.ts`, `Renderer.ts`/`sizeHelpers.ts`, `snapping.ts`, `renderElement.ts`), verify **byte-for-byte identical `.excalidraw` export** & smooth drag live on `:16573`, committing each green lab suite with its fix.
  4. Priority 2 (`bounds.ts`, `linearElementEditor.ts`, `mutateElement.ts`, `distribute.ts`) + Collab (`reconcile.ts` C1–C6 spec already audited read-only by `reviewer-agent`).
- **New UI Buttons**: **FROZEN**.

---

## 4. Commit Ledger (`ai-lab/excalidraw-pro`, synced to `github`)

- `dabd83c` — upstream `master` base
- `7a6581b` (#1) `ellipse.ts` · `7cd8310` (#2) `triangle.ts` · `38a81bd` (#3) `angle/line/pca/polygon/segment/utils` · `1ef54fb` (#4) baseline + 2k bench · `d8ac85e` (#5) `curve.ts` + `geometry.fuzz`
- `59c0791` (#6) `elbowArrow.ts` · `fbee348` (#7) `history.ts` · `a2a8929` (#8) `delta.ts` (Bench #6 `-41.5%`) · `9696d68` (#9) `store.ts`
- `d572c76` (#10) `binding.ts` + `heading.ts` · `89e44bb` (#11) `actionDeleteSelected.tsx` + `actionProperties.tsx` · `a65102f` (#12) `resizeElements.ts` + `elbowAndBinding.fuzz` (14/14) · `8a80c30` (#13) `delta.ts` + `textElement.ts` · `0037048` (#14) `actionProperties.tsx` + `resizeElements.ts`

---

## 5. Key Institutional Lessons Learned

- **Vitest vs `packages/*/dist` Context Split**: Always run `yarn.cmd rm:build` after `build:packages` before Vitest.
- **HOST RESOURCE POLICY (HARD CONSTRAINT)**: ALWAYS pass `--minWorkers=1 --maxWorkers=2` (Director) or `--minWorkers=1 --maxWorkers=1` (single-file) to Vitest; strictly **1 heavy process at a time**; immediately shut down `:16573` dev server & Chromium after verification.
- **Prettier & `@types/jest`**: Format edited `.md` docs with `.\node_modules\.bin\prettier.cmd --write <files>`; strictly use 1-arg `expect(val)` in Vitest files.
- **`AGENTS.md` Strict Rules**: Use `app.ownerWindow`/`app.ownerDocument` (or mounted node's `ownerDocument`/`defaultView`) for DOM APIs; prefer `Merge<Base, Overrides>`.
