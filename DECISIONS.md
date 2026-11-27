# Architecture & Human Decisions Log (`DECISIONS.md`)

This file records all architectural decisions, constraints, and hourly human guidance for the `ai-lab/excalidraw-pro` evolution lab. Every decision recorded here is synchronized to all 3 persistent subagents (`canvas-core-agent`, `geom-test-agent`, `reviewer-agent`).

---

## Initial Charter (Round 0 — 2026-11-27 12:23)

- **Branch isolation**: All work lives strictly on `ai-lab/excalidraw-pro` branched from `master` (`dabd83c`). Original `master` must never be modified.
- **Dev server port**: Fixed to `16573` (`http://127.0.0.1:16573`) for live interactive drawing verification and screenshots.
- **Quality gates (non-negotiable)**:
  1. Zero weakening/deletion/skipping of native tests; zero `any`, `@ts-ignore`, `@ts-expect-error`, `eslint-disable`.
  2. Strict monorepo layering (`@excalidraw/math` -> `@excalidraw/common` -> `@excalidraw/element` -> `@excalidraw/excalidraw`) and 100% `.excalidraw` backward compatibility.
  3. `AGENTS.md` compliance: `app.ownerDocument` / `app.ownerWindow` (or mounted node's `ownerDocument`/`defaultView`) for new DOM/browser APIs; `Merge<Base, Overrides>` over `Omit<...> & ...`.
  4. Every commit must pass full native test + lab test + typecheck + lint + prettier checks AND receive an explicit `VERDICT: APPROVE` from read-only `reviewer-agent`.
- **Windows shell rule**: PowerShell execution policy blocks `.ps1` shims (`yarn.ps1`, `pnpm.ps1`); all automation commands MUST use `yarn.cmd`.
- **Execution order**:
  - Wave 1: P0 geometry/math/bounds/resize/binding/mutateElement/elbowArrow correctness & crash/NaN elimination.
  - Wave 2: Viewport culling correctness + 2,000+ element performance optimizations (quantified by before/after benchmarks).
  - Wave 3: Serialization (`restore.ts`), SVG/Canvas export (`export.ts`, `staticSvgScene.ts`), and Undo/Redo round-trip stability.
  - Wave 4: High-value minimalist UX evolution verified live on `http://127.0.0.1:16573`.

---

## Hourly Human Decisions

### [2026-11-27 13:06 +08:00] Resource Governance & Low-Concurrency Operations Policy (MANDATORY)

Host machine is running 10 concurrent projects (~93% committed RAM, 100% CPU). Task goals remain unchanged, and all agents MUST strictly enforce these operational constraints for the entire session:

1. **Test / Build Concurrency Cap**:
   - Every Vitest invocation MUST include `--maxWorkers=2` (and `--maxWorkers=1` for targeted single-file subagent runs).
   - Never run more than ONE `tsc` or ONE `eslint` process at a time in this workspace.
2. **Single Heavy-Task Queue (Project-Wide Lock)**:
   - At most **1** heavy task (full test suite, benchmark, `build:packages`, `tsc`, or `eslint`) may run at any instant in `D:\oss-labs\excalidraw`.
   - Subagents MUST NOT launch full test suites, `tsc`, `eslint`, or `build` concurrently; queue with the Director (main thread) so the Director serializes heavy verification steps.
3. **Ephemeral Servers / Browsers & Lean Benchmarks**:
   - Immediately shut down dev servers (`:16573`), watch processes, and Playwright/browser instances as soon as verification finishes; never leave idle daemons open.
   - Start benchmarks with compact parameters (fewer iterations / lower memory footprint) before scaling up.
4. **Broadcast**: Synchronized to all 3 persistent subagents (`canvas-core-agent`, `geom-test-agent`, `reviewer-agent`) via `send_message`.

### [2026-11-27 13:22 +08:00] Hour-1 Architect Inspection & Priority Direction

1. **Compatibility Iron Law**: 100% backward compatibility for both `.excalidraw` scene files and exported SVG output.
2. **Hour-1 Concentrated Strike Focus**: Prioritize **Rotated Element Collision / Bounds & Alignment Snapping Precision + Elbow Arrow Routing + Large-Canvas Viewport Culling & Drag Smoothness** (landing PR-1A `@excalidraw/math` -> PR-1B rotated bounds/overlap/`mutateElement` -> PR-1C elbow arrow/binding/zero-dim resize -> Wave 2 culling/offset-rect/snapping perf cleanly through the red-team gate).
3. **Mandatory Real-Browser E2E Verification (`:16573`)**: After landing core interaction/geometry commits this hour, start dev server explicitly on `http://127.0.0.1:16573`, drive real Chromium to draw shapes, connect arrows/elbow arrows, rotate & resize, undo/redo, capture verification screenshots, verify zero Console errors, and immediately shut down the dev server & browser afterwards (honoring the Resource Governance Policy).
4. **Broadcast**: Synchronized to `canvas-core-agent`, `geom-test-agent`, and `reviewer-agent`.

### [2026-11-27 13:56 +08:00 & 14:36 +08:00 — Applied 16:00 Post-429 Reset] Anti-Fluff Spot-Check & Hour-2 Architect Inspection

_(Note: Account hit a 2h0m `RESOURCE_EXHAUSTED (429)` window from `13:57` to `15:59 +08:00`; all 3 persistent subagents are revived via their original `conversationId`s.)_

1. **Feature Freeze on New UI Buttons**: Pause adding any new UI buttons/chrome (Wave 4 UX deferred) until all critical geometry/arrow/Undo/redraw defects are reproduced by tests, fixed, red-team `APPROVE`d, and verified in real Chromium.
2. **Mandatory Red-Team Fix Batch (>=3 Real Defects + Repro Tests)**:
   - Rotated coordinate transform drift (`bounds.ts:1748` double rotation `2*angle`, `bounds.ts:1240` rotated arrow bound-text world-vs-local mixing, `linearElementEditor.ts:2209` vertical arrow quadrant failure).
   - `NaN`/`Infinity` coordinate pollution (`packages/math/src/*` PR-1A, `resizeElements.ts:1366` zero-dim multi-resize, `bounds.ts:1058` zero-length arrowhead, `actionDistribute.tsx:74` missing `predicate` `0/0`).
   - Undo/Redo & bound-arrow desync (`elbowArrow.ts:124,157,176,220` shallow-copy in-place mutation of `fixedSegments` corrupting Undo snapshots, `resizeElements.ts:967` missing `unbindBindingElement(..., "end")`, `binding.ts:2369`/`1851`, `binding.ts:1650` $O(K\cdot N)$ Undo redraw).
   - Meaningless full-canvas / offscreen redraws (`renderElement.ts:746-756` `containingFrameOpacity` cache bust, `Renderer.ts:312-359` rebuilding `RenderableElementsMap` every pan/zoom frame, `frame.ts:83` missing AABB early-out, `snapping.ts` 7,788+ gap O(N^2) scan).
3. **100% `.excalidraw` & SVG Export Backward Compatibility + Live `:16573` Browser Verification**:
   - After landing core fixes through the red-team gate, launch ephemeral dev server on `http://127.0.0.1:16573`, drive real Chromium to draw shapes, connect arrows/elbow arrows, rotate/resize, undo/redo, capture screenshots verifying zero Console errors, and immediately tear down server & browser per Resource Policy.
4. **Broadcast**: Synchronized to `canvas-core-agent`, `geom-test-agent`, and `reviewer-agent`.

### [2026-11-27 16:27 +08:00] Human Director Decision — Snapshot Contract, Atomic PR-1A Splits & Strict Priority Order

1. **Snapshot Contract Iron Law**: Existing snapshot tests represent user-visible rendering contracts and MUST NOT be churned by normal-path precision/discretization tweaks.
   - Split PR-1A into small, zero-snapshot-impact commits (**one commit per function/module**: `ellipse.ts`, `triangle.ts`, `angle/line/pca/polygon/segment/utils`, and `curve.ts` ONLY if zero snapshot impact).
   - Any normal-path precision/discretization change that alters existing snapshots is pulled out immediately and tracked separately as a deferred evaluation item in `ROADMAP.md` — never blocking commits.
2. **Immediate Milestone**: Break the 0-commit drought immediately by landing Commit #1 (`ellipse.ts`) and cascading clean per-function commits through the red-team gate.
3. **Strict Priority Order (UI Buttons Remain Frozen)**:
   - **P1 — Undo/Redo & Arrow Binding Data Corruption**: `elbowArrow.ts` shallow-copy in-place mutation of `fixedSegments` corrupting Undo snapshots + double-splice + A\* deadlock/overflow; `resizeElements.ts` missing `unbindBindingElement(..., "end")` + zero-dim `NaN`; `binding.ts` coord `0` / `distance === 0` / dangling refs; `heading.ts` diamond invariants; `delta.ts` + `binding.ts:1650` Undo redraw.
   - **P2 — Rotated Element Collision & Bounding Boxes**: `bounds.ts:1748` double-rotation `2 * element.angle`, `bounds.ts:1240` + `linearElementEditor.ts:2188` rotated arrow bound-text & vertical arrow quadrant bug, `bounds.ts:1058` zero-length arrowhead `NaN`, `mutateElement.ts` `points[0]` & `ShapeCache`.
   - **P3 — Redraw & Large-Canvas Performance**: `renderElement.ts` `containingFrameOpacity` cache bust + `startArrowhead` + `ownerDocument`, `Renderer.ts` decoupled `RenderableElementsMap` + hoisted culling, `frame.ts` AABB early-out, `utils.ts` 200->4 offset curves, `snapping.ts` sweep-line & binary search.
   - **New UI Buttons**: Strictly frozen.
4. **Depth & Resource Balance**: Go deep on line-by-line red-team reviews, parallel code archaeology, alternative design comparison, and thorough fuzzing; maintain the single hard host-RAM rule (at most **1** heavy process at a time, Vitest `--minWorkers=1 --maxWorkers=2`).
5. **Broadcast**: Synchronized to `canvas-core-agent`, `geom-test-agent`, and `reviewer-agent`.
