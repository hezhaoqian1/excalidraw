# Lab Operational Memory (`MEMORY.md`)

> Branch: `ai-lab/excalidraw-pro` (base: `master` `dabd83c`) Workspace: `D:\oss-labs\excalidraw` Dev Server Port: `16573` (`http://127.0.0.1:16573`) Last Updated: `2026-11-27 12:57 +08:00`

---

## 1. Persistent Subagent Registry (REUSE ONLY — NEVER RECREATE)

| Slot | Agent Type | Role | Persistent `conversationId` | Ownership & Rules |
| --- | --- | --- | --- | --- |
| Slot 1 | `canvas-core-agent` | Core Geometry / Perf / UX Engineer (`EnableWriteTools: true`) | `e419a58a-c985-4add-a6db-739ca8ea8817` | `packages/*/src/*` & `packages/excalidraw/*` production code only. No native test weakening, no `tests/lab/`, no `git commit`. |
| Slot 2 | `geom-test-agent` | Fuzz, Edge & 2,000-Element Benchmark Engineer (`EnableWriteTools: true`) | `58f3f313-04ad-40dc-bb65-8c72b1fe327f` | `packages/*/tests/lab/*` only. No production code edits, no native test edits, no `git commit`. |
| Slot 3 | `reviewer-agent` | Read-Only Red-Team Core Maintainer (`EnableWriteTools: false`) | `4035d08c-c5dc-4b76-ba36-5bf76246414d` | Strictly read-only. Audits + mandatory pre-commit `VERDICT: APPROVE` / `REQUEST_CHANGES` gate. |

---

## 2. Background Infrastructure

- **5-Minute Daemon Heartbeat**: `9079c920-2e04-49fe-9d82-55f8f770f9cb/task-3` (`CronExpression: "*/5 * * * *"`, `IsDaemon: true`).
- **Windows Toolchain Note**: PowerShell blocks `.ps1` shims (`yarn.ps1`, `pnpm.ps1`); always run `yarn.cmd` (or `.\node_modules\.bin\<tool>.cmd`). To format specific files with Prettier without scanning the whole repo, run `.\node_modules\.bin\prettier.cmd --write <files>`.

---

## 3. Current Execution State

- **Round 0**: Complete. Native baseline 100% green (`155` files, `2,731` passed tests, `tsc` 0 errors, `eslint --max-warnings=0` 0 warnings, `prettier` 0 diffs, `build:packages` PASS `159.67s`).
- **Human Director Decision (16:27 +08:00 — Snapshot Contract & Priority Reorder)**:
  - **Snapshot Contract**: Existing snapshots are user-visible contracts — NEVER churn snapshots with normal-path precision/discretization tweaks! Pull out any snapshot-shifting precision change as a deferred evaluation item. Split PR-1A into small zero-snapshot-impact per-function commits (`ellipse.ts`, `triangle.ts`, `angle/line/pca/polygon/segment/utils`, `curve.ts` only if zero snapshot drift).
  - **Strict Priority Order (New UI Buttons FROZEN)**:
    1. **Undo/Redo & Arrow Binding Data Corruption** (PR-1C: `elbowArrow.ts` shallow-copy Undo corruption + double-splice + A\*, `resizeElements.ts` missing `endBinding` unbind + zero-dim `NaN`, `binding.ts`, `heading.ts`, `delta.ts` + `binding.ts:1650`).
    2. **Rotated Collision & Bounding Boxes** (PR-1B: `bounds.ts:1748` double-rotation, `bounds.ts:1240` + `linearElementEditor.ts:2188`, `bounds.ts:1058` arrowhead `NaN`, `mutateElement.ts`).
    3. **Redraw & Large-Canvas Performance** (Wave 2: `renderElement.ts`, `Renderer.ts`, `frame.ts`, `utils.ts`, `snapping.ts`).
  - **Depth + RAM Policy**: Go deep on thorough audits/fuzzing/design comparison; keep strict RAM lock (1 heavy process at a time, Vitest `--minWorkers=1 --maxWorkers=2`).
- **Round 1 Active Dispatches**:
  - `canvas-core-agent` (`e419a58a-...`): PR-1A (`@excalidraw/math`, 9 files edited, +709/-266) finishing targeted `--maxWorkers=1` check.
  - `geom-test-agent` (`58f3f313-...`): `packages/excalidraw/tests/lab/largeCanvas.perf.test.ts` created + finishing `packages/math/tests/lab/geometry.fuzz.test.ts`.
  - `reviewer-agent` (`4035d08c-...`): Finishing PR-1C contract checklist, then immediately reviewing PR-1A diff.

---

## 4. Commit Ledger (`ai-lab/excalidraw-pro`)

- `dabd83c` — upstream `master` base
- `7a6581b` — `fix(math): guard zero-axis and non-finite inputs in ellipse geometry` (`+328/-98`, red-team `APPROVE`, 0 snapshot diffs)
- `7cd8310` — `fix(math): reject degenerate and collinear triangles in triangleIncludesPoint` (`+34/-4`, red-team `APPROVE`, 0 snapshot diffs)
- `38a81bd` — `fix(math): harden angle, line, pca, polygon, segment, and utils edge cases` (`+93/-18`, red-team `APPROVE`, 0 snapshot diffs)
- _(Commit #4 lab baseline + 2,000-element perf benchmark landing now; Commit #5 `curve.ts` + `geometry.fuzz.test.ts` awaiting `reviewer-agent` delta `APPROVE`.)_

---

## 5. Key Institutional Lessons Learned

- **Vitest vs `packages/*/dist` Context Split**: After running `yarn.cmd build:packages` or `yarn.cmd build:*`, ALWAYS run `yarn.cmd rm:build` before running Vitest! Otherwise `packages/excalidraw/components/Sidebar/siderbar.test.helpers.tsx` (`import { Excalidraw } from "../.."`) resolves to `packages/excalidraw/dist/` while `DefaultSidebar.test.tsx` imports source `../index`, splitting React Contexts (`useTunnels` / `useUIAppState` become `null`).
- **HOST RESOURCE POLICY (CRITICAL — 2026-11-27 13:06)**: Host runs 10 projects (~93% RAM, 100% CPU). ALWAYS run Vitest with `--minWorkers=1 --maxWorkers=2` (`--minWorkers=1 --maxWorkers=1` for single-file targeted checks — Vitest v3.0.6 Tinypool requires `--minWorkers=1` whenever `--maxWorkers=1`!); strictly **1 heavy task at a time** across the entire workspace (Director serializes full Vitest / `tsc` / `eslint` / `build` / benchmarks); kill dev server `:16573` & browser immediately after use; keep benchmark iterations lean.
- `yarn.cmd test:other` runs Prettier over ALL `**/*.md` files (including root `BASELINE.md`, `ROADMAP.md`, `MEMORY.md`, `DECISIONS.md`, `HOURLY_BRIEF.md`), so always run `.\node_modules\.bin\prettier.cmd --write <md files>` before committing.
- `AGENTS.md` strict rules: never use global `window`/`document` in new/edited DOM code (use `app.ownerWindow`/`app.ownerDocument` or mounted node's `ownerDocument`/`defaultView`); prefer `Merge<Base, Overrides>` from `@excalidraw/common/utility-types` over `Omit<Base, keyof Overrides> & Overrides`.
