# Excalidraw Pro Evolution Lab — Hourly Brief (`HOURLY_BRIEF.md`)

> Updated: `2026-11-29 09:31 +08:00` | Branch: `ai-lab/excalidraw-pro` (base `master` `dabd83c`) | Working Tree: **Clean (0 uncommitted code files · 0 `.snap` diffs · 8/8 Lab Suites Committed)**

---

## 1. Latest Landed Commits (`#20` -> `#29`)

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

> **Push Status**: Commits up through `025ad5b` are pushed to `github/ai-lab/excalidraw-pro`. Local commits `ef8f96d..HEAD` are waiting on expired local GitHub credentials (`gh auth refresh -h github.com`).

---

## 2. Live `:16573` Large-Canvas Drag Measurements (`after_shot3` `994f509` vs `after_shot2` vs `after_shot1b` vs `after_shot1`)

**Scene**: Deterministic `2,000` elements + `4` Frames + `25`-pt freedraw strokes on `http://127.0.0.1:16573` (3 uninstrumented Playwright Chromium trials + V8 CPU Profile; `:16573` killed immediately after capture).

### Export Byte-Exactness, Frame Health & Visual Check (`after_shot3` `994f509`, all 3 trials)
- **`.excalidraw` Export SHA-256**: `6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc` (**100% byte-for-byte identical** across baseline, `after_23`, `after_shot1`, `after_shot1b`, `after_shot2`, and all 3 `after_shot3` trials; `2,000` elements).
- **Errors & LongTasks**: `0` Console errors, `0` Page errors, `0` HTTP errors, **`0` LongTasks** across all 3 trials.
- **Uninstrumented `rAF` Health (all 3 phases × all 3 trials = 9 phase runs)**: **`0` dropped frames `> 33 ms`** (`0/0/0` in Phase 1, `0/0/0` in Phase 2, **`0/0/0` in Phase 3** — improved from `2/0/0` & `2/0/1` in `after_shot2`!).
- **Visual Check**: `verify_16573_large_canvas_after_shot3_t1.png` inspected — pixel-clean, 0 visual regressions.

### Uninstrumented 3-Trial `pointerMove` & `rAF` Progression
| Phase | Metric | `after_shot1` (`491ddbb`) | `after_shot1b` (`2be8459`) | `after_shot2` (`3df8a3e`) | **`after_shot3` (`994f509`)** |
| --- | --- | :-: | :-: | :-: | :-: |
| **Phase 1** (30 steps, single rect into Frame, `zoom=1`) | `p50` | `16.53 / 16.64 / 16.33 ms` | `16.71 / 16.52 / 16.59 ms` | `16.45 / 16.70 / 16.52 ms` | **`16.74 / 16.64 / 16.05 ms`** |
| | `p95` | `19.66 / 24.86 / 30.00 ms` | `22.41 / 42.92 / 23.36 ms` | `32.48 / 22.65 / 21.31 ms` | **`31.66 / 33.30 / 51.54 ms`** |
| | `max` | `28.71 / 24.95 / 39.06 ms` | `28.40 / 43.34 / 26.99 ms` | `57.89 / 25.26 / 29.61 ms` | **`52.10 / 33.96 / 55.01 ms`** |
| | `totalDragWallMs` | — | `569.6 / 586.0 / 566.1 ms` | `667.83 / 548.59 / 532.61 ms` | **`550.81 / 534.53 / 632.94 ms`** |
| | `rAF max` / `>33ms` | `16.8 / 16.8 / 16.8 ms` / `0/0/0` | `16.8 / 30.9 / 16.8 ms` / `0/0/0` | `33.4 / 16.9 / 16.8 ms` / `2/0/0` | **`30.0 / 16.8 / 31.0 ms`** / **`0/0/0`** |
| **Phase 2** (15 steps, Frame resize across 2,000 els, `zoom=1`) | `p50` | `16.59 / 18.48 / 16.76 ms` | `16.75 / 16.44 / 16.59 ms` | `16.72 / 17.10 / 16.77 ms` | **`16.92 / 16.52 / 16.35 ms`** |
| | `p95` = `max` | `21.95 / 29.26 / 28.13 ms` | `21.80 / 20.23 / 21.17 ms` | `27.82 / 27.82 / 21.56 ms` | **`29.05 / 26.87 / 26.14 ms`** |
| | `rAF max` / `>33ms` | `16.8 / 16.8 / 16.8 ms` / `0/0/0` | `16.8 / 16.8 / 16.8 ms` / `0/0/0` | `16.8 / 16.7 / 16.8 ms` / `0/0/0` | **`16.9 / 16.8 / 16.8 ms`** / **`0/0/0`** |
| **Phase 3** (20 steps, 40-el orange group across Frame, `zoom=0.35`, snap ON) | `p50` | `17.70 / 17.98 / 19.65 ms` | `16.88 / 17.10 / 17.43 ms` | `16.84 / 16.93 / 16.82 ms` | **`16.71 / 16.83 / 16.99 ms`** |
| | `p95` | `32.75 / 31.30 / 46.53 ms` | `24.58 / 25.03 / 37.95 ms` | `50.88 / 28.24 / 49.86 ms` | **`37.66 / 50.54 / 42.23 ms`** |
| | `max` | `38.84 / 35.50 / 54.40 ms` | `27.26 / 29.65 / 47.87 ms` | `60.00 / 41.27 / 52.96 ms` | **`46.52 / 52.81 / 44.93 ms`** |
| | `Steps 13–15` (frame crossing) | — | — | `36.83 / 22.34 / 27.37 ms` max | **`24.26 / 22.46 / 22.83 ms` max** |
| | `totalDragWallMs` | `442.69 / 422.85 / 486.68 ms` | `376.30 / 372.93 / 407.92 ms` | `456.43 / 388.92 / 423.12 ms` | **`419.44 / 423.53 / 439.38 ms`** |
| | `rAF max` / `>33ms` | `16.8 / 16.9 / 33.4 ms` / `0/0/2` | `16.8 / 16.8 / 16.8 ms` / `0/0/0` | `33.43 / 16.8 / 33.4 ms` / `2/0/1` | **`16.9 / 31.03 / 16.8 ms`** / **`0/0/0`** |

