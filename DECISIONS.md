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

### [2026-11-27 16:57 +08:00] Human Director Decision — 2,000+ Sequence Undo/Redo Fuzzer with Auto-Shrinker First, Then 1 Commit Per Bug + Live `:16573` Verification

1. **Test-First Undo/Redo State-Machine Fuzzer (Before Fixing the 7 Undo/History/Binding Bugs)**:
   - Build a deterministic property-based fuzzer (`packages/excalidraw/tests/lab/undoRedoStateMachine.fuzz.test.ts`) running **2,000+ random operation sequences** (create shapes, bind simple & elbow arrows, move, resize, rotate, delete, group/ungroup, edit text, switch arrow type, move/release/clear `fixedSegments`).
   - Record deep-cloned immutable snapshots at every step; Undo all -> assert exact match with `S0`; Redo all -> assert exact match with `Sk`; assert bidirectional binding integrity, zero `NaN`/`Infinity`, and zero mutation of frozen snapshots.
   - Include an automatic **delta-debugging (`ddmin`) shrinker** so any failure automatically shrinks to the shortest reproducible operation sequence.
2. **One Atomic Commit Per Bug (Zero Snapshot Churn)**:
   - Drive fixes for each of the Undo/History/Binding bugs (`elbowArrow.ts`, `history.ts` live aliasing, `delta.ts` `applyTo` in-place neighbor mutation, `history.ts` `finally` push, `store.ts` `clear()`, `binding.ts`/`resizeElements.ts`, `actionDeleteSelected`/`actionProperties`, and `Delta.merge`/`squash` analysis) one surgical commit per bug, verifying fuzzer failures drop to `0 / 2,000+`.
3. **Mandatory Live Chromium Verification on `http://127.0.0.1:16573`**:
   - Right after this Undo/History/Binding batch lands, start ephemeral dev server on port `16573`, draw connected diagrams with arrows in a real browser, repeatedly Undo/Redo, verify zero anomalies & zero Console errors, capture proof screenshots, and immediately shut down server & browser.
4. **Full Depth + Host RAM Discipline**: Spare no analytical rigor; keep heavy processes serialized (1 at a time, Vitest `--minWorkers=1 --maxWorkers=2`).
5. **Broadcast**: Synchronized to `canvas-core-agent`, `geom-test-agent`, and `reviewer-agent`.

### [2026-11-27 17:27 +08:00] Human Director Decision — Per-Step `.excalidraw` JSON Round-Trip in Fuzzer, Auto-Push to `github` Fork, Collab Undo Read-Only Research & `HOURLY_BRIEF.md` Refresh

1. **Upgrade Undo/Redo Fuzzer with `.excalidraw` Save/Reopen Round-Trip Oracle**:
   - After **every single op step**, AND after **Full Undo**, AND after **Full Redo**, export the scene via `.excalidraw` JSON (`serializeAsJSON`) and re-import (`restore` / `restoreElements(..., { repairBindings: true })`), asserting 100% equivalence with pre-export live state (catching polluted undo/binding state that only manifests on save -> close -> reopen).
2. **One Atomic Commit Per Shrunk Bug + Live `:16573` Verification**:
   - Lock baseline failures from the upgraded 2,000-sequence fuzzer + `ddmin` shrinker, fix one bug per atomic red-team-approved commit, then immediately run live real-Chromium verification on `http://127.0.0.1:16573` (draw connected shapes & arrows, move/rotate/delete/undo/redo, zero Console errors, screenshots, immediate teardown).
3. **GitHub Fork Push Policy (MANDATORY AFTER EVERY COMMIT)**:
   - Remote `github` points to `https://github.com/hezhaoqian1/excalidraw.git` (fork).
   - After every `git commit`, run `git push github ai-lab/excalidraw-pro`.
   - **STRICTLY FORBIDDEN**: never force-push (`--force` / `--force-with-lease`), never push to any other branch, and NEVER push anything to `origin` (`excalidraw/excalidraw`).
4. **Multiplayer Collaboration + Independent Undo/Redo (Read-Only Research First)**:
   - `reviewer-agent` conducts a read-only archaeology & risk assessment of concurrent 2-peer collaboration + independent Undo/Redo (`reconcile.ts`, `delta.ts` `resolveConflicts`, `store.ts`, `history.ts`, `excalidraw-app/collab/`) before any implementation.
5. **`HOURLY_BRIEF.md` Refresh & Subagent Sync**:
   - Refresh `HOURLY_BRIEF.md` (<= 120 lines), `MEMORY.md`, and `BASELINE.md`, and broadcast all decisions to `canvas-core-agent`, `geom-test-agent`, and `reviewer-agent`.

