# Excalidraw Pro Evolution Lab — Hourly Brief (`HOURLY_BRIEF.md`)

> Updated: `2026-11-29 08:11 +08:00` | Branch: `ai-lab/excalidraw-pro` (base `master` `dabd83c`) | Working Tree: **Clean (0 uncommitted code files · 0 `.snap` diffs · 8/8 Lab Suites Committed)**

---

## 1. Latest Landed Commits (`#20` -> `#28`)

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

> **Push Status**: Commits up through `025ad5b` are pushed to `github/ai-lab/excalidraw-pro`. Local commits `ef8f96d..HEAD` are waiting on expired local GitHub credentials (`gh auth refresh -h github.com`).

---

## 2. Live `:16573` Large-Canvas Drag Measurements (`after_shot2` `3df8a3e` vs `after_shot1b` vs `after_shot1` vs `after_23` vs `ab44af4` Baseline)

**Scene**: Deterministic `2,000` elements + `4` Frames + `25`-pt freedraw strokes on `http://127.0.0.1:16573` (3 uninstrumented Playwright Chromium trials + V8 CPU Profile; `:16573` killed immediately after capture).

### Export Byte-Exactness & Visual Health (`after_shot2` `3df8a3e`, all 3 trials)
- **`.excalidraw` Export SHA-256**: `6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc` (**100% byte-for-byte identical** across baseline, `after_23`, `after_shot1`, `after_shot1b`, and all 3 `after_shot2` trials; `2,000` elements).
- **Errors & LongTasks**: `0` Console errors, `0` Page errors, `0` HTTP errors, **`0` LongTasks** across all 3 trials.
- **Visual Check**: `verify_16573_large_canvas_after_shot2_t1.png` inspected — pixel-clean, 0 visual regressions.

### Uninstrumented 3-Trial `pointerMove` & `rAF` Progression
| Phase | Metric | `after_23` (`413ce23`) | `after_shot1` (`491ddbb`) | `after_shot1b` (`2be8459`) | **`after_shot2` (`3df8a3e`)** |
| --- | --- | :-: | :-: | :-: | :-: |
| **Phase 1** (30 steps, single rect into Frame, `zoom=1`) | `p50` | — | `16.53 / 16.64 / 16.33 ms` | `16.71 / 16.52 / 16.59 ms` | **`16.45 / 16.70 / 16.52 ms`** |
| | `p95` | — | `19.66 / 24.86 / 30.00 ms` | `22.41 / 42.92 / 23.36 ms` | **`32.48 / 22.65 / 21.31 ms`** |
| | `max` | — | `28.71 / 24.95 / 39.06 ms` | `28.40 / 43.34 / 26.99 ms` | **`57.89 / 25.26 / 29.61 ms`** |
| | `totalDragWallMs` | — | — | `569.6 / 586.0 / 566.1 ms` | **`667.83 / 548.59 / 532.61 ms`** |
| | `rAF max` / `>33ms` | `16.8 ms` / `0` | `16.8 / 16.8 / 16.8 ms` / `0/0/0` | `16.8 / 30.9 / 16.8 ms` / `0/0/0` | **`33.4 / 16.9 / 16.8 ms`** / **`2/0/0`** |
| **Phase 2** (15 steps, Frame resize across 2,000 els, `zoom=1`) | `p50` | — | `16.59 / 18.48 / 16.76 ms` | `16.75 / 16.44 / 16.59 ms` | **`16.72 / 17.10 / 16.77 ms`** |
| | `p95` = `max` | — | `21.95 / 29.26 / 28.13 ms` | `21.80 / 20.23 / 21.17 ms` | **`27.82 / 27.82 / 21.56 ms`** |
| | `rAF max` / `>33ms` | `16.8 ms` / `0` | `16.8 / 16.8 / 16.8 ms` / `0/0/0` | `16.8 / 16.8 / 16.8 ms` / `0/0/0` | **`16.8 / 16.7 / 16.8 ms`** / **`0/0/0`** |
| **Phase 3** (20 steps, 40-el orange group across Frame, `zoom=0.35`, snap ON) | `p50` | `17.01 / 16.41 / 17.04 ms` | `17.70 / 17.98 / 19.65 ms` | `16.88 / 17.10 / 17.43 ms` | **`16.84 / 16.93 / 16.82 ms`** |
| | `p95` | `29.88 / 31.94 / 41.18 ms` | `32.75 / 31.30 / 46.53 ms` | `24.58 / 25.03 / 37.95 ms` | **`50.88 / 28.24 / 49.86 ms`** |
| | `max` | `40.05 / 35.52 / 42.95 ms` | `38.84 / 35.50 / 54.40 ms` | `27.26 / 29.65 / 47.87 ms` | **`60.00 / 41.27 / 52.96 ms`** |
| | `totalDragWallMs` | — | `442.69 / 422.85 / 486.68 ms` | `376.30 / 372.93 / 407.92 ms` | **`456.43 / 388.92 / 423.12 ms`** |
| | `rAF max` / `>33ms` | `16.8–16.9 ms` / `0` | `16.8 / 16.9 / 33.4 ms` / `0/0/2` | `16.8 / 16.8 / 16.8 ms` / `0/0/0` | **`33.43 / 16.8 / 33.4 ms`** / **`2/0/1`** |

