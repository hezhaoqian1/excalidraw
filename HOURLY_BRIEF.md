# Excalidraw Pro Evolution Lab — Hourly Brief (`HOURLY_BRIEF.md`)

> Updated: `2026-11-29 15:16 +08:00` | Branch: `ai-lab/excalidraw-pro` (base `master` `dabd83c`) | Working Tree: **Clean (0 uncommitted code files · 0 `.snap` diffs · 8/8 Lab Suites Committed)**

---

## 1. Latest Landed Commits (`#20` -> `#35`)

| Commit | Summary | Verification |
| --- | --- | --- |
| `6990581` (`#20`) | `frame.ts` + `dragElements.ts` + `largeCanvas.perf.test.ts` (`Bench #4: 439.88 ms -> 1.36 ms`, `323x`) | Pushed to `github` |
| `eb8d2b3` (`#21`) | `renderElement.ts` + `staticScene.ts` + `renderCacheAndBindingUndo.fuzz.test.ts` (`11/11`) | Pushed to `github` |
| `9ce473b` (`#22a`) | `Renderer.ts` + `sizeHelpers.ts` + `distribute.ts` + `actionDistribute.tsx` | Pushed to `github` |
| `025ad5b` (`#22b`) | `snapping.ts` binary-search `SnapCache` + `App.selectionTool.ts` + `App.tsx` + `cullingAndSnapping.edge.test.ts` (`9/9`) | Pushed to `github` |
| `ef8f96d` (`#24`) | `bounds.ts` + `linearElementEditor.ts` + `mutateElement.ts` + `rotatedBoundsAndSelection.fuzz.test.ts` (`11/11`) | Local (awaiting GitHub re-auth) |
| `413ce23` (`#23`) | `staticScene.ts` z-order-exact drag backdrop cache + `renderElement.ts` fast-path blits | Local (awaiting GitHub re-auth) |
| `ca88d95` | Archived `after_23` `:16573` large-canvas drag screenshot (`lab-verification/screenshots/verify_16573_large_canvas_after.png`) | Local (awaiting GitHub re-auth) |
| `c3ee297` (`#25`) | `restore.ts` sanitization & 2-pass binding repair + `export.ts` + `staticSvgScene.ts` rotated arrow `<mask>` + `cropElement.ts` + `roundtripSerialization.fuzz.test.ts` (`7/7`, **all 8/8 lab suites committed**) | Local (`154/154` PASS, `ee994ba5` `APPROVE`) |
| `f62f22e` | Recorded 2026-11-29 long-lived subagent session policy in `AGENTS.md` | Local |
| `491ddbb` (`#26` **Drag Shot 1**) | Direct canvas fast path (`App.tsx`, `StaticCanvas.tsx`, `InteractiveCanvas.tsx`, `store.ts`, `Stats/index.tsx`, `LayerUI.tsx`), `Renderer._getRenderableElementsMap` reuse, `LocalData.ts` active-gesture save deferral, `App.selectionTool.ts` resize/alt-dup guards + `cullingAndSnapping.edge.test.ts` (`14/14`) | Local (**15 post-fix suites `445/445` PASS** + 15 wider suites `313/313` PASS, Prettier/`eslint`/`tsc` 0, 0 `.snap` diffs, L0 `8f025032` `APPROVE`) |
| `23bc30c` (`#26b` **Drag Shot 1 Hardening**) | Keyed `InteractiveCanvas` `selectionColorCacheRef` on `{ container, ownerDocument, isDarkClass, theme }` (fixes React 19 `<StrictMode>` dark-mode mount poisoning & popout adoption), guarded `activeLockedId !== null` in `canUseDirectCanvasFrame`, added `<StrictMode>` dark-mode regression test (`cullingAndSnapping.edge.test.ts` `15/15`) | Local (Prettier/`eslint`/`tsc` 0, 3 suites **`86/86` PASS**, 0 `.snap` diffs, `ee994ba5` `APPROVE`) |
| `c79a7f6` | Recorded `after_shot1` `:16573` metrics & `snapLines` root-cause finding in `HOURLY_BRIEF.md` | Local |
| `2be8459` (`#27` **Drag Shot 1b — `directSnapLines`**) | Routed `snapLines` directly to `InteractiveCanvas` inside `runDirectCanvasFrame` (`App.tsx`, `AppStateObserver.ts` key-scoped `flushForKey`, `App.selectionTool.ts`), hardened all host-abort / `viewModeEnabled` / `activeTool` / deferred-`throttleRAF` `onMove.flush()` / re-entrant `flushSync` edges, added 5 targeted regression tests in existing `cullingAndSnapping.edge.test.ts` (`20/20`, 0 new files) | Local (Prettier/`eslint --max-warnings=0`/`tsc` 0, 7 suites **`391/391` PASS**, 0 `.snap` diffs; 2 full red-team rounds with `ee994ba5` closing all blockers & deferred-rAF cases) |
| `e9ab780` | Recorded `after_shot1b` `:16573` 3-trial & CPU profile metrics in `HOURLY_BRIEF.md` | Local |
| `3df8a3e` (`#28` **Drag Shot 2 — Zero-Alloc Top-Down Hit Probe**) | Tracked `nonDeletedIframeLikes` in `Scene.ts`, eliminated allocations + added circumscribed-square rejection and cache-miss short-circuit in `collision.ts`, added conservative zero-alloc `canPossiblyHitElement`, single-pass `getElementsAtPosition`, and top-down Pass 1/Pass 2 `getTopLayerFrameAtSceneCoords` in `App.tsx`, plus 3 parity/boundary tests in existing `cullingAndSnapping.edge.test.ts` (`23/23`, 0 new files) | Local (Prettier/`eslint --max-warnings=0`/`tsc` 0, 9 suites **`379/379` PASS**, 0 `.snap` diffs; `ee994ba5` red-team verified 0 prod blockers & fixed 1-line test `ownerWindow` hygiene) |
| `038431f` | Recorded `after_shot2` (`3df8a3e`) `:16573` 3-trial & CPU profile metrics in `HOURLY_BRIEF.md` | Local |
| `994f509` (`#29` **Drag Shot 3 — Split-Retaining Multi-Slab Drag Backdrop Cache**) | Replaced rigid underlay/overlay cache in `staticScene.ts` with z-order-exact multi-slab cache (cap 4 slabs / 2 on `>8M px`), pre-splitting uncovered static runs at unlocked visible frame insertion boundaries (0 static re-bakes on frame enter/leave) and caching middle static slabs between non-contiguous dynamic elements / high-z bound arrows; added null-safe `context.getTransform?.()` in `renderElement.ts` (Audit Finding 9); added 4 targeted tests in existing `cullingAndSnapping.edge.test.ts` (`27/27`, 0 new files) | Local (Prettier/`eslint --max-warnings=0`/`tsc` 0, 7 suites **`274/274` PASS**, 0 `.snap` diffs; `ee994ba5` **`VERDICT: APPROVE`** + tightened `skipEmptyBgOnTightBudget` fit check) |
| `b141d8b` | Recorded `after_shot3` (`994f509`) `:16573` 3-trial & CPU profile metrics in `HOURLY_BRIEF.md` | Local |
| `8d911d3` (`#30` **Drag Shot 4 — Implicit Max-Segment Tree & SoA Snapping**) | Replaced `prefixMaxOverlapEnd` with static 1-indexed binary max-segment tree (`O(log M + K)` immune to wide frames, Audit Finding 6) + contiguous `Float64Array`/`Int32Array` SoA `GapIntervalIndex` & `SortedAxisPoints` + reusable zero-alloc DFS stacks + lazy shared `startSide`/`endSide` in `computeVisibleGapsFromGroups` + single-trig direct-round `appendElementsCorners` in `snapping.ts`; added wide-frame brute-force oracle, multi-gap horizontal/vertical `needsExactOrder`, and non-finite resilience tests in existing `cullingAndSnapping.edge.test.ts` (`28/28`, 0 new files) | Local (Prettier/`eslint --max-warnings=0`/`tsc` 0, 5 suites **`173/173` PASS** incl. `largeCanvas.perf.test.ts` Bench #3 `14.58 ms` median, 0 `.snap` diffs; `ee994ba5` **`VERDICT: APPROVE`**) |
| `7535e59` | Recorded `after_shot4` (`8d911d3`) `:16573` 3-trial & CPU profile metrics in `HOURLY_BRIEF.md` | Local |
| `8359ba5` (`#31` **Audit Finding 1 `[P0]` — PNG/Canvas Bound-Arrow Export Alignment**) | Removed erroneous `shiftX`/`shiftY` overwrite in `renderElement.ts` (`isExporting` bound-arrow branch) so curved/rough/stale-dim bound arrows align identically with unbound arrows, live canvas, and SVG export; added 4-case deterministic regression test (unrotated, rotated, dragged `labelPosition`, `exportScale=2`, `elementRenderOverrides`, `outerRect` containment, label alignment) in `renderCacheAndBindingUndo.fuzz.test.ts` (`12/12`, 0 new files) | Local (Prettier/`eslint --max-warnings=0`/`tsc` 0, 4 suites **`102/102` PASS**, 0 `.snap` diffs; `ee994ba5` L0+L1 **`VERDICT: APPROVE`**) |
| `cf69ea6` (`#32` **Drag Shot 5 — Direct `frameToHighlight`, `elementsToHighlight` & Frame-Resize Fast Path**) | Generalized `AppStateObserver.flushForKeys`; added `directSyncNonce` to `StaticCanvas`/`InteractiveCanvas` `React.memo(areEqual)`; routed `frameToHighlight` & `elementsToHighlight` through `runDirectCanvasFrame`/`renderCanvasesDirectly`; enabled Frame resize on direct path with Pass-1/Pass-2 `.frame-name` in-place DOM sync + `componentDidUpdate` dirty-style resync against Fiber style diffs; captured flushed `frameToHighlight` across `onMove.flush()` for `pointerUp` membership commit; updated & added 3 targeted regression suites in `cullingAndSnapping.edge.test.ts` (`31/31`, 0 new files) | Local (Prettier/`eslint --max-warnings=0`/`tsc` 0, 8 suites **`339/339` PASS** incl. `frame.test.tsx`, `history.test.tsx`, `renderOverrides.test.tsx`, 0 `.snap` diffs; `c1bb5ec7` **`VERDICT: APPROVE`** after closing Fiber-style & deferred-flush blockers) |
| `963e102` | Recorded `after_shot5` (`cf69ea6`) `:16573` 3-trial & CPU profile metrics in `HOURLY_BRIEF.md` | Local |
| `9709f96` (`#33` **Drag Shot 6a — Incremental Viewport Visibility Cache & Scalar `isElementInViewport`**) | Added version-stamped incremental `viewportVisibilityCache` (`Float64Array` versions/nonces + `Uint8Array` flags/external-deps + cached `viewportSceneBounds`, `destroy()` cleanup) and `sceneNonce`+`viewportVisibilityRevision` invalidation for `_getVisibleElementsWithRenderOffsets` in `Renderer.ts`; scalarized `isElementInViewport` in `sizeHelpers.ts`; added 4 parity/spy/offset-invalidation tests in `cullingAndSnapping.edge.test.ts` (`35/35`, 0 new files) | Local (Prettier/`eslint --max-warnings=0`/`tsc` 0, 6 suites **`224/224` PASS** incl. `renderOverrides.test.tsx` `54/54`, `frame.test.tsx` `45/45`, `selection.test.tsx` `67/67`, 0 `.snap` diffs; `c1bb5ec7` **`VERDICT: APPROVE`** after catching & closing render-offset memoization blocker) |
| `eedde95` | Recorded `after_shot6a` (`9709f96`) `:16573` 3-trial & CPU profile metrics in `HOURLY_BRIEF.md` | Local |
| `18eb352` (`#34` **Drag Shot 6b — Fast `getSelectedElements`, Bitmask `Scene` Cache & Hot UI Panel Routing**) | Added O(1) empty/single-select `Map.get` fast path + lazy `Set` + indexed array loop in `selection.ts` (`getSelectedElements`, `isSomeElementSelected`); replaced string-hash `Map` cache in `Scene.ts` with 4-slot bitmask tuple + `nonDeletedElementsMap` O(1) route + fresh-Map reset in `Scene.destroy()`; eliminated scan allocs in `showSelectedShapeActions.ts`; added optional precomputed `{ elementsMap, selectedElements }` in `colorTargets.ts`; routed `Actions.tsx`, `shapeActionPredicates.ts`, `actionProperties.tsx` (`getFormValue` + color/fill/roundness panels), and `actionLink.tsx` through cached `app.scene` helpers; added 3 parity/spy/cache tests in `cullingAndSnapping.edge.test.ts` (`38/38`, 0 new files) | Local (Prettier/`eslint --max-warnings=0`/`tsc` 0, 6 suites **`292/292` PASS** incl. `selection.test.tsx` `67/67`, `frame.test.tsx` `45/45`, `renderOverrides.test.tsx` `54/54`, `stickyNotes.test.tsx` `37/37`, `regressionTests.test.tsx` `51/51`, 0 `.snap` diffs; `c1bb5ec7` **`VERDICT: APPROVE`** after closing `Scene.destroy()` `nonDeletedElementsMap` blocker) |
| `f1960c0` | Recorded `after_shot6b` (`18eb352`) `:16573` 3-trial & CPU profile metrics in `HOURLY_BRIEF.md` | Local |
| `06b17bd` (`#35` **Drag Shot 6c — Scalar `boundsContainBounds`, Disjoint AABB Pre-Reject in `elementsOverlappingBBox` & Type-First `isBoundToContainer`**) | Scalarized `doBoundsIntersect` and `boundsContainBounds` (8 scalar inequalities, zero array/point/`.every` allocs) and optimized `elementsOverlappingBBox` (lazy `selectionEdges` skipped for `"contain"`, indexed loop, disjoint AABB pre-reject after top-level `groups[groupId]` tracking, conditional `getContainingFrame`, scalar `Math.max`/`Math.min` clipping, empty-selection early returns) in `bounds.ts`; reordered `isBoundToContainer` to check `element.type === "text"` first in `typeChecks.ts`; added 2 boundary/parity tests in `cullingAndSnapping.edge.test.ts` (`40/40`, 0 new files) | Local (Prettier/`eslint --max-warnings=0`/`tsc` 0, 4 suites **`163/163` PASS** incl. `selection.test.tsx` `67/67`, `frame.test.tsx` `45/45`, `rotatedBoundsAndSelection.fuzz.test.ts` `11/11`, 0 `.snap` diffs; `c1bb5ec7` **`VERDICT: APPROVE`**) |

> **Push Status**: Commits up through `025ad5b` are pushed to `github/ai-lab/excalidraw-pro`. Local commits `ef8f96d..HEAD` (26 commits incl. this brief update) are waiting on expired local GitHub credentials (`gh auth refresh -h github.com`).

---

## 2. Live `:16573` Large-Canvas Drag Measurements (`after_shot6c` `06b17bd` vs `after_shot6b` `18eb352` vs `after_shot6a`)

**Scene**: Deterministic `2,000` elements + `4` Frames + `25`-pt freedraw strokes on `http://127.0.0.1:16573` (3 uninstrumented Playwright Chromium trials + V8 CPU Profile; `:16573` killed immediately after capture, `PORT_16573_OPEN=False`).

### Export Byte-Exactness & Visual Check (`after_shot6c` `06b17bd`, all 3 trials)
- **`.excalidraw` Export SHA-256**: `6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc` (**100% byte-for-byte identical** across baseline, `after_23`, `after_shot1`–`after_shot6b`, and all 3 `after_shot6c` trials; `2,000` elements).
- **Errors & LongTasks**: `0` Console errors, `0` Page errors, `0` HTTP errors, **`0` LongTasks** across all 3 trials.
- **Visual Check**: `verify_16573_large_canvas_after_shot6c_t1.png` inspected — pixel-clean, 0 visual regressions.

### Uninstrumented 3-Trial `pointerMove` & `rAF` Progression
| Phase | Metric | `after_shot6a` (`9709f96`) | `after_shot6b` (`18eb352`) | **`after_shot6c` (`06b17bd`)** |
| --- | --- | :-: | :-: | :-: |
| **Phase 1** (30 steps, single rect into Frame, `zoom=1`) | `p50` | `16.16 / 17.91 / 17.44 ms` | `16.70 / 16.63 / 16.74 ms` | **`16.84 / 16.73 / 16.64 ms`** |
| | `p95` | `55.60 / 69.51 / 36.70 ms` | `21.20 / 18.84 / 23.03 ms` | **`26.21 / 17.58 / 22.95 ms`** |
| | `max` | `60.99 / 78.27 / 62.73 ms` | `49.84 / 34.77 / 31.46 ms` | **`57.55 / 35.30 / 25.75 ms`** (T3 all steps `<=25.8 ms`!) |
| | `rAF max` / `>33ms` | `50.0 / 66.9 / 45.7 ms` / `3/2/2` | `31.0 / 16.9 / 16.8 ms` / `0/0/0` | **`30.3 / 16.8 / 16.8 ms` / `0/0/0`** |
| **Phase 2** (15 steps, Frame resize across 2,000 els, `zoom=1`) | `p50` | `16.99 / 16.77 / 17.30 ms` | `17.11 / 16.28 / 15.79 ms` | **`16.34 / 16.65 / 16.68 ms`** |
| | `p95` = `max` | `28.14 / 38.49 / 27.39 ms` | `22.96 / 22.19 / 21.34 ms` | **`22.85 / 20.14 / 21.66 ms`** (T2 max **`20.14 ms`** — new record!) |
| | `rAF max` / `>33ms` | `16.9 / 16.9 / 16.9 ms` / `0/0/0` | `16.8 / 16.8 / 16.9 ms` / `0/0/0` | **`16.8 / 16.8 / 16.8 ms` / `0/0/0`** |
| **Phase 3** (20 steps, 40-el orange group across Frame, `zoom=0.35`, snap ON) | `p50` | `16.50 / 16.23 / 17.16 ms` | `16.48 / 16.83 / 16.48 ms` | **`16.45 / 16.99 / 16.53 ms`** |
| | `p95` | `43.43 / 23.40 / 47.83 ms` | `25.60 / 29.52 / 23.55 ms` | **`28.77 / 28.15 / 23.28 ms`** |
| | `max` | `59.73 / 33.18 / 54.90 ms` | `44.19 / 51.43 / 28.15 ms` | **`33.08 / 49.52 / 36.05 ms`** |
| | `rAF max` / `>33ms` | `33.3 / 16.8 / 33.4 ms` / `1/0/1` | `16.8 / 33.3 / 16.9 ms` / `0/1/0` | **`16.9 / 33.4 / 16.8 ms` / `0/1/0`** |

### V8 CPU Profile — Shot 6c Breakdown & New #1 Hotspots (`after_shot6c` `06b17bd` vs `after_shot6b` `18eb352`)
| Phase | Metric / Bucket | `after_shot6b` (`18eb352`) | **`after_shot6c` (`06b17bd`)** | Delta & Next Bottleneck Exposed |
| --- | --- | :-: | :-: | --- |
| **Phase 1** (30 steps) | **Total `activeJsMs`** (`perStep`) | `111.54 ms` (`3.72 ms/step`) | `143.89 ms` (`4.80 ms/step`) | Uninstrumented **`0/0/0` dropped `rAF`**, T3 max **`25.75 ms`** (`selection_scan 0.00 ms`) |
| **Phase 2** (15 steps — **Shot 6c Target**) | **Total `activeJsMs`** (`perStep`) | `110.50 ms` (`7.37 ms/step`) | **`74.88 ms` (`4.99 ms/step`)** | **`-32.2%`!! New all-time record (`gcMs 2.09 ms`)!** |
| | `frame_membership` bucket | `24.89 ms` (`22.5%`) | **`10.47 ms` (`14.0%`)** | **`-57.9%`!!** |
| | `elementsOverlappingBBox` (self) | `9.76 ms` (`8.8%`) | **`3.59 ms` (`4.8%`)** | **`-63.2%`!!** |
| | `isBoundToContainer` (self) | `3.60 ms` (`3.3%`) | **`1.21 ms` (`1.6%`)** | **`-66.4%`!!** |
| **Phase 3** (20 steps) | **Total `activeJsMs`** (`perStep`) | `134.25 ms` (`6.71 ms/step`) | `146.92 ms` (`7.35 ms/step`) | **`0/1/0` dropped `rAF`** (`T1/T3 = 0`), `selection_scan 0.51 ms` (`0.3%`) |
| | **Clear #1 Overall File**: `snapping.ts` | `25.80 ms` bucket (`19.2%`) | **`24.80 ms` file self / `28.17 ms` bucket (`19.2%`)** | **`snapping.ts` now beats even `(native)`! `maybeCacheSnapData` `19.22 ms` (`buildGapIntervalIndex 4.33 ms`, `computeVisibleGapsFromGroups 3.98 ms`, `groups.ts:isElementInGroup 3.66 ms`)!** |

---

## 3. Next Single-Shot Priorities (One User-Visible Fix Per Commit)

1. **Drag Shot 6d (`snapping.ts` direct SoA Step 0 cold build + stable Float64 LSD radix sort + hoisted pair loop + `selection.ts`/`groups.ts`)** — attacks the **clear #1 non-render bottleneck (`snapping.ts` `24.80 ms` self / `maybeCacheSnapData 19.22 ms` inclusive in Phase 3, sole remaining Step 0–1 spike)**!
2. **Confirmed User-Visible `[P1]` Correctness Queue (1 small atomic commit each)**:
   - `shape.ts` + `renderElement.ts`: key `ShapeCache` & `elementWithCanvasCache` on `canvasBackgroundColor` so outline arrowheads stay synced with PNG/SVG export after background color change/undo.
   - `dragElements.ts` (Finding 8) & `resizeElements.ts` (`rotateMultipleElements`): 2-pass bound-arrow updates + single batched `scene.triggerUpdate()` (fixes detached/corrupted elbow arrows on multi-select drag/rotate).
   - `bounds.ts` + `linearElementEditor.ts` + `utils.ts` (Finding 4): `versionNonce` & bound-text cache invalidation.
   - `actionHistory.tsx:31-43`: block mid-gesture `Ctrl+Z`/`Ctrl+Shift+Z` during Lasso-tool `isResizing`/`isRotating`/`isCropping` & linear point/focus drag.
3. **Final Verification & Multiplayer**: Full monorepo Vitest (`--minWorkers=1 --maxWorkers=2`) -> Multiplayer `reconcile.ts` (`C1–C6`).
