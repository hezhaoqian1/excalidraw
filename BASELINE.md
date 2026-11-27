# Native Baseline Metrics (`BASELINE.md`)

> Branch: `ai-lab/excalidraw-pro` Base commit: `dabd83c` (`master`: `fix(editor): keep the split-paste preference in the app state, not in localStorage (#12742)`) Environment: Windows x64, Node.js `v24.19.0`, Yarn `1.22.22` (invoked via `yarn.cmd` under PowerShell) Recorded at: `2026-11-27 12:54 +08:00`

---

## 1. Native Quality Gates (Untouched `master` `dabd83c`)

| Check | Command | Status | Real Baseline Metric | Wall Time |
| --- | --- | --- | --- | --- |
| TypeScript | `yarn.cmd test:typecheck` (`tsc`) | PASS | `0` errors | `41.14s` |
| ESLint | `yarn.cmd test:code` (`eslint --max-warnings=0`) | PASS | `0` errors, `0` warnings | `171.02s` |
| Prettier | `yarn.cmd test:other` (`prettier --list-different`) | PASS | `0` formatting diffs | `14.85s` |
| Native Unit Tests | `yarn.cmd test:app --watch=false` (Vitest `v3.0.6`) | PASS | **155 test files passed**; **2,731 passed** (`47 skipped`, `1 todo` native = `2,779` total) | `327.12s` |
| Package Builds | `yarn.cmd build:packages` | PASS | All 6 ESM packages + `.d.ts` types built cleanly | `159.67s` |

---

## 2. Large-Canvas (2,000+ Elements) Quantitative Baseline Benchmarks