### V8 CPU Profile — Shot 3 Reductions & Remaining Hotspots (`after_shot3` `994f509` vs `after_shot2` `3df8a3e`)
| Phase | Metric / Function | `after_shot2` (`3df8a3e`) | **`after_shot3` (`994f509`)** | Delta / Analysis |
| --- | --- | :-: | :-: | --- |
| **Phase 3** (20 steps, comparable host clock) | Total `activeJsMs` | `258.42 ms` (`12.92 ms/step`) | **`236.96 ms`** (`11.85 ms/step`) | **`-8.3%`** (`-21.46 ms`) |
| | `renderPaintableSlice` (incl.) | `47.33 ms` (`18.3%`) | **`39.45 ms` (`16.6%`)** | **`-16.6%`** (`-7.88 ms`; Step 13 frame-crossing re-bake eliminated to 0) |
| | `renderPaintableElement` (incl.) | `53.49 ms` (`20.7%`) | **`46.12 ms` (`19.5%`)** | **`-13.8%`** (`-7.37 ms`) |
| | `_renderStaticScene` / `tryRenderWithDragBackdropCache` (incl.) | `70.71 ms` / `62.03 ms` | **`64.24 ms` / `56.77 ms`** | **`-9.2%` / `-8.5%`**; remaining bake is strictly Step 0–1 cold bake + 20×40 live dragged els |
| | **`performWorkOnRoot` (incl.)** | `53.92 ms` (`20.9%`) | **`63.46 ms` (`26.8%`, #1 hotspot!)** | React commits on Step 0 (`selectedElementsAreBeingDragged`), Step 13 (`frameToHighlight`), & pointerUp |
| | `snapping` bucket | `42.43 ms` (`16.4%`) | **`39.52 ms` (`16.7%`, #3 hotspot)** | `collectVerticalGapSnaps` (`4.89 ms`), `vectorFromPoint` (`4.45 ms`), `buildGapIntervalIndex` (`3.27 ms`) |
| **Phase 1** (30 steps) | Total `activeJsMs` | `175.87 ms` | `184.52 ms` | `performWorkOnRoot = 47.52 ms (25.8%)`, `_renderStaticScene = 23.54 ms (12.8%)`, `snapping = 18.19 ms (9.9%)` |

> **Per-Step Anatomy (`after_shot3`)**: Frame-crossing Steps 13–15 dropped cleanly to `11–24 ms` across all 3 trials (`0/0/0` dropped `rAF` frames!), leaving **Step 0–1 (`37–53 ms`, `SnapCache` cold build + Step 0 React `performWorkOnRoot` + cold backdrop bake)** and **Step 13's `~22 ms` React commit (`updateFrameToHighlight`)** as the sole remaining causes of `pointerMove > 16 ms`.

---

## 3. Next Single-Shot Bottleneck (Clearly Exposed by `994f509` Profile)

1. **Drag Shot 4 (`snapping.ts` static implicit max-segment tree + zero-alloc gap/vector snapping, Audit Finding 6)**: Now `snapping` is `39.52 ms` (`16.7%`) in Phase 3 and `18.19 ms` (`9.9%`) in Phase 1 (including Step 0 cold `SnapCache` build `buildGapIntervalIndex` + `collectVerticalGapSnaps` + `vectorFromPoint` allocations) — replace `prefixMaxOverlapEnd` with a static implicit max-segment tree (`O(log M + K)`) and eliminate per-candidate `vectorFromPoint`/`pointFrom` allocations during gap & point snapping, verify & commit cleanly, then measure on `:16573`.
2. **Drag Shot 5 (if `Step 13` `~22 ms` React commit still leaves `p95 > 16 ms`)**: Direct `frameToHighlight` fast path (mirroring `directSnapLines` from Shot 1b so `frameToHighlight` flips bypass `App` React re-render during steady-state drag).
3. **Remaining strict audit correctness bundle** (Findings 1, 4, 8 in `MEMORY.md`) + full monorepo Vitest + Multiplayer `reconcile.ts` (`C1–C6`).
