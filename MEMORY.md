# Lab Operational Memory (`MEMORY.md`)

> Branch: `ai-lab/excalidraw-pro` (base: `master` `dabd83c`, fork remote: `github` -> `hezhaoqian1/excalidraw`) Workspace: `D:\oss-labs\excalidraw` | Ephemeral Dev Server Port: `16573` (`http://127.0.0.1:16573`) Last Updated: `2026-11-28 18:40 +08:00`

---

## 1. Active Execution Protocol (Updated `2026-11-28 18:38 +08:00`)

- **15-Minute Silent Daemon Heartbeat**: `CronExpression: "*/15 * * * *"` (`IsDaemon: true`; old 5-minute heartbeat retired). When firing with nothing actionable, end the turn immediately with **zero tool calls and zero recap output**.
- **Ephemeral Fresh Subagents (`Model: "inherit"`)**: Do **not** reuse old long-lived subagent sessions. Spawn a fresh subagent per independent task (parallelizing independent tasks whenever safe):
  - Implementation / edits / tests: `invoke_subagent(TypeName="DeepCoder", Model="inherit", ...)`
  - Investigation / audits / mandatory pre-commit read-only diff reviews: `invoke_subagent(TypeName="DeepInvestigator", Model="inherit", ...)`
- **Pre-Commit & Push Gate**: Every commit MUST pass `tsc` + `eslint --max-warnings=0` + Prettier + native/lab tests (zero `.snap` edits) AND receive explicit `VERDICT: APPROVE` from a fresh read-only `DeepInvestigator`, then immediately run `git push github ai-lab/excalidraw-pro` (never force-push, never bypass git hooks, never push to `origin`).
- **`HOURLY_BRIEF.md` Cadence**: Update ONLY on new commits, milestones, or new human decisions.

---

## 2. Retired Persistent Subagents — Final Handoff Ledger (DO NOT RE-DISPATCH)

| Retired Agent | Old `conversationId` | Completed Work & Exact Handoff State |
| --- | --- | --- |
| `canvas-core-agent` | `e419a58a-c985-4add-a6db-739ca8ea8817` | Completed Commits `#1`–`#21` (all merged & pushed through `eb8d2b3`). On Commit `#22`, completed uncommitted edits to `packages/element/src/distribute.ts`, `packages/element/src/sizeHelpers.ts`, `packages/excalidraw/actions/actionDistribute.tsx`, and `packages/excalidraw/scene/Renderer.ts` before hitting 429; **`snapping.ts`, `App.selectionTool.ts`, and `App.tsx` remain to be implemented by fresh `DeepCoder`**. |
| `geom-test-agent` | `58f3f313-04ad-40dc-bb65-8c72b1fe327f` | Built all 8 lab suites (`5` committed & pushed: `geometry.fuzz`, `largeCanvas.perf`, `elbowAndBinding.fuzz`, `undoRedoStateMachine.fuzz`, `renderCacheAndBindingUndo.fuzz`; `3` uncommitted ready to bundle: `cullingAndSnapping.edge`, `rotatedBoundsAndSelection.fuzz`, `roundtripSerialization.fuzz`). Completed Bench #3 snapping parity probes (`3A`–`3D`, ESLint 0 warnings) in `largeCanvas.perf.test.ts` and completed full read-only snapshot inventories for Commits `#24` & `#25`. |
| `reviewer-agent` | `4035d08c-c5dc-4b76-ba36-5bf76246414d` | Issued `VERDICT: APPROVE` for all 22 merged commits (`#1`–`#21` + `#19b`). Completed full read-only pre-audits (all snapshot landmines & SHA-256 constraints documented) for: Commit `#22` (`snapping.ts` `++c > VISIBLE_GAPS_LIMIT_PER_AXIS` trap, `origIndex` tie-breaks, `App.selectionTool.ts` `setState` guards, `Renderer.ts` + `sizeHelpers.ts` safe per-type bleeds, `distribute.ts`/`actionDistribute.tsx`), Commit `#24` (`bounds.ts`, `linearElementEditor.ts`, `mutateElement.ts`), Commit `#25` (`restore.ts` Traps A/B, `staticSvgScene.ts` `<mask>` contract + `L640` `NaN`, `export.ts:758` `exportScale <= 0`, `cropElement.ts`), and Multiplayer `reconcile.ts` (`C1–C6`). |

---

## 3. Current Technical State & Active Targets