Measured by `geom-test-agent` via [largeCanvas.perf.test.ts](file:///D:/oss-labs/excalidraw/packages/excalidraw/tests/lab/largeCanvas.perf.test.ts) (deterministic Mulberry32 `seed=42`, 50x40 grid = 2,000 elements, `--minWorkers=1 --maxWorkers=1`) on untouched Wave-2 rendering/snapping/culling/drag/undo hot paths:

| Benchmark Scenario (2,000 Elements) | Runs | Baseline Median | Baseline P95 | Min / Max | Notes |
| --- | :-: | --: | --: | --: | --- |
| 1. Viewport Culling (`Renderer.getRenderableElements`, 20 pan/zoom frames) | 1w/5m | **27.50 ms** | **28.90 ms** | 23.05 / 29.19 ms | visible/frame: min=46, avg=253.8, max=750 |
| 2. Marquee Overlap Selection (`elementsOverlappingBBox`, `includeStroke: true`) | 1w/5m | **4.06 ms** | **7.09 ms** | 3.23 / 7.67 ms | selected=471 / 2000 (rotated rects + ellipses + lines) |
| 3. Alignment Snapping (`SnapCache` setup + 10x `snapDraggedElements`, 400 visible els) | 1w/3m | **106.05 ms** | **128.24 ms** | 100.34 / 130.70 ms | **7,788 gaps** (3,634 H + 4,154 V), 1,910 ref points |
| 4. Frame Overlap Filtering (`elementOverlapsWithFrame`, 1,999 els vs corner frame) | 1w/5m | **439.88 ms** | **526.27 ms** | 434.92 / 527.12 ms | overlapping=22 / 1,999 (missing AABB early-out + 90-seg ellipse) |
| 5a. Group Resolution (`getMaximumGroups` + `selectGroupsFromGivenElements`, 20x100) | 1w/5m | **10.25 ms** | **13.04 ms** | 9.90 / 13.44 ms | 20 groups x 100 elements |
| 5b. Bulk Drag (`dragSelectedElements`, 300 els in 2,000-el scene) | 1w/5m | **58.24 ms** | **60.25 ms** | 47.92 / 60.56 ms | 300 unbatched `triggerUpdate()` calls |
| 6. Bulk Undo/Redo Bound Arrows (`ElementsDelta.applyTo` undo + redo) | 1w/3m | **195.06 ms** | **210.24 ms** | 188.67 / 211.93 ms | 200 bound shapes + 100 arrows ($O(K \cdot N)$ map clone) |

---

## 3. Lab Verification Suite Growth Tracker

| Milestone | Native Tests | Lab Fuzz / Edge / Round-Trip Tests | Total Passing Tests |
| --- | --- | --- | --- |
| Round 0 Baseline (`dabd83c`) | 2,731 | 0 | 2,731 |
| PR-1A Math + Bench + Commit #6 (`59c0791`) | 2,731 (`0` `.snap` diffs) | 33 committed (`26` math fuzz + `7` 2k-el perf) | 2,764 |

---

## 4. Undo/Redo State-Machine Fuzzer Baseline (Pre-Fix Priority 1)

Measured via [undoRedoStateMachine.fuzz.test.ts](file:///D:/oss-labs/excalidraw/packages/excalidraw/tests/lab/undoRedoStateMachine.fuzz.test.ts) (`2,000` randomized multi-op sequences, `ops=12,839`, `undos=12,994`, `redos=12,401`, **`.excalidraw` JSON save/reopen round-trips = `16,837`**, automatic `ddmin` shrinker, `--minWorkers=1 --maxWorkers=1`, runtime `28.72s`) on Commit `59c0791` BEFORE Commits #7–#12:

- **Overall Baseline**: **`560 / 2,000` passed, `1,440 / 2,000` failed**
- **`ddmin`-Shrunk Failure Categories (`9` distinct classes)**:
  1. `[stack-alias-leak]`: `1,378 / 2,000` (shrunk `11 -> 1` op) — `history.ts:220` live mutable element leaked into history stack
  2. `[redo-state-mismatch]`: `456 / 2,000` (shrunk `10 -> 2` ops) — elbow arrow jump on Full Redo after moving box + elbow arrow
  3. `[json-roundtrip-mismatch]`: `120 / 2,000` (shrunk `10 -> 2` ops) — `.excalidraw` JSON save/reopen drift exposed by `restoreElements(..., { repairBindings: true })`
  4. `[binding-asymmetry]`: `107 / 2,000` (shrunk `10 -> 2` ops) — `actionDeleteSelected.tsx:243-260` all-points linear delete leaves stale `boundElements` & orphan bound text
  5. `[caller-immutability]`: `86 / 2,000` (shrunk `10 -> 4` ops) — `delta.ts:1466-1492` in-place mutation of caller's unchanged bound arrow (+ `delta.ts:2073` `finally { return }` swallowing `TypeError`s)
  6. `[store-clear-leak]`: `58 / 2,000` (shrunk `11 -> 1` op) — `store.ts:206-209` `Store.clear()` leaks queued `scheduledMicroActions`
  7. `[non-finite-coord]`: `5 / 2,000` (shrunk `11 -> 2` ops) — `resizeElements.ts` `getNextSingleWidthAndHeightFromPointer` returned `(NaN, NaN)` on `0x128` vertical line
  8. `[elbow-invariant]`: `3 / 2,000` (shrunk `7 -> 2` ops) — `actionProperties.tsx:2077-2263` leaves `mode: "inside"` / stale `fixedSegments` across arrow type switches
  9. `[thrown-exception]`: `1 / 2,000` (shrunk `9 -> 7` ops, `seed=70101`) — `"Updates to fixed segments must be either horizontal or vertical"` in `elbowFixedSegment`

---

## Live Chromium (`http://127.0.0.1:16573`) Real-Browser Verification (`2026-11-28`, Commit `fd683f4`)

### 1. Live Undo/Redo & `.excalidraw` Export Proof (`20 / 20` Assertions PASS · `0` Console/Page/HTTP/Invariant Errors)

- **Scenario**: Drew Rectangle A + bound text `"Core A"`, Ellipse B, Diamond C, simple bound arrow (`A -> B`), orthogonal bound elbow arrow (`B -> C`); moved A, rotated A by exact `45°` (`0.785398 rad`), moved C (re-routing elbow arrow), resized B via SE handle, deleted C, exported `.excalidraw`, pressed `Ctrl+Z` 17× to blank, pressed `Ctrl+Shift+Z` 17× back, exported `.excalidraw` again, plus extra Undo×3 / Redo×3 stress check.
- **Proof**:
  - Pixel-exact static canvas SHA-256: `initialBlank === afterFullUndo` (`efd57503a0cf7da2`) & `afterDelete === afterFullRedo` (`8492b665c3ad48b5`).
  - Exported `.excalidraw` equivalence: **0 diffs** across all 6 elements (`5` active + `1` soft-deleted).
  - Archived screenshots: `lab-verification/screenshots/verify_16573_01_drawn.png` through `04_after_full_redo.png`.

### 2. Live 2,000-Element + 4-Frame + Freedraw Drag Stutter Baseline (`tag="before"`)

- **Deterministic Scene**: `2,000` elements (`4` Frames + `1` blue draggable rect + `40`-element orange grouped cluster + `1,955` mixed rotated shapes & 25-point `freedraw` strokes).
- **Export SHA-256 (`before`)**: `6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc` (`2,000` elements, `0` Console/Page/HTTP errors; screenshot: `lab-verification/screenshots/verify_16573_large_canvas_before.png`).

| Drag Phase (`before`) | `pointerMove` p50 | `pointerMove` p95 | `pointerMove` max | `rAF` p50 / p95 / max | `frames > 33ms` | `pointerUpCommitMs` |
| --- | :-: | :-: | :-: | :-: | :-: | :-: |
| Phase 1: Single rect into Frame (`zoom=1`, 30 steps) | `16.65 ms` | `19.46 ms` | `31.26 ms` | `16.7 / 16.8 / 16.8 ms` | `0` | `79.62 ms` |
| Phase 2: Frame SE resize across 2,000 els (`zoom=1`, 15 steps) | `16.58 ms` | `20.18 ms` | `20.18 ms` | `16.7 / 16.8 / 16.8 ms` | `0` | `80.50 ms` |
| Phase 3: 40-el group across Frame (`zoom=0.35`, snap ON, 20 steps) | `16.57 ms` | `26.29 ms` | **`52.24 ms`** | `16.7 / 16.9 / 33.3 ms` | **`1`** | `87.33 ms` |
| _(Earlier 1-frame simple-shapes run, Phase 3)_ | `19.56 ms` | `40.92 ms` | **`78.69 ms`** | `16.7 / 16.8 / 50.0 ms` | **`1`** (`54ms` LongTask) | — |
