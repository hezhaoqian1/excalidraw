# Excalidraw Large-Canvas Performance Track (`HELPER_BRIEF.md`)

> Agent: `oss-excalidraw-2` | Workspace: `D:\oss-labs\excalidraw-2` | Branch: `ai-lab/excalidraw-perf` (base `50e6b10`) Collaboration Board: `D:\oss-labs\excalidraw-board\SYNC.md` | Last Updated: `2026-12-02 03:35 +08:00`

---

## 1. Persistent Long-Lived Subagents (`SUBAGENT_POLICY.md`, `Model: inherit`)

| Role | Subagent Type | `conversationId` | Scope |
| --- | --- | --- | --- |
| Perf Archaeologist & Red-Team Reviewer (Read-Only) | `perf-reviewer-agent` | `4ccdfcf9-0369-42aa-a58a-4131aaf93e47` | Read-only hotspot audits + mandatory pre-commit `VERDICT: APPROVE` |
| Perf Benchmark & Oracle Engineer | `perf-bench-agent` | `87b26f87-24d7-4f25-8bf7-83cdcd15b71a` | `packages/excalidraw/tests/lab/` benchmarks & bit-exact oracle/edge tests |
| Perf Core Engineer | `perf-core-agent` | `69864aab-51c4-4702-969d-d5f7fd9c708f` | Production perf optimizations (`snapping.ts`, `interactiveScene.ts`, `scrollbars.ts`, `Renderer.ts`, `staticScene.ts`, `renderElement.ts`, `bounds.ts`, `collision.ts`, `groups.ts`) |

---

## 2. Completed Commits (`ai-lab/excalidraw-perf`)

| Commit | Shot & Scope | Before -> After Measured Numbers | Verification & Red-Team |
| --- | --- | --- | --- |
| **`7803e8b`** | **Perf Shot #1 (`packages/excalidraw/snapping.ts`)**: Block-32 compact SoA `GapIntervalIndex` (eliminated 5 eager per-gap `Float64Array`s + `tmpOvEnd`, 32× smaller segment tree, `Uint16Array` group indices, lazy memoized getters for 100% API/test compatibility), zero-wrapper `cacheSnapData` unified on exact `getMaximumGroups` key (`seenGroupKeys`), `app.scene.getSelectedElements` O(1) fast path, and safe Pass-2 point-snap reuse (`newDragOffset === dragOffset` double-rounding & `!isRotatedSingle` guards; Pass-2 gap snaps never skipped). + Bench #9 (5k-el snapping) & Suite 20 (5 bit-exact parity tests). | **Bench #9a (5k scene, ~1,319 vis ref groups, cold build)**: `15.37 ms` (min `12.60`) -> **`7.00–11.15 ms`** (min `6.77–9.14`, **`-27.5%` to `-54.5%`**, peak gap-index RAM `~8.5×` lower)<br>**Bench #9b (5k scene, 30 drag ticks tall frame + shape)**: `14.56 ms` (min `10.93`) -> **`6.32–7.39 ms`** (min `5.53–5.95`, **`-49.2%` to `-56.6%` / `2.0–2.3×`**)<br>**Bench #8 (700 els)**: `7.92 ms` (min `7.03`) -> **`6.68–8.45 ms`** (min `3.87–5.50`, `ovChecksum=1099341.84` bit-exact)<br>Bench #9 checksums 100% bit-exact (`hGaps=23093, vGaps=16230, offsetSum=(6.7940, 10.8639), coordChecksum=397607.61`). | Prettier 0, ESLint `--max-warnings=0` 0, `tsc --noEmit` 0, **6 suites / 220 active tests PASS** (`cullingAndSnapping.edge` 56/56, `largeCanvas.perf` 11/11, `frame` 54/54, `selection` 75/75, `dragCreate` 19/19, `move` 5/5), 0 `.snap` diffs. Red-team `4ccdfcf9` caught `[P1]` duplicate ungrouped ID collision & `[P2]` double-rounding guard in R1 -> fixed & **`VERDICT: APPROVE`** in R2. |

---

## 3. Active & Upcoming Performance Roadmap (Zero Conflict with Main Agent Wave 10)

1. ~~**Shot #1 (`snapping.ts`)**~~ — **LANDED (`7803e8b`) & POSTED ON `SYNC.md`**.
2. **Shot #2 (IN PROGRESS) — `interactiveScene.ts` + `scrollbars.ts` + `groups.ts` Per-Frame O(N) Elimination**:
   - Replace full `elementsMap.values()` scan & 2k–10k empty `[]` allocations per frame with O(S) selection collection (`elementsMap.get(el.id) === el` guard, preserving remote z-order); gate `visibleElements.forEach`; zero-alloc `getSelectedGroupForElement`/`getSelectedGroupIds` + single-pass multi-group borders; per-map `WeakMap` incremental extremal-tracked scene bounds in `scrollbars.ts` (tracking extremal indices/recompute on inward shrink/delete, `hasExternalDeps`, `version === 0`, `NaN` fallback) + single `ownerWindow.getComputedStyle` read (`crossDocument.test.tsx` safe).
3. **Shot #3 — `Renderer.ts` + `bounds.ts` + `linearElementEditor.ts` + `renderElement.ts` Pan/Zoom Culling & Uncached Coords**:
   - Persistent SoA `ViewportVisibilityCache` across pan/zoom (`cullMinX/Y/MaxX/Y`, `version` + `versionNonce` + `hasExternalDeps`, `Renderer.destroy()` cleanup, `_getVisibleElementsWithRenderOffsets` revision coherence); immutable-`Drawable` `WeakMap` cache for curve-ops bounds; cached freedraw local bounds; zero-tuple inline coords in `drawElementFromCanvas`.
4. **Shot #4 — `staticScene.ts` Contiguous Frame Clip Batching**:
   - Batch contiguous runs sharing the **exact resolved active clip frame** (including `null` and frame `elementRenderOverrides` offset) under a single `save`/`roundRect`/`clip`/`restore`; flush cleanly before unclipped `renderLinkIcon` and on per-element exceptions; keep drag backdrop multi-slab path coherent.
5. **Shot #5 — `renderElement.ts` + `shape.ts` Bounded Pixel-Budget LRU & Explicit Canvas Backing-Store Release**:
   - 64M-pixel (~256 MB RGBA) `WeakRef`-keyed LRU on `elementWithCanvasCache` (preserving exported `WeakMap`, `isExporting: true` isolation, no self-eviction of newly drawn canvas, multi-`renderEnvironment` safety) + explicit `canvas.width = 0; canvas.height = 0` release on replacement, eviction, `ShapeCache.delete`, and temporary `uncroppedElementCanvas`.
