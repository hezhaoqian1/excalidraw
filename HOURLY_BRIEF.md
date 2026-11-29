# Excalidraw Pro Evolution Lab — Hourly Brief (`HOURLY_BRIEF.md`)

> Updated: `2026-11-29 14:17 +08:00` | Branch: `ai-lab/excalidraw-pro` (base `master` `dabd83c`) | Working Tree: **Clean (0 uncommitted code files · 0 `.snap` diffs · 8/8 Lab Suites Committed)**

---

## 1. Latest Landed Commits (`#20` -> `#33`)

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

> **Push Status**: Commits up through `025ad5b` are pushed to `github/ai-lab/excalidraw-pro`. Local commits `ef8f96d..HEAD` (21 commits) are waiting on expired local GitHub credentials (`gh auth refresh -h github.com`).

---

## 2. Live `:16573` Large-Canvas Drag Measurements (`after_shot6a` `9709f96` vs `after_shot5` `cf69ea6` vs `after_shot3`)

**Scene**: Deterministic `2,000` elements + `4` Frames + `25`-pt freedraw strokes on `http://127.0.0.1:16573` (3 uninstrumented Playwright Chromium trials + V8 CPU Profile; `:16573` killed immediately after capture, `PORT_16573_OPEN=False`).

### Export Byte-Exactness & Visual Check (`after_shot6a` `9709f96`, all 3 trials)
- **`.excalidraw` Export SHA-256**: `6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc` (**100% byte-for-byte identical** across baseline, `after_23`, `after_shot1`–`after_shot5`, and all 3 `after_shot6a` trials; `2,000` elements).
- **Errors & LongTasks**: `0` Console errors, `0` Page errors, `0` HTTP errors, **`0` LongTasks** across all 3 trials.
- **Visual Check**: `verify_16573_large_canvas_after_shot6a_t1.png` inspected — pixel-clean, 0 visual regressions.

### Uninstrumented 3-Trial `pointerMove` & `rAF` Progression
| Phase | Metric | `after_shot3` (`994f509`) | `after_shot5` (`cf69ea6`) | **`after_shot6a` (`9709f96`)** |
| --- | --- | :-: | :-: | :-: |
| **Phase 1** (30 steps, single rect into Frame, `zoom=1`) | `p50` | `16.74 / 16.64 / 16.05 ms` | `19.00 / 16.38 / 17.15 ms` | **`16.16 / 17.91 / 17.44 ms`** |
| | `p95` | `31.66 / 33.30 / 51.54 ms` | `50.09 / 17.97 / 30.74 ms` | `55.60 / 69.51 / 36.70 ms` |
| | `max` | `52.10 / 33.96 / 55.01 ms` | `50.86 / 18.21 / 40.79 ms` | `60.99 / 78.27 / 62.73 ms` |
| | `rAF max` / `>33ms` | `30.0 / 16.8 / 31.0 ms` / `0/0/0` | `33.4 / 16.8 / 33.4 ms` / `1/0/2` | `50.0 / 66.9 / 45.7 ms` / `3/2/2` |
| **Phase 2** (15 steps, Frame resize across 2,000 els, `zoom=1`) | `p50` | `16.92 / 16.52 / 16.35 ms` | `18.84 / 16.62 / 16.98 ms` | **`16.99 / 16.77 / 17.30 ms`** |
| | `p95` = `max` | `29.05 / 26.87 / 26.14 ms` | `70.19 / 29.69 / 30.99 ms` | **`28.14 / 38.49 / 27.39 ms`** (steady-state `10.8–19.9 ms`) |
| | `rAF max` / `>33ms` | `16.9 / 16.8 / 16.8 ms` / `0/0/0` | `66.7 / 16.8 / 16.8 ms` / `1/0/0` | **`16.9 / 16.9 / 16.9 ms` / `0/0/0`** |
| **Phase 3** (20 steps, 40-el orange group across Frame, `zoom=0.35`, snap ON) | `p50` | `16.71 / 16.83 / 16.99 ms` | `16.82 / 17.01 / 17.19 ms` | **`16.50 / 16.23 / 17.16 ms`** |
| | `p95` | `37.66 / 50.54 / 42.23 ms` | `33.99 / 29.30 / 46.62 ms` | **`43.43 / 23.40 / 47.83 ms`** |
| | `max` | `46.52 / 52.81 / 44.93 ms` | `39.28 / 37.33 / 57.32 ms` | **`59.73 / 33.18 / 54.90 ms`** (strictly Step 0–1 cold build; T2 new all-time best!) |
| | `rAF max` / `>33ms` | `16.9 / 31.03 / 16.8 ms` / `0/0/0` | `16.8 / 16.8 / 16.8 ms` / `0/0/0` | `33.3 / 16.8 / 33.4 ms` / `1/0/1` |

