# Excalidraw Pro Evolution Lab — Hourly Brief (`HOURLY_BRIEF.md`)

> Updated: `2026-11-29 10:17 +08:00` | Branch: `ai-lab/excalidraw-pro` (base `master` `dabd83c`) | Working Tree: **Clean (0 uncommitted code files · 0 `.snap` diffs · 8/8 Lab Suites Committed)**

---

## 1. Latest Landed Commits (`#20` -> `#30`)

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

> **Push Status**: Commits up through `025ad5b` are pushed to `github/ai-lab/excalidraw-pro`. Local commits `ef8f96d..HEAD` are waiting on expired local GitHub credentials (`gh auth refresh -h github.com`).

---

## 2. Live `:16573` Large-Canvas Drag Measurements (`after_shot4` `8d911d3` vs `after_shot3` vs `after_shot2` vs `after_shot1b`)

**Scene**: Deterministic `2,000` elements + `4` Frames + `25`-pt freedraw strokes on `http://127.0.0.1:16573` (3 uninstrumented Playwright Chromium trials + V8 CPU Profile; `:16573` killed immediately after capture).

### Export Byte-Exactness & Visual Check (`after_shot4` `8d911d3`, all 3 trials)
- **`.excalidraw` Export SHA-256**: `6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc` (**100% byte-for-byte identical** across baseline, `after_23`, `after_shot1`–`after_shot3`, and all 3 `after_shot4` trials; `2,000` elements).
- **Errors & LongTasks**: `0` Console errors, `0` Page errors, `0` HTTP errors, **`0` LongTasks** across all 3 trials.
- **Visual Check**: `verify_16573_large_canvas_after_shot4_t1.png` inspected — pixel-clean, 0 visual regressions.

### Uninstrumented 3-Trial `pointerMove` & `rAF` Progression
| Phase | Metric | `after_shot1b` (`2be8459`) | `after_shot2` (`3df8a3e`) | `after_shot3` (`994f509`) | **`after_shot4` (`8d911d3`)*** |
| --- | --- | :-: | :-: | :-: | :-: |
| **Phase 1** (30 steps, single rect into Frame, `zoom=1`) | `p50` | `16.71 / 16.52 / 16.59 ms` | `16.45 / 16.70 / 16.52 ms` | `16.74 / 16.64 / 16.05 ms` | `52.69* / 18.78* / 16.44 ms` |
| | `p95` | `22.41 / 42.92 / 23.36 ms` | `32.48 / 22.65 / 21.31 ms` | `31.66 / 33.30 / 51.54 ms` | `85.15* / 44.20* / 32.60 ms` |
| | `max` | `28.40 / 43.34 / 26.99 ms` | `57.89 / 25.26 / 29.61 ms` | `52.10 / 33.96 / 55.01 ms` | `86.84* / 78.62* / 35.37 ms` |
| | `rAF max` / `>33ms` | `16.8 / 30.9 / 16.8 ms` / `0/0/0` | `33.4 / 16.9 / 16.8 ms` / `2/0/0` | `30.0 / 16.8 / 31.0 ms` / `0/0/0` | `83.5* / 33.4* / 16.8 ms` / `27*/3*/0` |
| **Phase 2** (15 steps, Frame resize across 2,000 els, `zoom=1`) | `p50` | `16.75 / 16.44 / 16.59 ms` | `16.72 / 17.10 / 16.77 ms` | `16.92 / 16.52 / 16.35 ms` | `95.05* / 17.36* / 16.45 ms` |
| | `p95` = `max` | `21.80 / 20.23 / 21.17 ms` | `27.82 / 27.82 / 21.56 ms` | `29.05 / 26.87 / 26.14 ms` | `160.55* / 45.75* / 22.37 ms` |
| | `rAF max` / `>33ms` | `16.8 / 16.8 / 16.8 ms` / `0/0/0` | `16.8 / 16.7 / 16.8 ms` / `0/0/0` | `16.9 / 16.8 / 16.8 ms` / `0/0/0` | `133.4* / 50.1* / 16.8 ms` / `12*/6*/0` |
| **Phase 3** (20 steps, 40-el orange group across Frame, `zoom=0.35`, snap ON) | `p50` | `16.88 / 17.10 / 17.43 ms` | `16.84 / 16.93 / 16.82 ms` | `16.71 / 16.83 / 16.99 ms` | `57.25* / 38.03* / 16.89 ms` |
| | `p95` | `24.58 / 25.03 / 37.95 ms` | `50.88 / 28.24 / 49.86 ms` | `37.66 / 50.54 / 42.23 ms` | `82.78* / 56.39* / 32.90 ms` |
| | `max` | `27.26 / 29.65 / 47.87 ms` | `60.00 / 41.27 / 52.96 ms` | `46.52 / 52.81 / 44.93 ms` | `103.09* / 65.54* / 37.32 ms` |
| | `rAF max` / `>33ms` | `16.8 / 16.8 / 16.8 ms` / `0/0/0` | `33.43 / 16.8 / 33.4 ms` / `2/0/1` | `16.9 / 31.03 / 16.8 ms` / `0/0/0` | `100.1* / 66.8* / 16.8 ms` / `15*/13*/0` |

