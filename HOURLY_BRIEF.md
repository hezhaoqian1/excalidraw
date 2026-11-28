# Excalidraw Pro Evolution Lab — Hourly Brief (`HOURLY_BRIEF.md`)

> Updated: `2026-11-29 04:35 +08:00` | Branch: `ai-lab/excalidraw-pro` (base `master` `dabd83c`) | Working Tree: **Clean (0 uncommitted code files · 0 `.snap` diffs · 8/8 Lab Suites Committed)**

---

## 1. Latest Landed Commits (`#20` -> `#26b`)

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
| `4b07530` | Synced `HOURLY_BRIEF.md` (`after_23`) & `MEMORY.md` backlog | Local |
| `23bc30c` (`#26b` **Drag Shot 1 Hardening**) | Keyed `InteractiveCanvas` `selectionColorCacheRef` on `{ container, ownerDocument, isDarkClass, theme }` (fixes React 19 `<StrictMode>` dark-mode mount poisoning & popout adoption), guarded `activeLockedId !== null` in `canUseDirectCanvasFrame`, added `<StrictMode>` dark-mode regression test (`cullingAndSnapping.edge.test.ts` `15/15`) | Local (Prettier/`eslint`/`tsc` 0, 3 suites **`86/86` PASS**, 0 `.snap` diffs, `ee994ba5` `APPROVE`) |

> **Push Status**: Commits up through `025ad5b` are pushed to `github/ai-lab/excalidraw-pro`. Local commits `ef8f96d..HEAD` are waiting on expired local GitHub credentials (`gh auth refresh -h github.com`).

---

## 2. Live `:16573` Large-Canvas Drag Measurements (`after_shot1` vs `after_23` vs `after_22b` vs `ab44af4` Baseline)

**Scene**: Deterministic `2,000` elements + `4` Frames + `25`-pt freedraw strokes on `http://127.0.0.1:16573` (3 uninstrumented Playwright Chromium trials + V8 CPU Profile; `:16573` killed immediately after capture).

### Export Byte-Exactness & Frame Health (`after_shot1`, all 3 trials)
- **`.excalidraw` Export SHA-256**: `6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc` (**100% byte-for-byte identical** across baseline, `after_23`, and all 3 `after_shot1` trials; `2,000` elements).
- **Errors & LongTasks**: `0` Console errors, `0` Page errors, `0` HTTP errors, **`0` LongTasks** across all 3 trials.
- **Visual Check**: `verify_16573_large_canvas_after_shot1_t1.png` inspected — pixel-clean, 0 visual regressions.

### Uninstrumented 3-Trial `pointerMove` & `rAF` (`after_shot1` vs `after_23` vs Baseline)
| Phase | Metric | Baseline (`ab44af4`) | `after_23` (`413ce23`, 3 Trials) | `after_shot1` (`491ddbb` + `23bc30c`, 3 Trials) |
| --- | --- | :-: | :-: | :-: |
| **Phase 1** (30 steps, single rect into Frame, `zoom=1`) | `p50` / `p95` / `max` | — | — | **`16.53 / 16.64 / 16.33 ms`** · **`19.66 / 24.86 / 30.00 ms`** · **`28.71 / 24.95 / 39.06 ms`** |
| | `rAF max` / `>33ms` | — | `16.8 ms` / `0` | **`16.8 / 16.8 / 16.8 ms`** / **`0 / 0 / 0`** |
| **Phase 2** (15 steps, Frame resize across 2,000 els, `zoom=1`) | `p50` / `p95` / `max` | — | — | **`16.59 / 18.48 / 16.76 ms`** · **`21.95 / 29.26 / 28.13 ms`** · **`21.95 / 29.26 / 28.13 ms`** |
| | `rAF max` / `>33ms` | — | `16.8 ms` / `0` | **`16.8 / 16.8 / 16.8 ms`** / **`0 / 0 / 0`** |
| **Phase 3** (20 steps, 40-el orange group across Frame, `zoom=0.35`, snap ON) | `p50` | — | `17.01 / 16.41 / 17.04 ms` | **`17.70 / 17.98 / 19.65 ms`** |
| | `p95` | `26.29 ms` (1 trial) | `29.88 / 31.94 / 41.18 ms` | **`32.75 / 31.30 / 46.53 ms`** |
| | `max` | `52.24 ms` | `40.05 / 35.52 / 42.95 ms` | **`38.84 / 35.50 / 54.40 ms`** |
| | `rAF max` / `>33ms` | — | `16.8–16.9 ms` / `0` | **`16.8 / 16.9 / 33.4 ms`** / **`0 / 0 / 2`** |

