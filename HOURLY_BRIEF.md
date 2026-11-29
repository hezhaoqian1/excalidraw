# Excalidraw Pro Evolution Lab — Hourly Brief (`HOURLY_BRIEF.md`)

> Updated: `2026-11-29 13:17 +08:00` | Branch: `ai-lab/excalidraw-pro` (base `master` `dabd83c`) | Working Tree: **Clean (0 uncommitted code files · 0 `.snap` diffs · 8/8 Lab Suites Committed)**

---

## 1. Latest Landed Commits (`#20` -> `#32`)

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

> **Push Status**: Commits up through `025ad5b` are pushed to `github/ai-lab/excalidraw-pro`. Local commits `ef8f96d..HEAD` (19 commits) are waiting on expired local GitHub credentials (`gh auth refresh -h github.com`).

---

## 2. Live `:16573` Large-Canvas Drag Measurements (`after_shot5` `cf69ea6` vs `after_shot4` `8d911d3` vs `after_shot3`)

**Scene**: Deterministic `2,000` elements + `4` Frames + `25`-pt freedraw strokes on `http://127.0.0.1:16573` (3 uninstrumented Playwright Chromium trials + V8 CPU Profile; `:16573` killed immediately after capture, `PORT_16573_OPEN=False`).

### Export Byte-Exactness & Visual Check (`after_shot5` `cf69ea6`, all 3 trials)
- **`.excalidraw` Export SHA-256**: `6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc` (**100% byte-for-byte identical** across baseline, `after_23`, `after_shot1`–`after_shot4`, and all 3 `after_shot5` trials; `2,000` elements).
- **Errors & LongTasks**: `0` Console errors, `0` Page errors, `0` HTTP errors, **`0` LongTasks** across all 3 trials.
- **Visual Check**: `verify_16573_large_canvas_after_shot5_t1.png` inspected — pixel-clean, 0 visual regressions (Frame names, 40-el orange group, and blue rect all rendered cleanly).

### Uninstrumented 3-Trial `pointerMove` & `rAF` Progression
| Phase | Metric | `after_shot3` (`994f509`) | `after_shot4` (`8d911d3`)* | **`after_shot5` (`cf69ea6`)** |
| --- | --- | :-: | :-: | :-: |
| **Phase 1** (30 steps, single rect into Frame, `zoom=1`) | `p50` | `16.74 / 16.64 / 16.05 ms` | `52.69* / 18.78* / 16.44 ms` | **`19.00 / 16.38 / 17.15 ms`** |
| | `p95` | `31.66 / 33.30 / 51.54 ms` | `85.15* / 44.20* / 32.60 ms` | **`50.09 / 17.97 / 30.74 ms`** |
| | `max` | `52.10 / 33.96 / 55.01 ms` | `86.84* / 78.62* / 35.37 ms` | **`50.86 / 18.21 / 40.79 ms`** |
| | `rAF max` / `>33ms` | `30.0 / 16.8 / 31.0 ms` / `0/0/0` | `83.5* / 33.4* / 16.8 ms` / `27*/3*/0` | **`33.4 / 16.8 / 33.4 ms`** / `1/0/2` |
| **Phase 2** (15 steps, Frame resize across 2,000 els, `zoom=1`) | `p50` | `16.92 / 16.52 / 16.35 ms` | `95.05* / 17.36* / 16.45 ms` | **`18.84 / 16.62 / 16.98 ms`** |
| | `p95` = `max` | `29.05 / 26.87 / 26.14 ms` | `160.55* / 45.75* / 22.37 ms` | `70.19 / 29.69 / 30.99 ms` (Steps 2–14 steady-state `15.8–17.7 ms`) |
| | `rAF max` / `>33ms` | `16.9 / 16.8 / 16.8 ms` / `0/0/0` | `133.4* / 50.1* / 16.8 ms` / `12*/6*/0` | **`66.7 / 16.8 / 16.8 ms`** / `1/0/0` |
| **Phase 3** (20 steps, 40-el orange group across Frame, `zoom=0.35`, snap ON) | `p50` | `16.71 / 16.83 / 16.99 ms` | `57.25* / 38.03* / 16.89 ms` | **`16.82 / 17.01 / 17.19 ms`** |
| | `p95` | `37.66 / 50.54 / 42.23 ms` | `82.78* / 56.39* / 32.90 ms` | **`33.99 / 29.30 / 46.62 ms`** |
| | `max` | `46.52 / 52.81 / 44.93 ms` | `103.09* / 65.54* / 37.32 ms` | **`39.28 / 37.33 / 57.32 ms`** (strictly Step 0–1 cold build; Step 13 frame-cross `21.45/21.62/21.72 ms`) |
| | `rAF max` / `>33ms` | `16.9 / 31.03 / 16.8 ms` / `0/0/0` | `100.1* / 66.8* / 16.8 ms` / `15*/13*/0` | **`16.8 / 16.8 / 16.8 ms` / `0/0/0`** |

