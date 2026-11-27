# Excalidraw Pro Evolution Lab — Hourly Brief (`HOURLY_BRIEF.md`)

> Window: `12:23 -> 16:33 +08:00` (incl. `13:57–15:59` 429 quota pause) | Branch: `ai-lab/excalidraw-pro` Status: **3 Red-Team-Approved Commits Landed (+ Commit #4 Baseline/Bench Landing Now) · Zero Snapshot Churn**

---

## 1. Merged Commits & `git diff --stat`

1. `7a6581b` — `fix(math): guard zero-axis and non-finite inputs in ellipse geometry` (`1 file changed, 328 insertions(+), 98 deletions(-)`)
2. `7cd8310` — `fix(math): reject degenerate and collinear triangles in triangleIncludesPoint` (`1 file changed, 34 insertions(+), 4 deletions(-)`)
3. `38a81bd` — `fix(math): harden angle, line, pca, polygon, segment, and utils edge cases` (`6 files changed, 93 insertions(+), 18 deletions(-)`)
4. _(Committing next)_ `test(lab): lock native baseline, lab docs, and 2,000-element perf benchmark` (`BASELINE.md`, `DECISIONS.md`, `ROADMAP.md`, `MEMORY.md`, `HOURLY_BRIEF.md`, `packages/excalidraw/tests/lab/largeCanvas.perf.test.ts`).
5. _(Pending `reviewer-agent` delta `APPROVE`)_ `packages/math/src/curve.ts` + `packages/math/tests/lab/geometry.fuzz.test.ts` (`transform.test.ts` **48/48** & `packages/math` **82/82** passing with zero `.snap` edits).

---

## 2. Verification & 2,000-Element Benchmark Snapshot

| Metric | Baseline (`master` `dabd83c`) | Current (`ai-lab/excalidraw-pro`) | Delta |
| --- | --- | --- | --- |
| Native Unit Tests (Vitest) | `2,731` passed (`155` files) | `2,731` passed (zero `.snap` churn) | `0` regressions |
| Lab Fuzz & Perf Tests | `0` | `+31` (`24` math fuzz + `7` perf) + `+17` Round 2 ready | `+48` written |
| TypeScript / ESLint / Prettier | `0` err / `0` warn / `0` diff | `0` err / `0` warn / `0` diff | Clean |
| 2,000-El Viewport Culling (20 frames) | `27.50 ms` med (`28.90 ms` p95) | _baseline locked (Priority 3 next)_ | — |
| 2,000-El Frame Overlap Check (1,999 els) | `439.88 ms` med (`526.27 ms` p95) | _baseline locked (Priority 3 next)_ | — |
| Alignment Snapping (400 els, 7,788 gaps) | `106.05 ms` med (`128.24 ms` p95) | _baseline locked (Priority 3 next)_ | — |
| Bulk Drag (300/2,000 els) & Undo Arrows | `58.24 ms` / `195.06 ms` med | _baseline locked (Priority 1/3 next)_ | — |

---

## 3. Red-Team `reviewer-agent` Catch & Fix Log

- **Blocked & Fixed in PR-1A (`REQUEST_CHANGES` -> `APPROVE`)**:
  1. `curve.ts:282-322`: Monotonic near-zero cubic emitted phantom double root (`t=0` + `t=3.68e-4`), breaking ray-cast parity -> fixed with `hasSignChange` adjacent guard.
  2. `line.ts:39`: `Math.max(1, scale)` broke scale invariance on `1e-7` 90° perpendicular segments -> fixed to `1e-12 * scale`.
  3. `curve.ts:230-247` & `ellipse.ts:117-126`: `Infinity <= Infinity` extreme-coord false positive & non-finite `ellipseDistanceFromPoint` `NaN` -> fixed with `isFiniteNumber` guards.
- **Caught in Round 2 Lab Test Review**: Fixed skinny-diamond Euclidean margin helper in `rotatedBoundsAndSelection.fuzz.test.ts:142` and added `heading.ts:76-85` diamond center/zero-dim invariant repros.
- **Caught by Full Native Gate**: Preserved exact `transform.test.ts` Snapshots 4 & 11 bit-for-bit; documented `yarn.cmd rm:build` before Vitest to prevent `dist/` vs `src/` React Context split in `Sidebar` tests.

---

## 4. Next-Step Execution Plan & Decision Forks (Aligned with 16:27 Human Directive)

- **New UI Buttons**: **FROZEN**.
- **Strict Priority Sequence**:
  1. **Priority 1 — Undo/Redo & Arrow Binding Data Corruption**: `elbowArrow.ts` deep-clone `fixedSegments` + double-splice + A\* deadlock/overflow; `resizeElements.ts` missing `endBinding` unbind + zero-dim `NaN`; `binding.ts` coord `0`/`distance===0`/dangling refs; `heading.ts` diamond invariants; `delta.ts` + `binding.ts:1650` $O(K\cdot N)$ Undo redraw.
  2. **Priority 2 — Rotated Collision & Bounding Boxes**: `bounds.ts:1748` double-rotation, `bounds.ts:1240` + `linearElementEditor.ts:2188`, `bounds.ts:1058` arrowhead `NaN`, `mutateElement.ts` `points[0]` & `ShapeCache`.
  3. **Priority 3 — Redraw & Large-Canvas Perf + Live `:16573` Chromium Verification**: `renderElement.ts` (`containingFrameOpacity`, `startArrowhead`, `ownerDocument`), `Renderer.ts`, `frame.ts` AABB early-out, `utils.ts` 200->4 offset curves, `snapping.ts`, then ephemeral `http://127.0.0.1:16573` screenshot verification (0 Console errors).

### Decision Forks (For Next Check-In)

1. **`deconstructDiamondElement` `steps` (`50` -> `10`)**: Keep `50` if `transform.test.ts` Snapshot 4 shifts by `> 0` (Default: **Keep `50` unless zero snapshot diff** per Snapshot Contract Iron Law).
2. **`curve.ts` Normal-Path Precision**: Keep `solveSingleRootNewton` compatibility bridge for 0 snapshot churn (Default: **Keep**), or defer `curveIntersectLineSegment` single-root refactor entirely and only keep multi-root/overflow fallback.
