# Excalidraw Pro Evolution Lab — Hourly Brief (`HOURLY_BRIEF.md`)

> Window: `23:17 -> 03:14 +08:00` | Branch: `ai-lab/excalidraw-pro` (synced to `github/ai-lab/excalidraw-pro`) | Status: **17 Red-Team-Approved Commits Pushed · Baseline `2,000 / 2,000` (100% PASS) + Unseen 4,000 Seeds `3,996 / 4,000` (`99.90%`)**

---

## 1. Commit #17 Merged & Pushed (`2,000 / 2,000` Baseline + `undoRedoStateMachine.fuzz.test.ts` Bundled!)

- **`#17`** — `fix(element,actions): preserve bound arrows on non-outline/co-transformed deltas and sharp<->round toggles`
  - `packages/element/src/delta.ts`: `ElementsDelta.redrawBoundArrows` uses `hasBindableOutlineDiff` (`x,y,w,h,angle,strokeWidth,roundness,type`), `hasOnlyVersionDiff` (`delta.test.tsx:178-208`), `areValuesEqual(a,b,numericEpsilon)` (`1e-9` in `matchesDeletedState` for 1-ULP float stability on `seed=900494`), Branch 1 elbow & conflict-checked `isJointReboundLiveArrow` (`isContainerUntouched || isArrowEndpointNearBindableElement`), and Branch 2 `coTransformedArrows` (`simultaneouslyUpdated`).
  - `packages/element/src/elbowArrow.ts`: `L1295/1303` drag-gated heading point for idempotent `updateBoundArrow`.
  - `packages/excalidraw/actions/actionProperties.tsx`: `L2234` stops `sharp <-> round` toggle from corrupting rotated-shape `fixedPoint`s (`seed=70290`).
  - **`packages/excalidraw/tests/lab/undoRedoStateMachine.fuzz.test.ts` (11/11 GREEN — COMMITTED!)**: **`2,000 / 2,000` baseline PASS** (`16,819 / 16,819` JSON round-trips `0` drift); `history.test.tsx` **70/70** (`0` `.snap` edits), `delta.test.tsx` **29/29**, `binding.test.tsx` **33/33**, `elbowArrow.test.tsx` **20/20**, `elbowAndBinding.fuzz.test.ts` **14/14**, `tsc` 0 errors, ESLint 0 warnings, `reviewer-agent` **`VERDICT: APPROVE`**.

---

## 2. Unseen 4,000-Seed Gate (`LAB_FUZZ_SEED_BASE=900001`, `LAB_FUZZ_COUNT=4000`) -> Target for Small Commit #18

- **Result**: **`3,996 / 4,000` passed (`99.90%`)** (`25,186` ops, `25,534` undos, `23,965` redos, **`33,186 / 33,186` `.excalidraw` JSON round-trips `0` drift!**).
- **Only 4 Remaining (`0.10%`) — Single Distinct Category Isolated for Commit #18**:
  - `[redo-state-mismatch]` | **occurrences**: `4 / 4,000` | **seed**: `901310` | **shrunk (`10 -> 5` ops)**: `[createShape(rectangle, w=64, h=100, a=0.00) -> createShape(diamond+label, w=95, h=109, a=3.03) -> resizeElement(multiSelect, slot=0, ar=true, w=28.0, h=177.0, sw) -> createBoundArrow(simple, ends=2, mode=orbit) -> resizeElement(singleDirect, slot=6, ar=false, w=86.0, h=179.0, n)]`
  - **Symptom**: `s901310-lbl-3 geometry drift: actual=(w=20.000, h=11.394) [1 line] expected=(w=10.000, h=22.789) [2 lines]` — `resizeSingleElement` vertical handle `"n"` vs `redrawTextBoundingBox` line wrapping on a previously shrunk labeled diamond.

---

## 3. Remaining 4 Uncommitted Lab Test Suites (`4` of `8` Already Committed & Pushed!)

| Uncommitted Lab Suite | Current Pass | Exact Planned Merge Commit |
| --- | :-: | --- |
| `packages/element/tests/lab/renderCacheAndBindingUndo.fuzz.test.ts` | `9/11` (2 `renderElement.ts` left) | Merges alongside **`renderElement.ts` commit** (after Frame drag optimization) |
| `packages/excalidraw/tests/lab/cullingAndSnapping.edge.test.ts` | `0/9` (Priority 2/3) | Merges alongside **Large-Canvas `Renderer`/`sizeHelpers`/`snapping` + `distribute` commits** |
| `packages/element/tests/lab/rotatedBoundsAndSelection.fuzz.test.ts` | `0/11` (Priority 2) | Merges alongside **Priority 2 `bounds`/`linearElementEditor`/`mutateElement` commits** |
| `packages/excalidraw/tests/lab/roundtripSerialization.fuzz.test.ts` | `1/7` (Priority 3) | Merges alongside **Serialization & SVG Export (`restore`/`export`/`staticSvgScene`) commit** |

---

## 4. Ordered Next Execution Pipeline

1. **Commit #18 (`seed=901310` bound-text label wrapping, `4 / 4,000`)** -> push unseen 4,000-seed gate to **`4,000 / 4,000` (100%)** -> red-team approve, commit & `git push github ai-lab/excalidraw-pro`.
2. **Ephemeral `http://127.0.0.1:16573` Playwright Dual Run (then immediate server teardown)**:
   - `verify_16573_undo_redo.mjs`: real diagram + simple/elbow arrows + text + move/rotate/resize/delete + Full Undo/Redo + exported `.excalidraw` equivalence + 0 Console errors -> archive PNGs in `lab-verification/screenshots/` & push.
   - `verify_16573_large_canvas_drag.mjs` (`before`): deterministic 2,000-element + Frame drag stutter `p50`/`p95`/`max` + `.excalidraw` SHA-256.
3. **Large-Canvas Frame Drag Optimization (`frame.ts` + `dragElements.ts`, then `renderElement.ts`, `Renderer`/`sizeHelpers`/`snapping`)** -> re-measure `:16573` `after` proving smooth drag + byte-exact `.excalidraw` SHA-256!