### [2026-11-27 17:57 +08:00] Hour-3 Architect Inspection & Next-Hour Strike Plan

1. **100% `.excalidraw` & SVG Export Backward Compatibility**: Locked via per-step + post-Undo + post-Redo `.excalidraw` JSON export->re-import round-trip oracle (`16,837` round-trips across 2,000 sequences) and zero native `.snap` churn.
2. **Next-Hour Concentrated Strike Plan (Aligned with 16:57 & 17:27 Human Directives)**:
   - Finish atomic Priority 1 Undo/History/Binding Commits **#7–#12** (`history.ts`, `delta.ts`, `store.ts`, `binding.ts`+`heading.ts`, `resizeElements.ts`, `actionDeleteSelected.tsx`+`actionProperties.tsx`), pushing every commit to `github/ai-lab/excalidraw-pro`, until the 2,000-sequence + JSON round-trip fuzzer hits **`2,000 / 2,000` (0 failures)**.
   - Immediately launch ephemeral `http://127.0.0.1:16573` and drive real Playwright Chromium (`verify_16573_undo_redo.mjs`) to draw connected shapes & simple/elbow arrows, bind text, move/rotate/resize/delete, full Undo/Redo, verify **0 Console errors** & pixel-exact Redo screenshots, then immediately tear down server & browser.
   - Immediately strike **Priority 2 (Rotated Element Collision, Bounds, `mutateElement`, Distribute)** and **Priority 3 (2,000-Element Viewport Culling, Frame Overlap, Snapping & Drag Perf)** with before/after benchmark proof.
3. **Broadcast**: Synchronized to `canvas-core-agent`, `geom-test-agent`, and `reviewer-agent`.

### [2026-11-27 21:15 +08:00] Human Director Decision — Drive Fuzzer to `2,000/2,000` by User Impact, Commit Lab Suites Promptly & Archive `:16573` Screenshots + `.excalidraw` Export Check in Repo