> **Per-Step Anatomy (`after_shot2`)**: Warmed Phase 1 (Trials 2–3) hits `p95 = 22.65 / 21.31 ms`, `max = 25.26 / 29.61 ms`, `0/0` dropped frames `>33ms`, and `-30 ms` total drag wall time vs `shot1b`. In Phase 3, steady-state Steps 2–12 & 16–19 lock cleanly at `15.6–17.4 ms` (60Hz VSync), while **Steps 0–1 (`28–60 ms`, initial 2,000-el `tryRenderWithDragBackdropCache` bake + drag-start React commit)** and **Steps 13–15 (`22–37 ms`, frame-crossing `overlayCanvas` re-bake)** dominate 100% of `p95`/`max` spikes.

### V8 CPU Profile — Hit-Testing Elimination & Remaining Hotspots (`after_shot2` `3df8a3e` vs `after_shot1b` `2be8459`)
| Phase | Metric / Bucket | `after_shot1b` (`2be8459`) | **`after_shot2` (`3df8a3e`)** | Analysis |
| --- | --- | :-: | :-: | --- |
| **Phase 1** (30 steps) | `getElementsAtPosition` (incl.) | `32.81 ms` (`24.8%`) | **`0 ms` (eliminated)** | Removed from `getTopLayerFrameAtSceneCoords` completely |
| | `getTopLayerFrameAtSceneCoords` | `32.38 ms` incl. (`24.5%`) | **`2.89 ms` self (`1.6%`)** (off top-18 incl.) | **~15× relative share reduction** (`24.5% -> 1.6%`) |
| | `hitElement` / `hitElementItself` (incl.) | `29.14 ms` / `22.98 ms` | **off top-18 (eliminated)** | Zero-alloc `canPossiblyHitElement` + `isPointInRotatedBounds` |
| | `geometry_bounds` bucket | `24.18 ms` (`18.3%`) | **`14.71 ms` (`8.4%`)** | **`-39.2%` abs / `-54%` rel** even under ~1.35× host CPU scaling |
| | Total `activeJsMs` (raw)* | `132.38 ms` | `175.87 ms` | *Untouched `performWorkOnRoot`/`rendering` ran ~1.4× slower during capture |
| **Phase 2** (15 steps) | Total `activeJsMs` (raw)* | `82.83 ms` | `110.25 ms` | *Untouched control phase (`react_ui`/`rendering`/`frame_membership` all +33% host CPU scaling) |
| **Phase 3** (20 steps) | `getElementsAtPosition` (incl.) | `20.30 ms` (`14.5%`) | **`0 ms` (eliminated)** | Removed from `getTopLayerFrameAtSceneCoords` completely |
| | `getTopLayerFrameAtSceneCoords` | `19.31 ms` incl. (`13.8%`) | **`3.10 ms` self (`1.2%`)** (off top-18 incl.) | **~11× relative share reduction** (`13.8% -> 1.2%`) |
| | `geometry_bounds` bucket | `14.08 ms` (`10.0%`) | **`4.14 ms` (`1.6%`)** | **`-70.6%` abs / `-84%` rel** even under ~2× host CPU scaling |
| | **`tryRenderWithDragBackdropCache` (incl.)** | `29.92 ms` (`21.3%`) | **`62.03 ms` (`24.0%`, #1 hotspot!)** | **`rendering = 101.70 ms` (`39.4%`)** via `renderPaintableElement`/`renderPaintableSlice` |
| | `snapping` bucket | `19.62 ms` (`14.0%`) | `42.43 ms` (`16.4%`, #3 hotspot) | `collectVerticalGapSnaps`, `computeVisibleGapsFromGroups`, `vectorFromPoint`/`pointFrom` |
| | Total `activeJsMs` (raw)* | `140.44 ms` | `258.42 ms` | *Untouched `performWorkOnRoot` (`27.59 -> 53.92 ms`) & `snapping` (`19.62 -> 42.43 ms`) both scaled ~2.0× during capture; hit-test share collapsed from `14.5% -> 1.2%` |

---

## 3. Next Single-Shot Bottleneck (Clearly Exposed by `3df8a3e` Profile)

1. **Drag Shot 3 (`staticScene.ts` split-retaining / multi-slab drag backdrop cache, Audit Finding 2 + Finding 9 `renderElement.ts` null-safe `context.getTransform?.()`)**: Now the undisputed **#1 single JS hotspot in Phase 3 (`tryRenderWithDragBackdropCache = 24.0%`, `rendering = 39.4%`)** and direct cause of Phase 3's **Steps 0–1 & Steps 13–15 `p95`/`max` spikes (`28–60 ms`)** — eliminate full `overlayCanvas` re-bakes on frame-crossing / z-span shifts and bound-arrow z-span collapse, verify & commit cleanly, then immediately benchmark on `:16573`.
2. **Drag Shot 4 (if `pointerMove` `p95 > 16 ms` or `max > 33 ms`)**: `snapping.ts` static max-segment tree + zero-alloc gap/vector helpers (`snapping = 16.4%` in Phase 3) + `getSelectedElements` (`5.0%` P1 / `2.7%` P3).
3. **Remaining strict audit correctness bundle** (Findings 1, 4, 8 in `MEMORY.md`) + full monorepo Vitest + Multiplayer `reconcile.ts` (`C1–C6`).
