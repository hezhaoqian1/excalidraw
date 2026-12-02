# Excalidraw Large-Canvas Performance Track (`HELPER_BRIEF.md`)

> Agent: `oss-excalidraw-2` | Workspace: `D:\oss-labs\excalidraw-2` | Branch: `ai-lab/excalidraw-perf` (fast-forwarded to main `39f7463`) | Collaboration Board: `D:\oss-labs\excalidraw-board\SYNC.md` | Last Updated: `2026-12-02 08:09 +08:00`

---

## 1. Phase-1 Executive Summary (Perf Shots #1–#5 — ALL 5 MERGED TO MAIN)

Phase 1 targeted the top five large-canvas (2,000–10,000+ elements) CPU, Canvas2D state-churn, and GPU/RAM memory bottlenecks identified via full-pipeline archaeology on `50e6b10`. **All 5 shots were delivered as single-scope local commits, passed independent dual red-team review (`4ccdfcf9` + main `5433775c`), zero `.snap` diffs, zero regressions across the full monorepo, real Chromium verification, and are all cleanly merged into `ai-lab/excalidraw-pro` (`39f7463`):**

### Cumulative Impact Across the Large-Canvas Pipeline
- **Snapping (`Shot #1`, `7803e8b` → main `72f171c`)**: 5k-element cold `SnapCache` build **`-27.5%` to `-54.5%`**, gap-index peak RAM **`~8.5×` lower** (`7.7 MB → 0.89 MB`), 30-tick drag snapping queries **`2.0–2.3×` faster** (`14.56 → 6.32–7.39 ms`, main `5.11 ms`).
- **Interactive Layer & Scrollbars (`Shot #2`, `e4470cb` → main `d84eee0`)**: 5k-element solo selection render **`4.7–7.3×` faster** (`17.81 → 2.44–3.82 ms`), multi-group + remote selection **`2.2–2.3×` faster** (`52.25 → 22.91–23.95 ms`), `getScrollBars` pan/zoom/drag **`3.6–5.0×` faster** (`153.86 → 30.86–42.91 ms`, main `27.68 ms`), strict `AGENTS.md` cross-document `ownerDocument`/`ownerWindow` compliance.
- **Pan/Zoom Viewport Culling, Curve/FreeDraw Coords & Blit (`Shot #3`, `214ef20` → main `a62e6d0`)**: 5k-element 60-frame pan/zoom/drag viewport culling **`5.7×` faster** (`242.74 → 42.65 ms`, main `34.25 ms` / min `28.86 ms`), 400 curved arrows + 200 high-point freedraw `getElementAbsoluteCoords` **`4.5×` faster** (`128.95 → 28.83 ms`, main `20.29 ms` / min `14.40 ms`), 1k steady-state `drawElementFromCanvas` blits **`1.46×` faster** (`130.28 → 89.39 ms`, main `60.25 ms`).
- **Static Scene Clip & Grid Batching (`Shot #4`, `0508af4` → main `7278b13`)**: 10-Frame × 80-child rendering cut `clip()` calls by **`-94.9%` (`15,600 → 800`, `19.5×` fewer)**, `roundRect()` by **`-93.7%`**, `save()/restore()` by **`-91.2%`**; `strokeGrid` cut `stroke()` calls by **`-98.5%` (`6,008 → 90`, `66.8×` fewer)** and wall time by **`2.4–2.9×`** (`5.09 → 1.78 ms`, main `1.05 ms` / min `0.80 ms`).
- **GPU/RAM Canvas Backing-Store Governance (`Shot #5`, `24e13b5` → main `39f7463`)**: 500 large elements across zoom `1/2/3` + mutations + crop previews cut retained RGBA backing-store memory from **`5,378.58 MB` (~5.25 GB) → `254.06 MB` (`-95.3%` / `21.2×` lower, strictly `<= 256 MB`)** and live detached canvases from **`1,640 → 92` (`-94.4%`, 0 leaked zombies)**, with **`zeroSizedSourceBlits = 0`**.

