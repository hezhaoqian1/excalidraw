# Excalidraw Pro Evolution Lab — Hourly Brief (`HOURLY_BRIEF.md`)

> Window: `03:34 -> 04:03 +08:00` | Branch: `ai-lab/excalidraw-pro` (synced to `github/ai-lab/excalidraw-pro`) | Status: **19 Commits Pushed · `6,000 / 6,000` Undo/Redo + `:16573` Live Chromium Proof Archived · Entering Large-Canvas Frame & Drag Optimization**

---

## 1. Completed Milestones & Latest Commits (All Pushed to `github`)

- **`#17`** `680e3e8` — `delta.ts` + `elbowArrow.ts` + `actionProperties.tsx` + **`undoRedoStateMachine.fuzz.test.ts` committed** (`2,000/2,000` baseline PASS, 0 `.snap` diffs).
- **`#18`** `fd683f4` — `resizeElements.ts`: fixed standalone text resize missing `updateBoundElements` (`Stats/Dimension.tsx`, `seed=901959`) & stale bound-text wrapping on width-changing `"n"`/`"s"` resize (`seed=901310`) -> **`4,000 / 4,000` unseen seeds PASS (`6,000 / 6,000` total, `50,005 / 50,005` `.excalidraw` JSON round-trips 0 drift!)**.
- **`#19`** _(Landing now)_ — Archived live `http://127.0.0.1:16573` Playwright Chromium verification evidence (`lab-verification/screenshots/` + `BASELINE.md`):
  - **Run A (Undo/Redo Proof)**: **20 / 20 PASS**, 0 Console/Page/HTTP/Invariant errors; exact 45° rotated rect + bound `"Core A"` + simple & elbow arrows; pixel-exact canvas hashes (`afterFullUndo === initialBlank`, `afterFullRedo === afterDelete`); exported `.excalidraw` **0 diffs**!
  - **Run B (2,000-El + 4-Frame + Freedraw Drag Baseline `before`)**: Phase 3 40-element group drag across Frame hit **`52.24 ms` max pointermove (`p95: 26.29 ms`, `33.3 ms` rAF drop, `87.33 ms` pointerUp)**; baseline `.excalidraw` SHA-256 locked (`6c1d7f13...d9573a09dc`). Dev server `:16573` shut down immediately after capture.

---

## 2. Merge Schedule for the Remaining 4 Uncommitted Lab Test Suites (`4` of `8` Already Committed!)

| Uncommitted Lab Suite | Current Pass | Exact Planned Merge Commit |
| --- | :-: | --- |
| `packages/element/tests/lab/renderCacheAndBindingUndo.fuzz.test.ts` | `9/11` (2 `renderElement.ts` left) | **Commit #21** (`renderElement.ts` arrowhead padding + frame opacity cache + RTL `ownerDocument`) |
| `packages/excalidraw/tests/lab/cullingAndSnapping.edge.test.ts` | `0/9` (Priority 2/3) | **Large-Canvas `Renderer`/`sizeHelpers`/`snapping` + `distribute` commits (`#22–#23`)** |
| `packages/element/tests/lab/rotatedBoundsAndSelection.fuzz.test.ts` | `0/11` (Priority 2) | **Priority 2 `bounds`/`linearElementEditor`/`mutateElement` commit (`#24`)** |
| `packages/excalidraw/tests/lab/roundtripSerialization.fuzz.test.ts` | `1/7` (Priority 3) | **Priority 3 Serialization & SVG Export (`restore`/`export`/`staticSvgScene`) commit (`#25`)** |

---

## 3. Immediate Next Execution Pipeline (Frame Drag Stutter -> Live `:16573` `after` Comparison)

1. **Commit #20 (`frame.ts` + `dragElements.ts` + parity assertions in `largeCanvas.perf.test.ts`)**:
   - Inclusive `PRECISION`-padded AABB early-out (`tol = PRECISION + (isFreeDraw ? strokeWidth * 4.25 : 0)`), single-fetch `elementOverlapsWithFrame`, `frame.ts:1023` `setGroupsInFrame(false)` before `return false`, single-pass O(N) `omitGroupsContainingFrameLikes`/`groupByFrameLikes`/`filterElementsEligibleAsFrameChildren`, `dragElements.ts` `Set` lookups + conditional `didMutate` batched `scene.triggerUpdate()` (`isDragging: false`).
   - Target: Vitest Bench #4 (`439.88 ms -> < 15 ms`) + Bench #5b speedup + 0 `.snap` diffs + red-team `APPROVE`.
2. **Commit #21 (`renderElement.ts` + bundle `renderCacheAndBindingUndo.fuzz.test.ts` 11/11 GREEN!)** & **Commit #22 (`Renderer.ts`/`sizeHelpers.ts`/`snapping.ts` + `distribute.ts` + bundle `cullingAndSnapping.edge.test.ts` 9/9 GREEN!)**.
3. **Live `:16573` `tag="after"` Re-Measurement** on exact same deterministic 2,000-element + 4-Frame scene: compare `p50`/`p95`/`max` frame drag times before vs after AND prove **byte-exact `.excalidraw` SHA-256 (`6c1d7f13...d9573a09dc`)**, then archive `after` screenshot & shut down `:16573`!