### V8 CPU Profile — Shot 6a Breakdown & New #1 Hotspots (`after_shot6a` `9709f96` vs `after_shot5` `cf69ea6`)
| Phase | Metric / Top Self Function | `after_shot5` (`cf69ea6`) | **`after_shot6a` (`9709f96`)** | Delta & Next Bottleneck Exposed |
| --- | --- | :-: | :-: | --- |
| **Phase 1** (30 steps) | **Total `activeJsMs`** (`perStep`) | `198.31 ms` (`6.61 ms/step`) | **`169.94 ms` (`5.66 ms/step`)** | **`-14.3%`** |
| | `isElementInViewport` (self) | `9.36 ms` (`#1`, `4.7%`) | **Gone (`<2.1 ms`)** | **Eliminated!** (`getBounds` also fell `8.23 -> 2.55 ms`, `-69.0%`!) |
| | `getSelectedElements` (self) | `8.32 ms` (`4.2%`) | `5.99 ms` (`3.5%`) | Now `#2` user self-time (`selection.ts:87`) |
| | `setElementShapesCacheEntry` (self) | — | **`18.34 ms` (`10.8%`)** | New Phase 1 `#1` self (`utils.ts:51` hit-test shape cache churn) |
| **Phase 2** (15 steps) | **Total `activeJsMs`** (`perStep`) | `139.67 ms` (`9.31 ms/step`) | **`98.23 ms` (`6.55 ms/step`)** | **`-29.7%`!!** (`rAF max = 16.9 ms`, `0/0/0` dropped frames across all 3 trials!) |
| | `isElementInViewport` / `getBounds` (self) | `4.93 ms` / `6.45 ms` | **`1.66 ms` / Gone (`<1.3 ms`)** | **`-66.3%` / `-80%+`** |
| | **New #1 Non-Render**: `frame_membership` | `34.02 ms` (`24.4%`) | **`20.86 ms` (`21.2%`)** | `isBoundToContainer 4.82 ms` + `elementsOverlappingBBox 4.58 ms` |
| **Phase 3** (20 steps) | **Total `activeJsMs`** (`perStep`) | `237.36 ms` (`11.87 ms/step`) | **`195.67 ms` (`9.78 ms/step`)** | **`-17.6%`!!** (T2 `p95=23.40 ms, max=33.18 ms`, new all-time best!) |
| | `isElementInViewport` (self) | `11.55 ms` (`#1`, `4.9%`) | **Gone (`<2.4 ms`)** | **Eliminated!** |
| | **New #1 Self**: `getSelectedElements` | `10.51 ms` (`4.4%`) | **`11.41 ms` (`5.8%`)** | **Now #1 self-time function in Phase 3 (`selection.ts:87`)!** |
| | `snapping` bucket (Step 0 cold build) | `39.21 ms` (`16.5%`) | **`31.97 ms` (`16.3%`)** | `getReferenceSnapPointsAndVisibleGaps 5.28 ms` + `computeVisibleGapsFromGroups 5.17 ms` -> sole Step 0–1 spike! |

---

## 3. Next Single-Shot Priorities (One User-Visible Fix Per Commit)

1. **Drag Shot 6b (`getSelectedElements` O(1) fast path + bitmask `Scene` cache + hot UI panel routing)** OR **Drag Shot 6c (`snapping.ts` direct SoA Step 0 cold build + radix sort)**:
   - `getSelectedElements` is now the **#1 self-time function in Phase 3 (`11.41 ms`, `5.8%`)**, #2 in Phase 1 (`5.99 ms`), and #4 in Phase 2 (`3.25 ms`).
   - `snapping.ts` Step 0 cold build (`31.97 ms`) is the **sole cause of the Phase 3 Step 0–1 `33–59 ms` spike**.
   - `bounds.ts:elementsOverlappingBBox` (`frame_membership 20.86 ms`, `21.2%`) is the **#1 non-render JS cost in Phase 2 Frame resize**.
2. **Confirmed User-Visible `[P1]` Correctness Queue (1 small atomic commit each)**:
   - `shape.ts` + `renderElement.ts`: key `ShapeCache` & `elementWithCanvasCache` on `canvasBackgroundColor` so outline arrowheads stay synced with PNG/SVG export after background color change/undo.
   - `dragElements.ts` (Finding 8) & `resizeElements.ts` (`rotateMultipleElements`): 2-pass bound-arrow updates + single batched `scene.triggerUpdate()` (fixes detached/corrupted elbow arrows on multi-select drag/rotate).
   - `bounds.ts` + `linearElementEditor.ts` + `utils.ts` (Finding 4): `versionNonce` & bound-text cache invalidation.
   - `actionHistory.tsx:31-43`: block mid-gesture `Ctrl+Z`/`Ctrl+Shift+Z` during Lasso-tool `isResizing`/`isRotating`/`isCropping` & linear point/focus drag.
   *(Note: verified earlier audit item on `staticSvgScene.ts` `fitsLegacyBounds` is NOT a clipping bug inside standard `viewBox="0 0 W H"`, and native `export.test.ts:312-331` explicitly asserts legacy bounds — skipped cleanly.)*
3. **Final Verification & Multiplayer**: Full monorepo Vitest (`--minWorkers=1 --maxWorkers=2`) -> Multiplayer `reconcile.ts` (`C1–C6`).