1. **User-Impact Ordering to `2,000 / 2,000`**:
   - Order remaining Priority 1 fixes by highest real-user encounter frequency: arrows bound to shapes + Undo, containers with bound text + move + Undo, delete + Redo -> land `binding.ts`+`heading.ts` (Commit #10), then `actionDeleteSelected.tsx`+`actionProperties.tsx` (Commit #11, eliminating ~351+ delete/redo/binding/arrow-type failures!), then `resizeElements.ts` (Commit #12, eliminating the final 5 zero-dim `NaN` failures) to reach **`2,000 / 2,000` (0 failures)**.
2. **Commit Lab Test Suites Promptly**:
   - Do not leave reviewed lab test suites sitting uncommitted: commit `undoRedoStateMachine.fuzz.test.ts` + `elbowAndBinding.fuzz.test.ts` immediately once Priority 1 hits `2,000 / 2,000` green, and commit each remaining Priority 2/3 lab suite right alongside its corresponding green fix so every commit keeps the entire test suite 100% green with zero lingering untracked suites.
3. **Live `:16573` Playwright Verification + Repo-Archived Screenshots + `.excalidraw` Export Check**:
   - Immediately after fuzzer hits `2,000 / 2,000`, launch `http://127.0.0.1:16573`, drive real Playwright Chromium (shapes, simple & elbow arrows, bound text, move/rotate/resize/delete, full Undo -> full Redo), verify **both** visual canvas equivalence (`s4 === s2`) **and** exported `.excalidraw` JSON equivalence, **0 Console errors**, and archive proof screenshots directly inside the repo (`lab-verification/screenshots/`) committed & pushed to `github/ai-lab/excalidraw-pro`. Shut down server & browser immediately afterward.
4. **Multiplayer Collaboration (`reconcile.ts`)**:
   - Continue deep read-only archaeology & safe-fix design on `reconcile.ts` / concurrent 2-peer Undo via `reviewer-agent` before modifying any collab production code.
5. **GitHub Auto-Push**: Keep running `git push github ai-lab/excalidraw-pro` after every single commit.
6. **Broadcast**: Synchronized to `canvas-core-agent`, `geom-test-agent`, and `reviewer-agent`.

### [2026-11-27 21:45 +08:00] Human Director Decision — Bundle Green Lab Tests Per Fix & Prioritize Live `:16573` 2,000-Element Frame-Drag Stutter Reproduction + Optimization Next

1. **Bundle Green Lab Tests With Each Fix Commit**:
   - Do not accumulate uncommitted lab suites or doc changes: commit `elbowAndBinding.fuzz.test.ts` (14/14 green) with Commit #12 (`resizeElements.ts`), commit `undoRedoStateMachine.fuzz.test.ts` (`2,000 / 2,000`) immediately upon hitting `2,000 / 2,000`, and commit each remaining lab test suite directly alongside its corresponding fix commit.
2. **Next Major Priority Immediately After `2,000 / 2,000` + `:16573` Undo/Redo Verification — Large-Canvas (2,000-Element + Frame) Drag Stutter (`440 ms` Frame Overlap Bottleneck)**:
   - **Step 1 (Real-Browser Stutter Reproduction FIRST)**: Launch `http://127.0.0.1:16573` with a 2,000-element scene containing frames, run real Playwright pointer drags measuring actual Chromium frame times / dropped frames / long tasks to confirm the bottleneck live BEFORE optimizing.
   - **Step 2 (Optimize With 100% Export Equivalence)**: Optimize `frame.ts` (`elementOverlapsWithFrame` / `isElementIntersectingFrame` inclusive AABB early-out, `groupByFrameLikes`, `filterElementsEligibleAsFrameChildren`), `Renderer.ts` / `sizeHelpers.ts`, `dragElements.ts`, `snapping.ts`, and `renderElement.ts` while keeping exported `.excalidraw` & SVG output 100% identical and zero native `.snap` churn.
   - **Step 3 (Before/After Proof)**: Re-measure both live Chromium drag FPS/frame times on `:16573` and `largeCanvas.perf.test.ts` (shutting down `:16573` & Chromium immediately after each run per Host RAM Policy).
3. **GitHub Auto-Push**: Continue `git push github ai-lab/excalidraw-pro` after every commit.
4. **Broadcast**: Synchronized to `canvas-core-agent`, `geom-test-agent`, and `reviewer-agent`.

### [2026-11-27 22:15 +08:00] Human Director Check-In — Refresh `HOURLY_BRIEF.md`, Lock Frame-Drag Per-Frame Metrics (`p50`/`p95`/`max`) & Byte-for-Byte `.excalidraw` Export Invariance

1. **Refresh `HOURLY_BRIEF.md` & Track Remaining Fuzzer Failures Explicitly**:
   - Updated `HOURLY_BRIEF.md` through Commit #14 (`0037048`) with exact per-category breakdown (`1,948 / 2,000` passing, **only 1 category left: `52 / 2,000` `[redo-state-mismatch]` `seed=70106`**, `0 / 16,819` `.excalidraw` JSON drift).
2. **Commit Green Lab Suites With Their Fixes**:
   - `elbowAndBinding.fuzz.test.ts` (14/14 green) already merged in Commit #12 (`a65102f`); `undoRedoStateMachine.fuzz.test.ts` merges right alongside the `seed=70106` fix (`2,000 / 2,000`); remaining 4 Priority 2/3 lab suites merge with their fixes.
3. **Large-Canvas Frame-Drag Reproduction & Optimization Contract**:
   - Reproduce live on `http://127.0.0.1:16573` FIRST and record per-frame drag duration distribution (**`p50`, `p95`, `max` frame time**), optimize, and re-measure on the **exact same deterministic 2,000-element + Frame scene**.
   - Exported `.excalidraw` JSON MUST be **byte-for-byte identical** before vs after optimization (`SHA-256` equality).
4. **GitHub Auto-Push**: Continue `git push github ai-lab/excalidraw-pro` after every commit.
5. **Broadcast**: Synchronized to `canvas-core-agent`, `geom-test-agent`, and `reviewer-agent`.

### [2026-11-27 23:15 +08:00] Human Director Decision — Anti-Overfitting 4,000-Sequence Fresh-Seed Gate & Explicit Merge Plan for Remaining Lab Suites

1. **Anti-Overfitting 2× Fresh-Seed Verification Gate (Before Playwright `:16573`)**:
   - After Commit #17 hits **`2,000 / 2,000`** on the primary seed range (`70001..72000`), run a **brand-new unseen seed batch at 2× scale (`4,000` unseen sequences)** to prove fixes generalize with zero overfitting before starting `:16573` Playwright verification & screenshots.
2. **Explicit Merge Timing for Uncommitted Lab Suites**:
   - Document in `HOURLY_BRIEF.md` the exact commit/phase each of the 5 currently uncommitted lab suites will merge with (every suite merges the moment its target fix lands green).
3. **GitHub Auto-Push**: Continue `git push github ai-lab/excalidraw-pro` after every commit.
4. **Broadcast**: Synchronized to `canvas-core-agent`, `geom-test-agent`, and `reviewer-agent`.

## 2026-11-28 02:42 — Dual-Gate Commit #17 Rule & 4,000 Unseen-Seed Verification

1. **Commit #17 Dual-Gate Rule (Human Director)**: Commit #17 (`delta.ts` + `elbowArrow.ts` + `actionProperties.tsx` + bundled `undoRedoStateMachine.fuzz.test.ts`) merges and pushes to `github/ai-lab/excalidraw-pro` ONLY after BOTH the `2,000/2,000` baseline fuzzer AND the `4,000/4,000` unseen-seed (`LAB_FUZZ_SEED_BASE=900001`, `LAB_FUZZ_COUNT=4000`) gate pass with zero failures and zero `.snap` diffs.
2. **Unseen-Seed Discovery Policy**: If the `4,000` unseen-seed run exposes any new failure category, hold Commit #17, document exact counts & `ddmin` minimal repros in `HOURLY_BRIEF.md`, fix each root cause cleanly, and re-pass both gates before committing.
3. **Post-#17 Immediate Target**: Ephemeral `http://127.0.0.1:16573` Playwright live Undo/Redo verification & archived screenshots in `lab-verification/screenshots/`, plus 2,000-element Frame-drag stutter `before` baseline.

## 2026-11-28 03:12 — Small-Step Merge Policy (Never Hold Approved Zero-Regression Commits)

1. **Merge #17 Immediately Once Verified (Human Director)**: Never let a red-team-approved, zero-native-regression, `2,000/2,000`-green commit pile up in the working tree while chasing tail unseen-seed edge cases; land #17 cleanly, push to `github/ai-lab/excalidraw-pro`, and isolate any remaining unseen-seed tail into a small follow-up commit until `4,000/4,000` hits 100%, then immediately proceed to `:16573` Playwright verification + screenshots, then Frame drag optimization.

## 2026-11-28 04:13–05:13 — Undo/Redo Closure, Profile-First 60fps Large-Canvas Target & Strict Red-Team Spot-Check

1. **Undo/Redo Track Officially Closed**: `6,000 / 6,000` sequences (`2,000` baseline + `4,000` unseen seeds, `50,005 / 50,005` `.excalidraw` JSON round-trips 0 drift) + live `http://127.0.0.1:16573` Chromium `20 / 20` PASS with pixel-exact canvas hashes & archived screenshots in `lab-verification/screenshots/`.
2. **Profile-First 60fps Large-Canvas Drag Target**: Before further optimization, run Chrome DevTools Protocol (`Profiler`) CPU profiling on the exact `2,000`-element / `4`-Frame scene on `:16573` to decompose the `26.29 ms` p95 / `52.24 ms` max 40-element group drag frame across **Frame membership**, **Snapping**, **Rendering**, and **Drag/Bound-Arrow updates**. Target: **p95 ≤ 16 ms (locked 60fps), max ≤ 33 ms**, with **100% byte-for-byte identical `.excalidraw` export** (SHA-256 `6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc`) and 100% SVG backward compatibility.
3. **Strict Red-Team Spot-Check & Frozen UI Chrome**: Keep new UI buttons strictly paused; require `reviewer-agent` to flag `>= 3` concrete real production defects (with exact `file:line`) across `NaN`/`Infinity` coordinate pollution, rotated transform drift/clipping, and pointless full-canvas/offscreen redraws, bundle the remaining 4 lab suites with their exact fixes (`#21`–`#25`), pass red-team `APPROVE` + live `:16573` verification, and push every commit to `github/ai-lab/excalidraw-pro` (never force-push, never bypass git hooks, never push to upstream `origin`).
4. **Broadcast**: Synchronized to `canvas-core-agent`, `geom-test-agent`, and `reviewer-agent`.

## 2026-11-28 18:38 — 15-Minute Silent Heartbeat & Ephemeral `DeepCoder`/`DeepInvestigator` Workflow

1. **15-Minute Silent Heartbeat**: Replaced the 5-minute cron with a 15-minute cron (`*/15 * * * *`). When nothing is actionable, immediately end the turn with zero tool calls and zero recap text. Update `HOURLY_BRIEF.md` only on new commits, milestones, or new decisions.
2. **Fresh Ephemeral Subagents**: Retired the 3 old persistent subagent sessions (full handoff state archived in `MEMORY.md`). Spawn fresh ephemeral subagents (`Model: "inherit"`) per independent task — `DeepCoder` for code edits and `DeepInvestigator` (read-only) for investigations and mandatory pre-commit diff reviews (`VERDICT: APPROVE` before every commit + `git push github ai-lab/excalidraw-pro`), parallelizing independent tasks freely while keeping Host RAM Governance (1 heavy `tsc`/Vitest/Chromium process at a time).
3. **Immediate Focus**: Complete Commit `#22` (Chrome CPU Profile bottlenecks `#2` Snapping, `#3` React drag `setState`, `#4` selection scan + `Renderer`/`sizeHelpers`/`distribute`, bundling `cullingAndSnapping.edge.test.ts`) and verify live on `:16573`: **p95 ≤ 16 ms, max ≤ 33 ms, byte-exact `.excalidraw` export SHA-256 (`6c1d7f13...`)**.

## 2026-12-01 18:51 — Execution Order Lock & Before/After Perf Baseline Discipline (Human Director) — **COMPLETED**

1. **Confirmed Execution Order (`ALL LANDED & VERIFIED`)**:
   - Wave 8 correctness queue: `#91b-1` (`5a0ed08`) -> `#91b-2` (`2d4adc7`) -> `#92` (`af64021`) -> `#93` (`9ba7a42`) — **ALL DONE**.
   - Two non-render Frame-drag performance small shots: **Perf-1** (`4d53243`, `packages/element/src/bounds.ts` translation-invariant `localBounds` cache) -> **Perf-2** (`3978057`, `packages/excalidraw/snapping.ts` 1-pass dense-rank counting sort) — **BOTH DONE & `:16573` VERIFIED** (followed by `165/165` / `3,105/3,105` full monorepo sweep & `7/7` CLEAN audit).
2. **Mandatory Before/After Perf Baselines (`COMPLETED`)**:
   - Locked clean pre-Perf baseline at `ea135b3`, re-measured after Perf-1 (`4d53243`) and Perf-2 (`3978057`) on identical scenarios + live `:16573` 3-trial FD1/FD2 & V8 CPU Profile + byte-exact `.excalidraw` SHA-256 `6c1d7f13...`, recorded in `HOURLY_BRIEF.md`.
3. **Unchanged Guardrails**: Zero render-pipeline modifications (`staticScene.ts` / `interactiveScene.ts` Perf-3 stays frozen without explicit user sign-off); zero `.snap` diffs; small topic-scoped commits (~1–4 prod files); local commits only until GitHub CLI auth is refreshed (`gh auth refresh -h github.com`).
4. **Broadcast**: Synchronized to `canvas-core-agent` and `reviewer-agent`.

## 2026-12-02 02:06 — Partner Split (`oss-excalidraw-2`) & Rescinded Time-Based Subagent Rotation (Human Director)

1. **Two-Agent Parallel Division via `D:\oss-labs\excalidraw-board\SYNC.md`**:
   - **Primary (`oss-excalidraw`, `D:\oss-labs\excalidraw`, `ai-lab/excalidraw-pro`)**: Focus strictly on **Correctness Waves** (Wave 9 -> Wave 10+ bug fixes, element locking, export, text/IME, bindings, Undo/Redo), plus **reviewing & merging** `ai-lab/excalidraw-perf` into `ai-lab/excalidraw-pro` with full regression verification whenever `oss-excalidraw-2` posts a completed milestone on `SYNC.md`.
   - **Partner (`oss-excalidraw-2`, `D:\oss-labs\excalidraw-2` worktree, `ai-lab/excalidraw-perf` branched at `d37755f`)**: Owns the **Large-Canvas Performance Track** (rendering, hit-testing, `bounds.ts`, `snapping.ts`, Frame dragging, memory footprint). Full baseline metrics (`ea135b3` -> `4d53243` Perf-1 -> `3978057` Perf-2), `:16573` harness paths, SHA-256 `6c1d7f13...` invariant, remaining hotspots, and file-lock boundaries posted in `D:\oss-labs\excalidraw-board\SYNC.md`.
2. **Updated Subagent Policy (`D:\oss-labs\SUBAGENT_POLICY.md`, 2026-12-02)**:
   - Time-based rotation ("rotate after a few hours") is **rescinded**. Strictly reuse long-lived subagents (`canvas-core-agent` `476f6c04` & `reviewer-agent` `5433775c`) across multiple consecutive related tasks to preserve deep context.
   - Rotate ONLY under the 3 strict triggers: (1) context pressure / forgetting / repeated compaction, (2) stalled 2 consecutive rounds with zero verifiable output, or (3) switching to an unrelated track.
3. **Unchanged Guardrails**: Local commits only (no `git push` until user confirms); small topic-scoped commits (~1–4 prod files); zero `.snap` diffs; zero new UI buttons; Host RAM governance (`--minWorkers=1 --maxWorkers=1`).
