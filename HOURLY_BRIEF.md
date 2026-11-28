# Excalidraw Pro Evolution Lab — Hourly Brief (`HOURLY_BRIEF.md`)

> Updated: `2026-11-29 06:49 +08:00` | Branch: `ai-lab/excalidraw-pro` (base `master` `dabd83c`) | Working Tree: **Clean (0 uncommitted code files · 0 `.snap` diffs · 8/8 Lab Suites Committed)**

---

## 1. Latest Landed Commits (`#20` -> `#27`)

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

> **Push Status**: Commits up through `025ad5b` are pushed to `github/ai-lab/excalidraw-pro`. Local commits `ef8f96d..HEAD` are waiting on expired local GitHub credentials (`gh auth refresh -h github.com`).

---

## 2. Live `:16573` Large-Canvas Drag Measurements (`after_shot1b` `2be8459` vs `after_shot1` vs `after_23` vs `ab44af4` Baseline)

**Scene**: Deterministic `2,000` elements + `4` Frames + `25`-pt freedraw strokes on `http://127.0.0.1:16573` (3 uninstrumented Playwright Chromium trials + V8 CPU Profile; `:16573` killed immediately after capture).

### Export Byte-Exactness & Frame Health (`after_shot1b` `2be8459`, all 3 trials)
- **`.excalidraw` Export SHA-256**: `6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc` (**100% byte-for-byte identical** across baseline, `after_23`, `after_shot1`, and all 3 `after_shot1b` trials; `2,000` elements).
- **Errors & LongTasks**: `0` Console errors, `0` Page errors, `0` HTTP errors, **`0` LongTasks** across all 3 trials.
- **Uninstrumented `rAF` Health (all 3 phases, all 3 trials)**: **`0` dropped frames `> 33 ms`** (`0/0/0` in Phase 1, `0/0/0` in Phase 2, `0/0/0` in Phase 3; Phase 3 locked at `16.8 / 16.8 / 16.8 ms`!).
- **Visual Check**: `verify_16573_large_canvas_after_shot1b_final_t1.png` inspected — pixel-clean, 0 visual regressions.

### Uninstrumented 3-Trial `pointerMove` & `rAF` Progression
| Phase | Metric | Baseline (`ab44af4`) | `after_23` (`413ce23`) | `after_shot1` (`491ddbb`) | **`after_shot1b` (`2be8459`)** |
| --- | --- | :-: | :-: | :-: | :-: |
| **Phase 1** (30 steps, single rect into Frame, `zoom=1`) | `p50` | — | — | `16.53 / 16.64 / 16.33 ms` | **`16.71 / 16.52 / 16.59 ms`** |
| | `p95` | — | — | `19.66 / 24.86 / 30.00 ms` | **`22.41 / 42.92 / 23.36 ms`** |
| | `max` | — | — | `28.71 / 24.95 / 39.06 ms` | **`28.40 / 43.34 / 26.99 ms`** |
| | `rAF max` / `>33ms` | — | `16.8 ms` / `0` | `16.8 / 16.8 / 16.8 ms` / `0/0/0` | **`16.8 / 30.9 / 16.8 ms`** / **`0/0/0`** |
| **Phase 2** (15 steps, Frame resize across 2,000 els, `zoom=1`) | `p50` | — | — | `16.59 / 18.48 / 16.76 ms` | **`16.75 / 16.44 / 16.59 ms`** |
| | `p95` = `max` | — | — | `21.95 / 29.26 / 28.13 ms` | **`21.80 / 20.23 / 21.17 ms`** |
| | `rAF max` / `>33ms` | — | `16.8 ms` / `0` | `16.8 / 16.8 / 16.8 ms` / `0/0/0` | **`16.8 / 16.8 / 16.8 ms`** / **`0/0/0`** |
| **Phase 3** (20 steps, 40-el orange group across Frame, `zoom=0.35`, snap ON) | `p50` | — | `17.01 / 16.41 / 17.04 ms` | `17.70 / 17.98 / 19.65 ms` | **`16.88 / 17.10 / 17.43 ms`** |
| | `p95` | `26.29 ms` (1 trial) | `29.88 / 31.94 / 41.18 ms` | `32.75 / 31.30 / 46.53 ms` | **`24.58 / 25.03 / 37.95 ms`** |
| | `max` | `52.24 ms` | `40.05 / 35.52 / 42.95 ms` | `38.84 / 35.50 / 54.40 ms` | **`27.26 / 29.65 / 47.87 ms`** |
| | `totalDragWallMs` | — | — | `442.69 / 422.85 / 486.68 ms` | **`376.30 / 372.93 / 407.92 ms`** |
| | `rAF max` / `>33ms` | — | `16.8–16.9 ms` / `0` | `16.8 / 16.9 / 33.4 ms` / `0/0/2` | **`16.8 / 16.8 / 16.8 ms`** / **`0/0/0`** |

