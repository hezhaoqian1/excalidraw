# Lab Operational Memory (`MEMORY.md`)

> Branch: `ai-lab/excalidraw-pro` (base: `master` `dabd83c`, fork remote: `github` -> `hezhaoqian1/excalidraw`) | Workspace: `D:\oss-labs\excalidraw` | Ephemeral Dev Server Port: `16573` (`http://127.0.0.1:16573`) | Last Updated: `2026-11-29 03:33 +08:00`

---

## 1. Active Execution Protocol (Updated `2026-11-29`)

- **Long-Lived Subagent Policy (`AGENTS.md`, `2026-11-29`)**:
  - **One long-lived conversation per role** — reuse via `send_message`, **NEVER rotate on a timer or to "refresh state"**.
  - Rotate a role conversation **ONLY** in 3 situations: (1) context window getting tight, (2) 2 consecutive rounds with zero output, or (3) the role's track is finished and switching tracks. Write a handoff here in `MEMORY.md` **only before an actual rotation** (not every round).
  - **Active Long-Lived Role Sessions**:
    - Drag/Perf Implementation (`DeepCoder`): `ac83bcaf-e8a5-4ea3-9037-06bbfe9b57d4` (`idle`, completed Drag Shot 1 `491ddbb` cleanly).
    - Read-Only Red-Team Reviewer (`DeepInvestigator`): `ee994ba5-763d-40a8-aed9-1decd5e4113e` (`idle`; L0 `8f025032` issued `APPROVE`, second pass `3c34512e` flagged 1 real follow-up defect in `InteractiveCanvas.tsx:225-240` `selectionColorCacheRef` dark-mode `<StrictMode>` poisoning — logged in §3 item #1 below).
- **15-Minute Silent Daemon Heartbeat**: `CronExpression: "*/15 * * * *"` (`IsDaemon: true`, `task-2832`). When nothing is actionable, end the turn with **zero tool calls and minimal output (`·`)**.
- **Pre-Commit & Push Gate**: Every commit MUST pass Prettier, `eslint --max-warnings=0`, `tsc --noEmit`, targeted Vitest (`--minWorkers=1 --maxWorkers=1`, zero `.snap` edits), and read-only red-team `VERDICT: APPROVE`. Push to `github/ai-lab/excalidraw-pro` (never force-push, never bypass hooks, never push to `origin`).
- **One-Shot-One-Measure Drag Discipline**: Optimize ONE user-visible large-canvas drag bottleneck at a time (no invisible micro-tuning), commit, and immediately measure 3 trials + V8 CPU Profile on `http://127.0.0.1:16573` before picking the next bottleneck.
- **New UI Buttons**: **FROZEN**.

---

## 2. Current Commit Ledger (`#1`–`#26`, Working Tree Clean)

- **Pushed to `github/ai-lab/excalidraw-pro` (`#1`–`#22b`, through `025ad5b`)**:
  - `#1`–`#19b` (`7a6581b`..`7e16891`): Math hardening + `geometry.fuzz` (26/26), `6,000/6,000` Undo/Redo (`50,005/50,005` JSON round-trips 0 drift, `undoRedoStateMachine.fuzz`, `elbowAndBinding.fuzz`), `:16573` Undo/Redo `20/20` PASS + 2,000-el `before` baseline locked (`exportHash = 6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc`).
  - `#20` `6990581` (`frame.ts`, `dragElements.ts`, `Bench #4: 439.88 ms -> 1.36 ms`), `#21` `eb8d2b3` (`renderElement.ts`, `staticScene.ts`, `renderCacheAndBindingUndo.fuzz` 11/11), `#22a` `9ce473b` (`Renderer.ts`, `sizeHelpers.ts`, `distribute.ts`, `actionDistribute.tsx`), `#22b` `025ad5b` (`snapping.ts`, `App.selectionTool.ts`, `App.tsx`, `cullingAndSnapping.edge` 9/9).
- **Committed Locally (Pending User `gh auth refresh -h github.com` to Push)**:
  - `#24` `ef8f96d`: `bounds.ts`, `linearElementEditor.ts`, `mutateElement.ts`, `rotatedBoundsAndSelection.fuzz.test.ts` (11/11).
  - `#23` `413ce23` + `ca88d95`: `staticScene.ts` drag backdrop cache + `renderElement.ts` fast-path blits + `after_23` `:16573` screenshot.
  - `#25` `c3ee297`: `restore.ts` sanitization & 2-pass binding repair + `export.ts` + `staticSvgScene.ts` rotated arrow `<mask>` (Audit Finding 5) + `cropElement.ts` + `roundtripSerialization.fuzz.test.ts` (7/7 — **all 8/8 lab suites committed**).
  - `f62f22e`: `AGENTS.md` long-lived subagent session policy.
  - `#26` `491ddbb` (**Drag Shot 1**): Direct canvas fast path + `Renderer._getRenderableElementsMap` memoization + `LocalData.save` active-gesture deferral + `App.selectionTool.ts` resize/alt-dup guards + `cullingAndSnapping.edge.test.ts` (14/14; 15 post-fix suites 445/445 PASS + 15 wider suites 313/313 PASS, 0 `.snap` diffs).

---

## 3. Remaining Queue & Open Audit Findings (0 Uncommitted/Failing Files Left)

All 10 Drag Shot 1 files passed every check and are committed in `491ddbb`. Remaining tracked items:

1. **Immediate Follow-Up Fix Before/Alongside `:16573` Benchmark (Confirmed by `ee994ba5` / `3c34512e`)**:
   - **`packages/excalidraw/components/canvases/InteractiveCanvas.tsx:225-240` (`selectionColorCacheRef`, `[P1]`)**: Under React 19 `<StrictMode>` (`excalidraw-app/index.tsx:17`), `<Excalidraw theme="dark" />` runs `InteractiveCanvas`'s passive `useEffect` BEFORE `App.componentDidUpdate` adds `.theme--dark`, poisoning `selectionColorCacheRef` with light-mode `#6965db` until manual theme toggle; cross-document popout adoption also leaves cache stale. **Minimal 4-line fix**: key `selectionColorCacheRef` on `(container, ownerDocument: container?.ownerDocument ?? null, isDarkClass: container?.classList.contains("theme--dark") ?? false, theme: params.appState.theme)` + add `<StrictMode><Excalidraw theme="dark" /></StrictMode>` regression test in `cullingAndSnapping.edge.test.ts`.
   - **`packages/excalidraw/components/App.tsx:5103-5129` (non-blocking 1-line guard)**: Add `this.state.activeLockedId !== null` to `canUseDirectCanvasFrame` (plus `Reflect.deleteProperty(ownerWindow, "devicePixelRatio")` fallback and `LocalData` `afterEach` cleanup in `cullingAndSnapping.edge.test.ts`).
2. **Measure Drag Shot 1 (`491ddbb` + above 5-line fix) on `:16573`**:
   - Start ephemeral `:16573` Vite (`VITE_APP_ENABLE_ESLINT=false`), run 3 uninstrumented trials of `verify_16573_large_canvas_drag.mjs` + `profile_16573_drag_cpu.mjs ... after_shot1`, kill `:16573` immediately, verify SHA-256 `6c1d7f13...`, record before/after numbers in `HOURLY_BRIEF.md`.
3. **Remaining Large-Canvas Drag Shots (from `5487db87` Audit & `after_23` V8 CPU Profile)**:
   - **Drag Shot 2 (Finding 3 `[P0]`)**: `App.tsx:6697-6773` `getTopLayerFrameAtSceneCoords` O(N) full-scene hit-scan (`49.48 ms` / `20.2%` P1; `29.51 ms` / `11.8%` P3) -> zero-alloc top-down reverse probe preserving `iframeLikes` order & `!isClippedByFrameAt`.
   - **Drag Shot 3 (Finding 2 `[P0]` + Finding 9 `[P2]`)**: `staticScene.ts:897-1296` split-retaining / multi-slab backdrop cache eliminating Step 13 (`24–27 ms`) frame-crossing re-bake & bound-arrow z-span collapse + new `dragBackdropCache.test.ts` + `renderElement.ts:846-854` null-safe `context.getTransform?.()`.
   - **Drag Shot 4 (Finding 6 `[P1]`, if Phase 3 still > 16 ms)**: `snapping.ts:180-205, 832-837, 1009-1014` replace `prefixMaxOverlapEnd` (O(M) collapse under wide frames; `collectVerticalGapSnaps = 7.12 ms` self) with static implicit max-segment tree (`O(log M + K)`).
4. **Remaining Correctness Audit Findings (`5487db87`, bundled with regression tests & final re-audit)**:
   - **Finding 1 `[P0]`**: `packages/element/src/renderElement.ts:1313-1314` — PNG/Canvas export bound-arrow `shiftX/shiftY` overwrite shifts 4-pt U-curve arrows by `+14.81 px, +6.25 px`.
   - **Finding 4 `[P1]`**: `packages/element/src/bounds.ts:99-159` (`ElementBounds` stale cache on `versionNonce` / bound-text undo/redo / `editingTextElement`) & `packages/element/src/linearElementEditor.ts:134-144, 2097-2132` (`BoundTextPositionCache` incomplete key causing label drift).
   - **Finding 8 `[P1]`**: `packages/element/src/dragElements.ts:120-196` — 2-pass batched `updateBoundElements`/`moveFrameArrows`/`unbindBindingElement` (`informMutation: false` -> single `scene.triggerUpdate()`).
5. **Multiplayer Collaboration Track**: `reconcile.ts` (`C1–C6`) + `collabUndo.fuzz.test.ts`.
6. **GitHub Push Blocker (User Action)**: Local keyring token expired (`gh auth refresh -h github.com` needed to push `ef8f96d..HEAD` to `github/ai-lab/excalidraw-pro`).

---

## 4. Key Institutional Guardrails

- **HOST RAM POLICY (HARD CONSTRAINT)**: Strictly **1** heavy process at a time (`tsc`, Vitest, build, or Chromium); Vitest MUST use `--minWorkers=1 --maxWorkers=1` (or `--maxWorkers=2`); kill `:16573` dev server & Chromium immediately after every Playwright run.
- **Playwright Chromium Path**: `C:\Users\hezha\AppData\Local\ms-playwright\chromium-1248\chrome-win64\chrome.exe`.
- **Vitest vs `packages/*/dist`**: Always run `yarn.cmd rm:build` after `build:packages` before Vitest.
- **Windows Toolchain**: Always use `yarn.cmd` and `.\node_modules\.bin\<tool>.cmd`; chain PowerShell 5.1 commands with `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE };`.
- **`AGENTS.md` Rules**: Use `app.ownerWindow`/`app.ownerDocument` (or mounted node's `ownerDocument`/`defaultView`) for DOM APIs; prefer `Merge<Base, Overrides>`.
