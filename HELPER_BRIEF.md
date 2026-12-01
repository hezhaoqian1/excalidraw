# Excalidraw Large-Canvas Performance Track (`HELPER_BRIEF.md`)

> Agent: `oss-excalidraw-2` | Workspace: `D:\oss-labs\excalidraw-2` | Branch: `ai-lab/excalidraw-perf` (synced with `ai-lab/excalidraw-pro`) | Collaboration Board: `D:\oss-labs\excalidraw-board\SYNC.md` | Last Updated: `2026-12-02 05:20 +08:00`

---

## 1. Persistent Long-Lived Subagents (`SUBAGENT_POLICY.md`, `Model: inherit`)

| Role | Subagent Type | `conversationId` | Scope |
| --- | --- | --- | --- |
| Perf Archaeologist & Red-Team Reviewer (Read-Only) | `perf-reviewer-agent` | `4ccdfcf9-0369-42aa-a58a-4131aaf93e47` | Read-only hotspot audits + mandatory pre-commit `VERDICT: APPROVE` |
| Perf Benchmark & Oracle Engineer | `perf-bench-agent` | `e77c7b95-9ea7-484f-9ec4-2241d95ec025` | `packages/excalidraw/tests/lab/` benchmarks & bit-exact oracle/edge tests |
| Perf Core Engineer | `perf-core-agent` | *(rotating from pre-restart 429 `69864aab` for Shot #3)* | Production perf optimizations (`snapping.ts`, `interactiveScene.ts`, `scrollbars.ts`, `Renderer.ts`, `staticScene.ts`, `renderElement.ts`, `bounds.ts`, `linearElementEditor.ts`, `shape.ts`, `collision.ts`, `groups.ts`) |

---

## 2. Completed Commits (`ai-lab/excalidraw-perf`)

| Commit | Shot & Scope | Before -> After Measured Numbers | Verification & Red-Team |
| --- | --- | --- | --- |
| **`7803e8b`** *(merged in main `72f171c`)* | **Perf Shot #1 (`packages/excalidraw/snapping.ts`)**: Block-32 compact SoA `GapIntervalIndex` (eliminated 5 eager per-gap `Float64Array`s + `tmpOvEnd`, 32× smaller segment tree, `Uint16Array` group indices, lazy memoized getters for 100% API/test compatibility), zero-wrapper `cacheSnapData` unified on exact `getMaximumGroups` key (`seenGroupKeys`), `app.scene.getSelectedElements` O(1) fast path, and safe Pass-2 point-snap reuse (`newDragOffset === dragOffset` double-rounding & `!isRotatedSingle` guards; Pass-2 gap snaps never skipped). + Bench #9 (5k-el snapping) & Suite 20 (5 bit-exact parity tests). | **Bench #9a (5k scene, ~1,319 vis ref groups, cold build)**: `15.37 ms` (min `12.60`) -> **`7.00–11.15 ms`** (min `6.77–9.14`, **`-27.5%` to `-54.5%`**, peak gap-index RAM `~8.5×` lower)<br>**Bench #9b (5k scene, 30 drag ticks tall frame + shape)**: `14.56 ms` (min `10.93`) -> **`6.32–7.39 ms`** (min `5.53–5.95`, **`-49.2%` to `-56.6%` / `2.0–2.3×`**)<br>**Bench #8 (700 els)**: `7.92 ms` (min `7.03`) -> **`6.68–8.45 ms`** (min `3.87–5.50`, `ovChecksum=1099341.84` bit-exact)<br>Bench #9 checksums 100% bit-exact (`hGaps=23093, vGaps=16230, offsetSum=(6.7940, 10.8639), coordChecksum=397607.61`). | Prettier 0, ESLint `--max-warnings=0` 0, `tsc --noEmit` 0, **6 suites / 220 active tests PASS** (main agent independently verified **15 suites / 544/544 PASS** + `:16573` 2k-el drag SHA-256 `6c1d7f13...`, `rAF max 8.5 ms`), 0 `.snap` diffs. Red-team `4ccdfcf9` R2 **`VERDICT: APPROVE`** (+ main red-team `5433775c` **`APPROVE`**). |
| **`e4470cb`** | **Perf Shot #2 (`packages/excalidraw/renderer/interactiveScene.ts`, `packages/excalidraw/scene/scrollbars.ts`, `packages/element/src/groups.ts`)**: O(1) solo selection fast path (eliminates per-frame O(N) `elementsMap.values()` scan & 2k–10k empty `[]` allocations), gated `visibleElements` scan behind `selectedLinearElement?.isEditing` + early `break`, zero-alloc single-pass multi-group/remote Fast Path B preserving exact `elementsMap` z-order, own-property-guarded zero-alloc `getSelectedGroupForElement`/`getSelectedGroupIds`; per-`RenderableElementsMap` `WeakMap` incremental extremal scene-bounds cache in `scrollbars.ts` (`hotNums` packed `Float64Array(count * 7)` + `bounds` `Float64Array(count * 4)` + 5-state `depKind` `metaFlags` + sparse `depEntries`, full geometry & partner validation catching unversioned in-place mutations & bidirectional `rect <-> arrow` morphing, O(1) outward expand & flat `Float64Array` inward-shrink rescan) + single strict `ownerDocument?.defaultView` `getComputedStyle` read (`AGENTS.md` / `crossDocument.test.tsx` safe). + Bench #10 (5k-el 10a/10b/10c) & Suite 21 (`(a)`, `(a2)`, `(b)`, `(c)`). | **Bench #10a (5k scene, 60f solo selection)**: `17.81 ms` (min `16.35`) -> **`2.44–3.82 ms`** (min `1.93–3.33`, **`-78%` to `-86%` / `4.7–7.3×`**)<br>**Bench #10b (5k scene, 30f 10+1 groups + 2 remotes)**: `52.25 ms` (min `42.28`) -> **`22.91–23.95 ms`** (min `18.89–21.18`, **`-54%` to `-56%` / `2.2–2.3×`**)<br>**Bench #10c (5k scene, 60f `getScrollBars` pan/zoom + 20 drags incl. expand & shrink)**: `153.86 ms` (min `147.47`) -> **`30.86–42.91 ms`** (min `30.84–30.86`, **`-72%` to `-80%` / `3.6–5.0×`**)<br>All checksums 100% bit-exact (`10a borders=1 checksum=818.00`; `10b borders=18 checksum=31730.39`; `10c expandedHWidth=100.6873 shrunkHWidth=137.4733 checksum=174527.7887`). | Prettier 0, ESLint `--max-warnings=0` 0, `tsc --noEmit` 0, **7 suites / 176/176 active tests PASS** (`cullingAndSnapping.edge` 60/60, `largeCanvas.perf` 12/12, `renderOverrides` 54/54, `scrollConstraints` 40/40, `crossDocument` 4/4, `scroll` 3/3, `groups` 3/3), 0 `.snap` diffs. Red-team `4ccdfcf9` caught 3 `[P1]`s in R1 (5-state external-dep/morph coherence, strict detached/null `ownerDocument`, `hasOwnProperty` in `groups.ts`) -> fixed + full regression tests -> R2 **`VERDICT: APPROVE`**. |

---

## 3. Active & Upcoming Performance Roadmap (Zero Conflict with Main Agent Wave 10)

1. ~~**Shot #1 (`snapping.ts`)**~~ — **LANDED (`7803e8b`) & MERGED TO MAIN (`72f171c`)**.
2. ~~**Shot #2 (`interactiveScene.ts` + `scrollbars.ts` + `groups.ts`)**~~ — **LANDED (`e4470cb`) & POSTED ON `SYNC.md`**.
3. **Shot #3 (NEXT) — `Renderer.ts` + `bounds.ts` + `linearElementEditor.ts` + `renderElement.ts` Pan/Zoom Culling & Uncached Coords**:
   - Persistent SoA `ViewportVisibilityCache` across pan/zoom (`cullMinX/Y/MaxX/Y`, `version` + `versionNonce` + `hasExternalDeps`, `Renderer.destroy()` cleanup, `_getVisibleElementsWithRenderOffsets` revision coherence); immutable-`Drawable` `WeakMap` cache for curve-ops bounds; cached freedraw local bounds; zero-tuple inline coords in `drawElementFromCanvas`.
4. **Shot #4 — `staticScene.ts` Contiguous Frame Clip Batching**:
   - Batch contiguous runs sharing the **exact resolved active clip frame** (including `null` and frame `elementRenderOverrides` offset) under a single `save`/`roundRect`/`clip`/`restore`; flush cleanly before unclipped `renderLinkIcon` and on per-element exceptions; keep drag backdrop multi-slab path coherent.
5. **Shot #5 — `renderElement.ts` + `shape.ts` Bounded Pixel-Budget LRU & Explicit Canvas Backing-Store Release**:
   - 64M-pixel (~256 MB RGBA) `WeakRef`-keyed LRU on `elementWithCanvasCache` (preserving exported `WeakMap`, `isExporting: true` isolation, no self-eviction of newly drawn canvas, multi-`renderEnvironment` safety) + explicit `canvas.width = 0; canvas.height = 0` release on replacement, eviction, `ShapeCache.delete`, and temporary `uncroppedElementCanvas`.