### V8 CPU Profile — Active JS Progression & Root-Cause Finding (`after_shot1` vs `after_23` vs `after_22b` vs Baseline)
| Phase | Baseline (`ab44af4`) | `after_22b` (`025ad5b`) | `after_23` (`413ce23`) | `after_shot1` (`491ddbb` + `23bc30c`) | What Changed & Remaining Top Buckets in `after_shot1` |
| --- | :-: | :-: | :-: | :-: | --- |
| **Phase 1** (30 steps) | — | — | `244.40 ms` (`8.15 ms/step`) | **`248.00 ms`** (`8.27 ms/step`) | **`LocalData.save` (`7.20 ms -> 0.00 ms`) & `getRenderableElementsMap` (`5.40 ms -> 0.00 ms`) ELIMINATED.** Still remaining: **`performWorkOnRoot = 98.35 ms` (`39.7%`, `react_ui = 81.94 ms`)**; `rendering = 59.05 ms`; `getElementsAtPosition = 49.28 ms` (`19.9%`) via `getTopLayerFrameAtSceneCoords = 47.58 ms` (`19.2%`) |
| **Phase 2** (15 steps) | — | — | `116.41 ms` (`7.76 ms/step`) | **`116.08 ms`** (`7.74 ms/step`) | **`performWorkOnRoot = 52.61 ms` (`45.3%`, `react_ui = 35.51 ms`)** (Frame resize intentionally bypasses direct canvas path); `rendering = 41.53 ms`; `frame_membership = 18.94 ms` |
| **Phase 3** (20 steps) | `481.56 ms` (`24.08 ms/step`) | `291.40 ms` (`14.57 ms/step`) | `250.85 ms` (`12.54 ms/step`) | **`255.13 ms`** (`12.76 ms/step`, **`-47.0%`** vs baseline) | **`performWorkOnRoot = 90.01 ms` (`35.3%`, `react_ui = 66.58 ms`)**; `rendering = 91.80 ms` (`tryRenderWithDragBackdropCache = 53.73 ms` incl., `drawImage = 15.59 ms` self); `snapping = 33.98 ms` (`collectVerticalGapSnaps = 6.31 ms` self); `getSelectedElements = 11.50 ms` self |

### Key Diagnostic Finding From `after_shot1` Profile (Why `performWorkOnRoot` Stayed at `90–98 ms`)
- `LocalData.save` (`7.20 ms`) and `Renderer.getRenderableElementsMap` (`5.40 ms`) both dropped cleanly to **`0.00 ms`**.
- However, `runDirectCanvasFrame` ran (`75.20 ms` incl. P1 / `63.55 ms` incl. P3) while `renderCanvasesDirectly` was bypassed on **~90% of live snap-on drag frames**: in a dense `2,000`-element canvas with object snapping enabled, almost every `pointerMove` changes `snapLines`, triggering `markSetState(); this.app.setState({ snapLines })` (`App.selectionTool.ts:1033`) and scheduling full React `performWorkOnRoot` (`74.22 ms` P1 / `63.61 ms` P3 via scheduler task) solely to paint 2 snap lines on `InteractiveCanvas`.

---

## 3. Ready Next Step (Paused — Not Started This Round)

1. **Drag Shot 1b (`directSnapLines`)**: Route `snapLines` updates inside `runDirectCanvasFrame` directly to `InteractiveCanvas` (with `AppStateObserver` key-scoped flush + clean `pointerUp`/`componentDidUpdate` sync) so steady-state snap-on drag frames actually bypass `performWorkOnRoot` (`-80 to -90 ms` / `35–40%` active JS), then immediately re-measure on `:16573` and record in `HOURLY_BRIEF.md`.
2. **Drag Shot 2 (`getTopLayerFrameAtSceneCoords`)**: Replace the O(N) `getElementsAtPosition` scan (`49.28 ms` / `19.9%` in Phase 1) with a zero-alloc reverse top-down hit probe preserving exact `iframeLikes` / frame-clip semantics.
3. **Drag Shot 3 (`staticScene.ts` split-retaining backdrop cache)** + remaining strict audit correctness fixes (`MEMORY.md`).