- **Committed & Pushed (`22` commits on `github/ai-lab/excalidraw-pro`, `0` native `.snap` edits)**:
  - `#1`–`#16` (`7a6581b`..`1db94fd`): Math edge hardening + `geometry.fuzz` (26/26), baseline + `largeCanvas.perf`, Undo/Redo & Binding P0/P1 hardening + `elbowAndBinding.fuzz` (14/14).
  - `#17` `680e3e8` + `#18` `fd683f4` + `#19` `ab44af4` + `#19b` `7e16891`: **`6,000 / 6,000` Undo/Redo Fuzzer PASS** (`50,005 / 50,005` JSON round-trips 0 drift, `undoRedoStateMachine.fuzz` committed), `:16573` live Chromium Undo/Redo `20/20` PASS + screenshots archived, `:16573` 2,000-el + 4-Frame drag `before` baseline locked (`exportHash = 6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc`, Phase 3 `p95 = 26.29 ms`, `max = 52.24 ms`).
  - `#20` `6990581`: `frame.ts` + `dragElements.ts` + `largeCanvas.perf.test.ts` (**Bench #4 `439.88 ms -> 1.36 ms`, `323x` speedup**, 100% geometric oracle parity).
  - `#21` `eb8d2b3`: `renderElement.ts` + `staticScene.ts` + **`renderCacheAndBindingUndo.fuzz.test.ts` (11/11 GREEN)** — eliminates ~1,800 redundant `ctx.save()/restore()` calls/frame (`#1` Chrome CPU Profile hotspot: `49.0%` rendering).
- **Live Chrome V8 CPU Profile (`ab44af4` baseline, Phase 3 40-el group drag at `zoom=0.35`, snap ON)**:
  - `#1` Rendering: `49.0%` (`236.0 ms` — `ctx.save()` `54.4 ms`, `drawImage` `46.6 ms`, `ctx.restore()` `9.9 ms`) -> tackled in `#21` + `#22` `Renderer.ts`.
  - `#2` Alignment Snapping: `20.1%` (`96.7 ms` — `getVisibleGaps` `30.9 ms`, `rangesOverlap` `18.5 ms`, `getGapSnaps` `14.2 ms`, `maybeCacheVisibleGaps` `11.2 ms`, `~55 ms` Step-1 spike!) -> target of `#22`.
  - `#3` React Sync Re-renders During Drag: `13.7%` (`66.1 ms` / `88.5 ms` incl.) -> target of `#22` (`App.selectionTool.ts` structural `snapLines` & drag-flag `setState` guards).
  - `#4` Selection / App / Bounds Scans: `11.3%` (`getSelectedElements` `15.8 ms` self!) -> target of `#22` (`selectedOriginalElements` $O(|S|)$ lookup).
- **Active Goal**: Land Commit `#22` (bundling `cullingAndSnapping.edge.test.ts` 9/9 GREEN), re-measure live on `:16573` to hit **p95 ≤ 16 ms (locked 60fps), max ≤ 33 ms** with **100% byte-for-byte identical `.excalidraw` export SHA-256 (`6c1d7f13...`)**, then land Commits `#24` (`rotatedBoundsAndSelection.fuzz.test.ts` 11/11) & `#25` (`roundtripSerialization.fuzz.test.ts` 7/7), then Multiplayer `reconcile.ts` (`C1–C6`).
- **New UI Buttons**: **FROZEN**.

---

## 4. Key Institutional Guardrails

- **HOST RAM POLICY (HARD CONSTRAINT)**: Strictly **1** heavy process at a time (`tsc`, Vitest, build, or Chromium); Vitest MUST use `--minWorkers=1 --maxWorkers=1` (or `--maxWorkers=2`); kill `:16573` dev server & Chromium immediately after every Playwright run.
- **Playwright Chromium Path**: `C:\Users\hezha\AppData\Local\ms-playwright\chromium-1248\chrome-win64\chrome.exe`.
- **Vitest vs `packages/*/dist`**: Always run `yarn.cmd rm:build` after `build:packages` before Vitest.
- **Windows Toolchain**: Always use `yarn.cmd` and `.\node_modules\.bin\<tool>.cmd`; chain PowerShell 5.1 commands with `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE };`.
- **`AGENTS.md` Rules**: Use `app.ownerWindow`/`app.ownerDocument` (or mounted node's `ownerDocument`/`defaultView`) for DOM APIs; prefer `Merge<Base, Overrides>`.
