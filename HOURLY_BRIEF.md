# Excalidraw Pro Evolution Lab — Hourly Brief (`HOURLY_BRIEF.md`)

> Updated: `2026-11-29 03:33 +08:00` | Branch: `ai-lab/excalidraw-pro` (base `master` `dabd83c`) | Working Tree: **Clean (0 uncommitted code files · 0 `.snap` diffs · 8/8 Lab Suites Committed)**

---

## 1. Latest Landed Commits (`#20` -> `#26`)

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

> **Push Status**: Commits up through `025ad5b` are pushed to `github/ai-lab/excalidraw-pro`. Local commits `ef8f96d..491ddbb` are waiting on expired local GitHub credentials (`gh auth refresh -h github.com`).

---

## 2. Last Measured Live `:16573` Large-Canvas Drag Numbers (`after_23` `413ce23` vs `after_22b` vs `ab44af4` Baseline)

**Scene**: Deterministic `2,000` elements + `4` Frames + `25`-pt freedraw strokes on `http://127.0.0.1:16573` (3 uninstrumented Playwright Chromium trials + V8 CPU Profile; `:16573` killed immediately after capture).

### Export Byte-Exactness & Frame Health (`after_23`, all 3 trials)
- **`.excalidraw` Export SHA-256**: `6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc` (**100% byte-for-byte identical** across baseline and all 3 trials, `2,000` elements).
- **Errors**: `0` Console errors, `0` Page errors, `0` HTTP errors.
- **Uninstrumented `rAF` (all 3 phases, all 3 trials)**: `16.7 / 16.8 / 16.8–16.9 ms` (**`0` dropped frames > 33 ms**, **`0` LongTasks**).

### Uninstrumented Phase 3 `pointerMove` (40-el orange group dragged across Frame at `zoom=0.35`, snap ON, 20 steps)
| Metric | Baseline (`ab44af4`) | `after_23` (`413ce23`, 3 Trials) | Per-Step Breakdown (`after_23`) |
| --- | :-: | :-: | --- |
| `p50` (median) | — | **`17.01 / 16.41 / 17.04 ms`** | Steps 2–12 steady state: `14–19 ms` |
| `p95` | `26.29 ms` (1 trial) | **`29.88 / 31.94 / 41.18 ms`** | Step 0 (`29.88–42.95 ms`): sync `maybeCacheSnapData` |
| `max` | `52.24 ms` | **`40.05 / 35.52 / 42.95 ms`** | Step 1 (`31.94–41.18 ms`): cold `underlayCanvas` bake; Step 13 (`24.14–26.56 ms`): entering `bench-frame-main` z-reorder `overlayCanvas` re-bake |

### V8 CPU Profile — Active JS Progression (`after_23` vs `after_22b` vs `ab44af4` Baseline)
| Phase | Baseline (`ab44af4`) | `after_22b` (`025ad5b`) | `after_23` (`413ce23`) | Top Active-JS Buckets in `after_23` |
| --- | :-: | :-: | :-: | --- |
| **Phase 3** (20 steps, 40-el group across Frame) | `481.56 ms` (`24.08 ms/step`) | `291.40 ms` (`14.57 ms/step`) | **`250.85 ms`** (`12.54 ms/step`, **`-47.9%`**) | `rendering = 89.08 ms` (down from `145.53 ms`; `tryRenderWithDragBackdropCache = 50.26 ms` incl., `renderPaintableSlice = 36.15 ms`); **`react_ui = 72.89 ms` (`performWorkOnRoot = 90.73 ms` incl., `36.2%`)**; `snapping = 30.84 ms` (`collectVerticalGapSnaps = 7.12 ms` self); `getElementsAtPosition = 29.51 ms` (`11.8%`); `geometry_bounds = 23.25 ms` |
| **Phase 1** (30 steps, single rect into Frame) | — | — | **`244.40 ms`** (`8.15 ms/step`) | **`react_ui = 77.89 ms` (`performWorkOnRoot = 103.77 ms` incl., `42.5%`)**; `rendering = 59.63 ms`; **`getElementsAtPosition = 49.48 ms` (`20.2%`)** via `getTopLayerFrameAtSceneCoords = 47.37 ms` (`19.4%`); `saveDataStateToLocalStorage + setItem = 7.20 ms`; `getRenderableElementsMap = 5.40 ms` |
| **Phase 2** (15 steps, Frame resize) | — | — | **`116.41 ms`** (`7.76 ms/step`) | **`react_ui = 39.76 ms` (`performWorkOnRoot = 54.24 ms` incl., `46.6%`)**; `rendering = 35.78 ms`; `frame_membership = 16.72 ms` |

---

## 3. Next Step (Paused Pending Go-Ahead)

1. Benchmark **Drag Shot 1 (`491ddbb`)** on `http://127.0.0.1:16573` (3 trials + V8 CPU Profile `after_shot1`) to measure the exact drop from eliminating `react_ui` (`36%–46%`), `LocalData.save` (`7.20 ms`), and `getRenderableElementsMap` (`5.40 ms`), verifying SHA-256 `6c1d7f13...` remains byte-identical.
2. Continue one-shot-one-measure drag optimization & remaining strict audit fixes listed in `MEMORY.md`.