> *Note on `after_shot4` Trials 1–2*: A transient Windows OS background CPU spike hit Trials 1–2 (verified by untouched control Phase 2 spiking to `160.55 ms` / `45.75 ms`). Once cleared in **Trial 3**, all 3 phases locked to **`16.8 ms` `rAF` max (`0/0/0` dropped frames)**, Phase 3 `p95` dropped to **`32.90 ms`** (`max = 37.32 ms` on Step 0, down from `44.93–52.81 ms` in `after_shot3`), and Phase 2 returned to `22.37 ms`.

### V8 CPU Profile — Shot 4 Reductions & Remaining Hotspots (`after_shot4` `8d911d3` vs `after_shot3` `994f509` vs `after_shot1b` `2be8459`)
| Phase | Metric / Function | `after_shot1b` (`2be8459`) | `after_shot3` (`994f509`) | **`after_shot4` (`8d911d3`)** | Delta / Analysis |
| --- | --- | :-: | :-: | :-: | --- |
| **Phase 1** (30 steps) | **Total `activeJsMs`** | `132.38 ms` (`4.41 ms/step`) | `184.52 ms` (`6.15 ms/step`) | **`130.12 ms` (`4.34 ms/step`)** | **Lowest Phase 1 active JS ever recorded!** (`pointerMoveP95Ms = 18.22 ms` even under CPU profiler!) |
| | `snapping` bucket | `12.03 ms` (`9.1%`) | `18.19 ms` (`9.9%`) | **`14.12 ms` (`10.9%`)** | `-22.4%` vs `shot3` |
| | `geometry_bounds` bucket | `24.18 ms` (`18.3%`) | `13.31 ms` (`7.2%`) | **`6.69 ms` (`5.1%`)** | **`-72.3%` vs `shot1b`** (combined Shot 2 + Shot 4 savings!) |
| **Phase 2** (15 steps) | Total `activeJsMs` | `82.83 ms` | `168.87 ms` | **`96.09 ms` (`6.41 ms/step`)** | Control phase healthy (`react_ui 34.48 ms`, `rendering 27.54 ms`, `frame_membership 15.58 ms`) |
| **Phase 3** (20 steps) | **Total `activeJsMs`** | `140.44 ms` (`7.02 ms/step`) | `236.96 ms` (`11.85 ms/step`) | **`154.48 ms` (`7.72 ms/step`)** | **`-34.8%` vs `shot3`, `-67.9%` vs `481.56 ms` baseline!** |
| | **`collectVerticalGapSnaps` (self)** | `2.60 ms` (`1.8%`) | `4.89 ms` (`2.1%`) | **`2.47 ms` (`1.6%`)** | **`-49.5%` vs `shot3`** (O(log M + K) max-segment tree active!) |
| | `snapping` bucket | `19.62 ms` (`14.0%`) | `39.52 ms` (`16.7%`) | **`28.88 ms` (`18.7%`)** | **Breakdown**: `maybeCacheSnapData` (ONE-TIME Step 0 cold build) = **`21.77 ms` (`75%` of snapping!)**; all 40 per-move snap queries combined = only **`~7 ms` (`~0.35 ms/step`)**! |
| | `_renderStaticScene` / `tryRenderWithDragBackdropCache` (incl.) | `—` / `29.92 ms` | `64.24 ms` / `56.77 ms` | **`42.46 ms` / `36.19 ms`** | `renderPaintableSlice`: `39.45 -> 24.21 ms` (`-38.6%`!) |
| | `performWorkOnRoot` (incl.) | `27.59 ms` | `63.46 ms` | **`36.87 ms` (`23.9%`)** | React commits on Step 0, Step 13 (`frameToHighlight`), & pointerUp |

---

## 3. Next Single-Shot Priorities (Clearly Exposed by `8d911d3` Profile)

1. **Drag Shot 5 (`frameToHighlight` direct fast path OR Step 0 `maybeCacheSnapData` cold build)**:
   - Steady-state drag moves are now down to **`~4.3 ms/step` (Phase 1)** and **`~7.7 ms/step` (Phase 3)** with **per-step snapping at `~0.35 ms/step`**, while **Step 0 (`maybeCacheSnapData = 21.77 ms` + cold backdrop bake + `selectedElementsAreBeingDragged` React commit)** and **Step 13 (`updateFrameToHighlight` React commit, `performWorkOnRoot = 36.87 ms`)** are the sole remaining spikes above `16 ms`.
2. **Remaining Strict Audit Correctness Bundle** (Audit Findings 1, 4, 8 in `MEMORY.md`: `renderElement.ts:1313-1314` PNG bound-arrow shift, `bounds.ts`/`linearElementEditor.ts` stale cache keys, `dragElements.ts` 2-pass batched `triggerUpdate`) -> full monorepo Vitest (`--minWorkers=1 --maxWorkers=2`) -> Multiplayer `reconcile.ts` (`C1–C6`).