> **Shot 5 Highlights**:
> - **Phase 1 Trial 2 achieved `p95 = 17.97 ms` / `max = 18.21 ms` across all 30 steps** (first time every single step including frame-crossing stayed `<18.3 ms`!).
> - **Phase 2 `react_ui` share dropped nearly in HALF: `35.9%` (`performWorkOnRoot 40.4%`) -> `19.8%` (`performWorkOnRoot 26.5%`, Step 0 + `pointerUp` only)**, with steady-state resize Steps 2–14 locked at `15.8–17.7 ms` (`0` dropped frames in T2 & T3).
> - **Phase 3 locked `16.8 ms` `rAF max` (`0/0/0` dropped frames) across ALL 3 trials**, `react_ui` dropped to **`19.7%`** (`performWorkOnRoot` only on Step 0 & `pointerUp`), and Step 13 frame-crossing dropped to **`21.45–21.72 ms`** (down from `36.83 ms` pre-Shot 3).

### V8 CPU Profile — Shot 5 Breakdown & New #1 Hotspots (`after_shot5` `cf69ea6`)
| Phase | Bucket / Top Self Function | `after_shot4` (`8d911d3`) | **`after_shot5` (`cf69ea6`)** | Next Bottleneck Exposed |
| --- | --- | :-: | :-: | --- |
| **Phase 1** (30 steps) | `react_ui` share | `27.4%` (`performWorkOnRoot 28.7%`) | **`25.1%` (`performWorkOnRoot 24.8%`)** | Step 0 + `pointerUp` only (0 mid-drag React commits) |
| | **#1 Self**: `isElementInViewport` | `6.33 ms` (`4.9%`) | **`9.36 ms` (`4.7%`)** | `Renderer.getVisibleCanvasElements` scans all 2,000 els every move |
| | **#2 Self**: `getSelectedElements` | `6.40 ms` (`4.9%`) | **`8.32 ms` (`4.2%`)** | Uncached 2,000-el scans in UI/standalone callers |
| **Phase 2** (15 steps) | **`react_ui` share** | `35.9%` (`performWorkOnRoot 40.4%`) | **`19.8%` (`performWorkOnRoot 26.5%`)** | **Nearly cut in HALF!** |
| | **New #1 Non-Render**: `frame_membership` (`elementsOverlappingBBox`) | `15.58 ms` (`16.2%`) | **`34.02 ms` (`24.4%`; `elementsOverlappingBBox 7.70 ms` self)** | Now the #1 JS bottleneck during Frame resize! |
| **Phase 3** (20 steps) | `react_ui` share | `23.9%` | **`19.7%`** | Step 0 + `pointerUp` only |
| | **#1 Self**: `isElementInViewport` | — | **`11.55 ms` (`4.9%`)** | Same `Renderer.getVisibleCanvasElements` 2,000-el scan every move |
| | **#2 Self**: `getSelectedElements` | `6.10 ms` (`3.9%`) | **`10.51 ms` (`4.4%`)** | Same uncached 2,000-el scans |
| | `snapping` bucket (Step 0 cold build) | `28.88 ms` (`18.7%`) | **`39.21 ms` (`16.5%`)** | Step 0 `computeVisibleGapsFromGroups` (`6.63 ms` self) + JS sort -> sole Step 0–1 spike! |

---

## 3. Next Single-Shot Priorities (One User-Visible Fix Per Commit)

1. **SVG Export `[P1]` Regression Fix (from `c3ee297` — found by 4-domain audit `d1c64878`)**: `staticSvgScene.ts:439-481` `fitsLegacyBounds` clips upper half & arrowhead wings of top/left-edge horizontal/vertical labeled arrows at `padding: 0`.
2. **Drag Shot 6a (`Renderer.ts` incremental viewport visibility cache + scalar `isElementInViewport`)**: Directly eliminates the **#1 self-time function in BOTH Phase 1 (`9.36 ms`) and Phase 3 (`11.55 ms`)** (`60,000 -> ~2,030` calls/drag, `-96.6%`).
3. **4-Domain Audit `[P1]` Correctness Fixes (1 atomic commit each)**:
   - `actionHistory.tsx:31-43`: block mid-gesture `Ctrl+Z`/`Ctrl+Shift+Z` during `isResizing`/`isRotating`/`isCropping` (prevents undo/redo & geometry corruption).
   - `dragElements.ts` (Finding 8) + `resizeElements.ts` (`rotateMultipleElements`): 2-pass bound-arrow updates + single batched `scene.triggerUpdate()` (fixes detached/corrupted elbow arrows on multi-select drag/rotate).
   - `bounds.ts` + `linearElementEditor.ts` + `utils.ts` (Finding 4): `versionNonce` & bound-text cache invalidation.
   - `shape.ts` + `renderElement.ts`: key `ShapeCache` & `elementWithCanvasCache` on `canvasBackgroundColor` so outline arrowheads stay synced with PNG/SVG export.
4. **Drag Shot 6b (`snapping.ts` direct SoA Step 0 cold build + `getSelectedElements` + `bounds.ts` `elementsOverlappingBBox` pre-reject)** -> Full monorepo Vitest (`--minWorkers=1 --maxWorkers=2`) -> Multiplayer `reconcile.ts` (`C1–C6`).
