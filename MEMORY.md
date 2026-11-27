# Lab Operational Memory (`MEMORY.md`)

> Branch: `ai-lab/excalidraw-pro` (base: `master` `dabd83c`, fork remote: `github` -> `hezhaoqian1/excalidraw`) Workspace: `D:\oss-labs\excalidraw` Dev Server Port: `16573` (`http://127.0.0.1:16573`) Last Updated: `2026-11-27 21:06 +08:00`

---

## 1. Persistent Subagent Registry (REUSE ONLY — NEVER RECREATE)

| Slot | Agent Type | Role | Persistent `conversationId` | Ownership & Rules |
| --- | --- | --- | --- | --- |
| Slot 1 | `canvas-core-agent` | Core Geometry / Perf / UX Engineer (`EnableWriteTools: true`) | `e419a58a-c985-4add-a6db-739ca8ea8817` | `packages/*/src/*` & `packages/excalidraw/*` production code only (plus scratch verification scripts). No native test weakening, no `tests/lab/`, no `git commit`. |
| Slot 2 | `geom-test-agent` | Fuzz, Edge & 2,000-Element Benchmark Engineer (`EnableWriteTools: true`) | `58f3f313-04ad-40dc-bb65-8c72b1fe327f` | `packages/*/tests/lab/*` only. No production code edits, no native test edits, no `git commit`. |
| Slot 3 | `reviewer-agent` | Read-Only Red-Team Core Maintainer (`EnableWriteTools: false`) | `4035d08c-c5dc-4b76-ba36-5bf76246414d` | Strictly read-only. Audits + mandatory pre-commit `VERDICT: APPROVE` / `REQUEST_CHANGES` gate. |

---

## 2. Background Infrastructure & Git Policy

- **5-Minute Daemon Heartbeat**: `9079c920-2e04-49fe-9d82-55f8f770f9cb/task-3` (`CronExpression: "*/5 * * * *"`, `IsDaemon: true`).
- **GitHub Fork Push Policy (17:27 +08:00)**: After EVERY `git commit`, run `git push github ai-lab/excalidraw-pro`. NEVER force push, NEVER push other branches, NEVER push to `origin` (`excalidraw/excalidraw`).
- **Windows Toolchain Note**: PowerShell blocks `.ps1` shims (`yarn.ps1`, `pnpm.ps1`); always use `yarn.cmd` and `.\node_modules\.bin\<tool>.cmd`. PowerShell 5.1 rejects `&&` — chain with `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE };`.

---

## 3. Current Execution State (`21:06 +08:00`)

- **9 Red-Team-Approved Commits Landed & Pushed to `github/ai-lab/excalidraw-pro`** (`0` native `.snap` edits, `tsc` 0 errors across entire monorepo + 85 lab tests).
- **2,000-Sequence + 16,816 `.excalidraw` JSON Round-Trip Fuzzer Progression**: `560/2,000` (baseline) -> `1,412/2,000` (#7 `history.ts`) -> `1,577/2,000` (#8 `delta.ts`, Bench #6 `-41.5%`: `195.06 ms -> 114.16 ms`) -> `1,621/2,000` (#9 `store.ts`).
- **Active Right Now**:
  - `canvas-core-agent`: Implementing **Commit #10 (`packages/element/src/binding.ts` + `packages/element/src/heading.ts`)**.
  - `geom-test-agent`: Enriching `packages/element/tests/lab/elbowAndBinding.fuzz.test.ts` to cover all Commit #10/#11 sites.
  - `reviewer-agent`: Quick read-only pre-check of Commit #12 (`actionProperties.tsx:2077-2263`) ahead of Commit #10 diff gate.
- **Next Immediate Milestones**: Commit #10 (`binding.ts`+`heading.ts`) -> Commit #11 (`resizeElements.ts`) -> Commit #12 (`actionDeleteSelected.tsx`+`actionProperties.tsx`) -> verify **2,000/2,000 (0 failures)** -> Commit #13 (P1 lab suites) -> **Live `http://127.0.0.1:16573` Chromium screenshot verification** -> Priority 2 -> Priority 3.
- **New UI Buttons**: **FROZEN**.

---

## 4. Commit Ledger (`ai-lab/excalidraw-pro`, synced to `github`)

- `dabd83c` — upstream `master` base
- `7a6581b` — `fix(math): guard zero-axis and non-finite inputs in ellipse geometry` (`+328/-98`)
- `7cd8310` — `fix(math): reject degenerate and collinear triangles in triangleIncludesPoint` (`+34/-4`)
- `38a81bd` — `fix(math): harden angle, line, pca, polygon, segment, and utils edge cases` (`+93/-18`)
- `1ef54fb` — `test(lab): lock native baseline, lab docs, and 2,000-element perf benchmark` (`+1267`)
- `d8ac85e` — `fix(math): harden curve intersection and closest-parameter edge cases` (`+1639/-141`)
- `59c0791` — `fix(element): eliminate Undo snapshot mutation, null-drop, and A* deadlocks in elbowArrow` (`+205/-114`)
- `fbee348` — `fix(history): pass cloned snapshot elements to applyLatestChanges in History.perform` (`+1/-1`)
- `a2a8929` — `fix(element): isolate unchanged delta elements, fix redrawBoundArrows, and stop swallowing errors in finally` (`+48/-27`)
- `9696d68` — `fix(element): clear scheduledMicroActions in Store.clear to prevent stale commits` (`+1/-0`)

---

## 5. Key Institutional Lessons Learned

- **Vitest vs `packages/*/dist` Context Split**: After `yarn.cmd build:packages` / `build:*`, ALWAYS run `yarn.cmd rm:build` before Vitest so `Sidebar` tests do not mix `dist/` and `src/` React Contexts.
- **HOST RESOURCE POLICY (HARD CONSTRAINT)**: Host runs 10 projects (~93% RAM, 100% CPU). ALWAYS pass `--minWorkers=1 --maxWorkers=2` (Director) or `--minWorkers=1 --maxWorkers=1` (single-file) to Vitest; strictly **1 heavy process at a time**; immediately shut down `:16573` dev server & Chromium after verification.
- **Prettier & `@types/jest`**: Format edited `.md` docs with `.\node_modules\.bin\prettier.cmd --write <files>`; strictly use 1-arg `expect(val)` in Vitest files (`@types/jest` in `tsconfig.json`).
- **`AGENTS.md` Strict Rules**: Use `app.ownerWindow`/`app.ownerDocument` (or mounted node's `ownerDocument`/`defaultView`) for DOM APIs; prefer `Merge<Base, Overrides>` from `@excalidraw/common/utility-types`.