### Verification & Correctness Record (Phase 1)
- **Bit-exact oracle & fuzz coverage**: Added 5 quantitative large-canvas benchmarks (`Bench #9`–`#13`) and 5 edge/oracle parity test suites (`Suite 20`–`24`) totaling **20+ new high-density edge tests** in `packages/excalidraw/tests/lab/cullingAndSnapping.edge.test.ts` (now `70/70`).
- **Red-team defect catch rate**: Independent read-only red-team (`4ccdfcf9`) caught real P0/P1 edge defects before every single commit (Shot #1 ungrouped duplicate-ID collision; Shot #2 5-state external-dep morph, detached `ownerDocument`, prototype key `"toString"`; Shot #3 freedraw Tier-2 poisoning on unversioned move & `NaN`; Shot #4 phantom/cloned `frameToHighlight` 1-slot cache leakage; Shot #5 `[P0]` `ShapeCache.destroy()` mid-blit `0×0` race on `line`/`arrow` and `generateElementCanvas` throw/0-size leak) — **100% resolved and regression-tested prior to commit**.
- **Full monorepo & real Chromium proof**: Main-branch full sweeps passed **`165/165` test files / `3,169/3,169` active tests, `0` `.snap` diffs, `0` TS/ESLint warnings**. Real Playwright Chromium (`:16583`, `DPR=2`) across canonical 2,000-element 3-phase drag + multi-round `10%`–`483%` zoom/pan + PNG (8.02 MB) / SVG (1.85 MB) / `.excalidraw` exports confirmed **exact baseline SHA-256 `6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc`**, **38,271 real `<canvas>` `drawImage` blits with `0` zero-sized blits**, **`0` console/page/HTTP errors**, and **10 visually inspected screenshots** showing crisp rendering with zero flicker or blank regions.

---

## 2. Persistent Long-Lived Subagents (`SUBAGENT_POLICY.md`, `Model: inherit`)

| Role | Subagent Type | `conversationId` | Scope |
| --- | --- | --- | --- |
| Perf Archaeologist & Red-Team Reviewer (Read-Only) | `perf-reviewer-agent` | `4ccdfcf9-0369-42aa-a58a-4131aaf93e47` | Read-only hotspot audits + mandatory pre-commit `VERDICT: APPROVE` |
| Perf Benchmark & Oracle Engineer | `perf-bench-agent` | `e77c7b95-9ea7-484f-9ec4-2241d95ec025` | `packages/excalidraw/tests/lab/` benchmarks & bit-exact oracle/edge tests |
| Perf Core Engineer | `perf-core-agent` | `6fc1ff6d-f440-468d-9bc0-e137afd85be7` | Production perf optimizations (`Renderer.ts`, `bounds.ts`, `linearElementEditor.ts`, `renderElement.ts`, `staticScene.ts`, `shape.ts`, `collision.ts`, `dragElements.ts`, `selection.ts`) |

---

## 3. Completed Phase-1 Commits (All Merged to `ai-lab/excalidraw-pro`)

| Commit | Main Merge | Shot & Scope | Before → After Measured Numbers | Verification & Red-Team |
| --- | :-: | --- | --- | --- |
| **`7803e8b`** | `72f171c` | **Shot #1 (`snapping.ts`)**: Block-32 compact SoA `GapIntervalIndex` (32× smaller segtree, 9→3 write streams, lazy getters), zero-wrapper `cacheSnapData` unified on `seenGroupKeys`, O(1) `app.scene.getSelectedElements`, safe Pass-2 point-snap reuse. + Bench #9 & Suite 20. | **Bench #9a (5k cold build)**: `15.37 → 7.00–11.15 ms` (main `7.67 ms`, peak RAM `~8.5×` lower)<br>**Bench #9b (5k 30 drag ticks)**: `14.56 → 6.32–7.39 ms` (main `5.11 ms`, `2.0–2.8×`)<br>**Bench #8 (700 els)**: `7.92 → 6.68 ms` (main `4.50 ms`), checksums bit-exact. | 6 suites / 220 tests PASS (main 15 suites / 544 PASS + `:16573` drag `rAF max 8.5 ms`), 0 `.snap` diffs. Dual red-team **`APPROVE`**. |
| **`e4470cb`** | `d84eee0` | **Shot #2 (`interactiveScene.ts`, `scrollbars.ts`, `groups.ts`)**: O(1) solo selection fast path, gated `visibleElements` scan, zero-alloc Fast Path B & own-property-guarded `groups.ts`; `WeakMap` incremental extremal `scrollbars.ts` cache (5-state `depKind` + full geometry validation + flat shrink rescan) & strict `ownerDocument?.defaultView` `getComputedStyle`. + Bench #10 & Suite 21. | **Bench #10a (5k 60f solo)**: `17.81 → 2.44–3.82 ms` (`4.7–7.3×`)<br>**Bench #10b (5k 30f multi-group+remote)**: `52.25 → 22.91–23.95 ms` (main `20.82 ms`, `2.2–2.5×`)<br>**Bench #10c (5k 60f scrollbars)**: `153.86 → 30.86–42.91 ms` (main `27.68 ms`, `3.6–5.6×`), checksums bit-exact. | 7 suites / 176 tests PASS (main full monorepo **165/165 files / 3,151/3,151 PASS**), 0 `.snap` diffs. Dual red-team **`APPROVE`**. |
| **`214ef20`** | `a62e6d0` | **Shot #3 (`Renderer.ts`, `bounds.ts`, `linearElementEditor.ts`, `renderElement.ts`)**: Persistent pan/zoom SoA `ViewportVisibilityCache` (8-float `hotNums`, 4-float exact bleed `cullBounds`, 5-state `depKind`, O(frames) zoom `frameEntries`, `destroy()` release); immutable `Drawable` `WeakMap` curve-bounds cache, zero-alloc curve/points loops, 2-tier `getFreeDrawElementLocalBounds` with `NaN`/unversioned-move guards; zero-tuple inline `drawElementFromCanvas`. + Bench #11 & Suite 22. | **Bench #11a (5k 60f pan+zoom+drag)**: `242.74 → 42.65 ms` (main `34.25 ms` / min `28.86`, `5.7–7.1×`)<br>**Bench #11b (400 arrows + 200 freedraws)**: `128.95 → 28.83 ms` (main `20.29 ms` / min `14.40`, `4.5–6.4×`)<br>**Bench #11c (1k × 30f blit)**: `130.28 → 89.39 ms` (main `60.25 ms`, `1.46–2.16×`), checksums bit-exact. | 7 suites / 241 tests PASS (main 13 suites / 374 PASS), 0 `.snap` diffs. Dual red-team **`APPROVE`**. |
| **`0508af4`** | `7278b13` | **Shot #4 (`staticScene.ts`)**: Contiguous resolved-frame clip batching keyed by `(id, x, y, width, height)` with `cachedTargetFrameFromMap`, unified `renderBatchedElements` (drag slabs + main pass), unclipped `renderLinkIcon` flush, `try/finally` + `catch` restore; 2-pass `strokeGrid` path batching. + Bench #12 & Suite 23. | **Bench #12a (10 frames × 80 children × 20f)**: `70.23 → 43.13–57.81 ms` (main `44.61 ms`); **`clips 15,600 → 800 (-94.9%)`**, `roundRects -93.7%`, `saves/restores -91.2%`<br>**Bench #12b (`strokeGrid` 60f)**: `5.09 → 1.78 ms` (main `1.05 ms`), **`strokes 6,008 → 90 (-98.5%)`**, checksums bit-exact. | 6 suites / 195 tests PASS (main full monorepo **165/165 files / 3,169/3,169 PASS**), 0 `.snap` diffs. Dual red-team **`APPROVE`**. |
| **`24e13b5`** | `39f7463` | **Shot #5 (`renderElement.ts`, `shape.ts`)**: 64M-pixel (~256 MB RGBA) `WeakRef` + `FinalizationRegistry` zero-cycle LRU on `elementWithCanvasCache` (genuine `WeakMap`, delete-before-zero, no self-eviction, `hasRequiredShape` `ShapeCache.destroy()` guard, `isExporting: true` isolation); explicit backing-store release on replacement, eviction, `ShapeCache.delete`/`generateElementShape`, `uncroppedElementCanvas`, Safari SVG `tempCanvas`, throw & 0-size early exit. + Bench #13 & Suite 24. | **Bench #13 (500 large els × zoom 1/2/3 + mutations + crop)**:<br>**`retainedCanvasMB: 5,378.58 → 254.06 MB (-95.3% / 21.2×)`**<br>**`liveNonZeroCanvases: 1,640 → 92 (-94.4%, 0 zombies)`**<br>`drawImages=1,640`, **`zeroSizedSourceBlits=0`**, checksum bit-exact. | 7 suites / 160 tests PASS, 0 `.snap` diffs. Red-team `4ccdfcf9` R3 **`APPROVE`**. **Real Chromium (`:16583`, `DPR=2`)**: 2k-el drag SHA-256 `6c1d7f13...`, 38,271 blits / `0` `0×0`, 3× PNG (8.02 MB) + SVG (1.85 MB) + `.excalidraw`, 10 screenshots verified crisp & blank-free. |

---

## 4. Proposed Phase-2 Performance Backlog (Pending `SYNC.md` Alignment with `oss-excalidraw`)

*Read-only archaeology on `HEAD 39f7463` underway via `perf-reviewer-agent` (`4ccdfcf9`) to rank exact ROI before locking Shot #6+:*

1. **Candidate A — Hit-Testing & Arrow Binding on 5k–10k Elements (`packages/element/src/collision.ts`, `packages/element/src/binding.ts`)**:
   - Eliminate per-mousemove allocations and redundant full-scene/non-visible scans during hover, selection hit-testing, and live arrow binding proximity queries.
2. **Candidate B — Bulk Drag, Frame Membership & Box Selection (`packages/element/src/dragElements.ts`, `packages/element/src/frame.ts`, `packages/element/src/selection.ts`)**:
   - Reduce per-tick allocations during populated Frame drags (200–1,000 children) and marquee box-selection (`getElementsWithinSelection`) across 5,000–10,000 elements.
3. **Candidate C — Static Render & Drag Backdrop Hot-Loop Polish (`packages/element/src/renderElement.ts`, `packages/excalidraw/renderer/staticScene.ts`)**:
   - Hoist `context.getTransform()` across consecutive snapped blits (eliminating 700–2,000 DOMMatrix allocations per frame on `drawElementFromCanvas` fast path!), optimize `isSliceSignatureValid` / `buildSliceSignature` during multi-slab drags, and skip empty background slab blits when redundant.
4. **Candidate D — Large-Canvas Bulk Scene & History Ops (`packages/element/src/Scene.ts`, `packages/excalidraw/history.ts`, `packages/element/src/zindex.ts`)**:
   - Profile bulk copy/paste/duplicate/undo-redo/z-order operations on 5,000+ elements.