### V8 CPU Profile — Active JS Progression (`after_shot1b` `2be8459` vs `after_shot1` vs `after_23` vs Baseline)
| Phase | Baseline (`ab44af4`) | `after_22b` (`025ad5b`) | `after_23` (`413ce23`) | `after_shot1` (`491ddbb`) | **`after_shot1b` (`2be8459`)** | Key Reductions & New Top Buckets in `2be8459` |
| --- | :-: | :-: | :-: | :-: | :-: | --- |
| **Phase 1** (30 steps) | — | — | `244.40 ms` (`8.15 ms/step`) | `248.00 ms` (`8.27 ms/step`) | **`132.38 ms`** (`4.41 ms/step`, **`-46.6%`** vs `shot1`) | **`performWorkOnRoot`: `98.35 ms -> 29.84 ms` (`-69.7%`!)**, `react_ui`: `81.94 ms -> 29.76 ms` (`-63.7%`!), `renderCanvasesDirectly = 19.50 ms` live. **New #1 bottleneck: `getElementsAtPosition = 32.81 ms` (`24.8%`) via `getTopLayerFrameAtSceneCoords = 32.38 ms` (`24.5%`)!** |
| **Phase 2** (15 steps) | — | — | `116.41 ms` (`7.76 ms/step`) | `116.08 ms` (`7.74 ms/step`) | **`82.83 ms`** (`5.52 ms/step`, **`-28.6%`** vs `shot1`) | `performWorkOnRoot`: `52.61 ms -> 34.95 ms`; `rendering = 26.06 ms`; `frame_membership = 12.80 ms` |
| **Phase 3** (20 steps) | `481.56 ms` (`24.08 ms/step`) | `291.40 ms` (`14.57 ms/step`) | `250.85 ms` (`12.54 ms/step`) | `255.13 ms` (`12.76 ms/step`) | **`140.44 ms`** (`7.02 ms/step`, **`-45.0%`** vs `shot1`, **`-70.8%`** vs baseline!) | **`performWorkOnRoot`: `90.01 ms -> 27.59 ms` (`-69.3%`!)**, `react_ui`: `66.58 ms -> 20.16 ms` (`-69.7%`!). **Remaining top buckets: `rendering = 54.08 ms` (`38.5%`, `tryRenderWithDragBackdropCache = 29.92 ms` incl.), `getElementsAtPosition = 20.30 ms` (`14.5%`, `getTopLayerFrameAtSceneCoords = 19.31 ms`), `snapping = 19.62 ms` (`14.0%`), `getSelectedElements = 6.17 ms` self** |

---

## 3. Next Single-Shot Bottleneck (Clearly Exposed by `2be8459` Profile)

1. **Drag Shot 2 (`getTopLayerFrameAtSceneCoords`, Audit Finding 3)**: Now the **#1 single JS bottleneck in Phase 1 (`32.81 ms` / `24.8%`)** and **#2 in Phase 3 (`20.30 ms` / `14.5%`)** — replace the O(N) `getElementsAtPosition` full-scene hit scan (`App.tsx`) with a zero-alloc reverse top-down probe preserving exact `iframeLikes` order & `!isClippedByFrameAt` semantics, add parity tests in existing `largeCanvas.perf.test.ts` (0 new files), then immediately benchmark on `:16573`.
2. **Drag Shot 3 (`staticScene.ts` split-retaining / multi-slab drag backdrop cache, Audit Finding 2 + Finding 9)**: Eliminate Step 13 frame-crossing `overlayCanvas` re-bake (`tryRenderWithDragBackdropCache = 29.92 ms` / `21.3%` in Phase 3).
3. **Remaining strict audit correctness bundle** (Findings 1, 4, 8 in `MEMORY.md`) + full monorepo Vitest + Multiplayer `reconcile.ts` (`C1–C6`).
