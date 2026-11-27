# Excalidraw Deep Refactoring & Evolution Roadmap (`ai-lab/excalidraw-pro`)

> Base branch: `master` (`dabd83c`) | Fork push target: `github/ai-lab/excalidraw-pro` (`hezhaoqian1/excalidraw`) Monorepo layering strictly enforced: `@excalidraw/math` -> `@excalidraw/common` -> `@excalidraw/element` -> `@excalidraw/excalidraw` Compatibility invariant: **100% `.excalidraw` file format & SVG export backward compatibility**, zero native test/snapshot churn, zero `any`/`@ts-ignore`/`eslint-disable`, `app.ownerDocument`/`app.ownerWindow` & `Merge<Base, Overrides>` compliance.

## Wave 0 — Baseline Lock & Lab Infrastructure

- [x] Branch `ai-lab/excalidraw-pro` created from `master` (`dabd83c`) and synced to `github`.
- [x] 5-minute daemon heartbeat scheduled (`*/5 * * * *`).
- [x] Persistent 3-subagent architecture defined (`canvas-core-agent`, `geom-test-agent`, `reviewer-agent`).
- [x] Full native baseline locked in `BASELINE.md` (`155` files / `2,731` passed, `tsc`/`eslint`/`prettier`/`build:packages` 0 errors).
- [x] 2,000-element baseline benchmark locked (`packages/excalidraw/tests/lab/largeCanvas.perf.test.ts`, 7/7 passed).

## Wave 1 — Atomic `@excalidraw/math` Boundary Commits (Zero Snapshot Impact)

- [x] **Commit #1 (`7a6581b`, `ellipse.ts`)**: Guard zero-axis (`rx === 0 || ry === 0`) and non-finite inputs in `ellipseIncludesPoint`, `ellipseDistanceFromPoint`, `ellipseSegmentInterceptPoints`, `ellipseLineIntersectionPoints`; preserve exact native root ordering.
- [x] **Commit #2 (`7cd8310`, `triangle.ts`)**: Reject degenerate/collinear triangles in `triangleIncludesPoint` while preserving boundary-inclusion semantics for `heading.ts`.
- [x] **Commit #3 (`38a81bd`, `angle.ts`, `line.ts`, `pca.ts`, `polygon.ts`, `segment.ts`, `utils.ts`)**: Strict `[0, 2π)` `normalizeRadians`, equal-arc `radiansBetweenAngles`, scale-invariant `linesIntersectAt`, empty-array guards in `polygon.ts`/`pca.ts`, `roundToStep(v, 0)` guard, finiteness guards in `segment.ts`.
- [x] **Commit #4 (`1ef54fb`, Lab Baseline & 2,000-Element Benchmark)**: `BASELINE.md`, `ROADMAP.md`, `DECISIONS.md`, `MEMORY.md`, `HOURLY_BRIEF.md`, `packages/excalidraw/tests/lab/largeCanvas.perf.test.ts`.
- [x] **Commit #5 (`d8ac85e`, `curve.ts` + `geometry.fuzz.test.ts`)**: Multi-root `curveIntersectLineSegment` + multi-valley bounded `curveClosestParameter` preserving exact `transform.test.ts` 48/48 snapshot parity (`packages/math` 84/84).

## Priority 1 — Undo/Redo & Arrow Binding Data Corruption (2,000-Seq + `.excalidraw` Round-Trip Fuzzer Driven)

- [x] **Commit #6 (`59c0791`, `elbowArrow.ts`)**: Deep-clone `fixedSegments` instead of mutating Undo/Redo snapshots in place, fix double-splice/null-drop & A\* deadlocks/overflow (`238/238` binding/history/elbow/transform tests green).
- [ ] **Commit #7 (`packages/excalidraw/history.ts`)**: Pass `nextSnapshot.elements` instead of live mutable `nextElements` at `L220` (preserve `finally { push(historyDelta); }` at `L235-237` per `history.test.tsx:148-204`).
- [ ] **Commit #8 (`packages/element/src/delta.ts`)**: Isolate unchanged `idsToCheck` elements via `deepCopyElement` + restore untouched refs when `version === versionBefore` (`L1466-1549`); remove `changedElements: changed` re-injection & $O(K\cdot N)$ map clone in `redrawBoundArrows` (`L2127-2145`); clamp `Math.max(0, version - 1)` (`L1216`, `L1914`); move `return` out of `finally` (`L994`, `L2073`, `L2244`).
- [ ] **Commit #9 (`packages/element/src/store.ts`)**: Clear `this.scheduledMicroActions = []` inside `Store.clear()` (`L206-209`).
- [ ] **Commit #10 (`packages/element/src/binding.ts` + `packages/element/src/heading.ts`)**: Null guards in `unbindBindingElement` & `extractBinding`, strip ghost arrows in `BindableElement.rebindAffected`, `||` -> `??` in `updateBoundPoint`, `distance === null` in `getHeadingForElbowArrowSnap`, tiny-element ray/zero-vector guard, filter deleted elements in `updateBoundElements` (`L1649-1654`), safe fallbacks in `headingForPointFromDiamondElement`.
- [ ] **Commit #11 (`packages/element/src/resizeElements.ts`)**: Call `unbindBindingElement(latestElement, "end", scene)` symmetrically at `L967`; guard all 6 zero-dim `NaN`/`Infinity` traps (`L314`, `L341/345`, `L822-827`, `L936`, `L1063-1102`, `L1185-1189` & `L1350-1381`).
- [ ] **Commit #12 (`packages/excalidraw/actions/actionDeleteSelected.tsx` + `packages/excalidraw/actions/actionProperties.tsx`)**: Remove premature mid-map mutation, soft-delete bound text & repair bindings on all-points linear delete; strip stale elbow fields on elbow -> sharp/round, force `mode: "orbit"` + `angle: 0` on sharp/round -> elbow, remove the two `// @ts-ignore`s cleanly.
- [ ] **Commit #13 + Live `:16573` Real-Browser Verification**: Confirm 2,000-sequence + `.excalidraw` JSON round-trip fuzzer hits **0 / 2,000 failures**, commit Priority 1 lab suites, launch ephemeral `http://127.0.0.1:16573`, draw linked shapes + simple/elbow arrows, move/rotate/delete/Undo/Redo in real Chromium, assert 0 Console errors, capture proof screenshots, and immediately shut down server & browser.

## Priority 2 — Rotated Element Collision, Bounding Boxes, `mutateElement` & Distribute Integrity

- Fix `bounds.ts:elementsOverlappingBBox` (`L1748` double rotation `2 * element.angle`), `bounds.ts:getLinearElementRotatedBounds` (`L1240`) + `linearElementEditor.ts:getMinMaxXYWithBoundText` (`L2158-2260`), `bounds.ts:getArrowheadPoints` (`L996-1168`) & `getMinMaxXYFromCurvePathOps`.
- Fix `mutateElement.ts` (`L101-140`): `while (--index >= 0)` `points[0]` diff + visual-only `ShapeCache` invalidation.
- Fix `distribute.ts` (`index0 === index1` overlap collapse + `groups.length <= 1` `0/0 = NaN`) + `actionDistribute.tsx` (`predicate`), `shapeActionPredicates.ts:171`, `Actions.tsx:102` (`ownerDocument`).

## Priority 3 — Redraw & Large-Canvas (2,000+ Elements) Performance + Serialization/SVG Stability

- Fix `renderElement.ts` (`startArrowhead || endArrowhead` padding, remove `containingFrameOpacity` cache bust, `ownerDocument` RTL mount), `Renderer.ts` (decoupled `RenderableElementsMap` + hoisted culling), `sizeHelpers.ts`, `staticScene.ts`, `scrollbars.ts`, `interactiveScene.ts`, `App.tsx` (zero-snapshot-risk perf wins).
- Optimize `frame.ts` (inclusive `PRECISION`-padded AABB early-out: `439.88 ms` -> `< 10 ms`), `utils.ts` (200 -> 4 analytical rounded-rect offset curves), `collision.ts` (O(1) strict-interior `isPointInElement`), `snapping.ts` (sweep-line + binary-search `SnapCache`), `dragElements.ts`, `groups.ts`.
- Harden `restore.ts` (finite numeric sanitization + soft-deleted container/frame cleanup under `repairBindings: true`), `export.ts` (`max === 0` guard), `staticSvgScene.ts` (zero empty `<mask>`, negative-coord arrow mask preserving `export.test.ts:312-313`, cropped image `userSpaceOnUse` mask).

## Future Wave (Read-Only Audited — Not Implementing Yet): Multi-User Collaboration + Independent Undo/Redo

Audited read-only by `reviewer-agent` (`17:42`) across `reconcile.ts`, `delta.ts`, `store.ts`, `history.ts`, `fractionalIndex.ts`, `binding.ts`, `App.tsx`, and `excalidraw-app/collab/{Collab,Portal}.tsx`:

- **6 P0 Risks**:
  - **C1 (`reconcile.ts:95,107,117` + `fractionalIndex.ts:223-235`)**: In-place `syncInvalidIndices` mutates live local elements before `Store.scheduleMicroAction`, poisoning `StoreSnapshot` & next local Undo.
  - **C2 (`reconcile.ts:75-120` + `Collab.tsx:782-789` + `Portal.tsx:154-164`)**: Per-element LWW without cross-element binding/layout repair causes live arrows bound to deleted shapes, dual zombie bound-text labels, and detached arrows.
  - **C3 (`store.ts:933-936` + `Collab.tsx:790-793`)**: `StoreSnapshot.detectChangedElements` ignores equal-version `versionNonce` tie-breaks; `Collab`'s `bumpElementVersions` workaround breaks LWW commutativity.
  - **C4 (`reconcile.ts:34-35` + `App.tsx:4985-5008`)**: Missing mid-drag / mid-rotate / mid-linear-edit / mid-crop protection lets remote updates overwrite mid-gesture state and pollute local Undo.
  - **C5 (`binding.ts:2862-2922` + `delta.ts:1977-1981`)**: `BindableElement.rebindAffected` lacks arrow verification (ghost arrows), and Redo can steal remotely rebound arrows.
  - **C6 (`binding.ts:2824-2853`)**: Frames never list children in `boundElements`, so Peer A undoing frame creation leaves Peer B's children with dangling `frameId` to deleted frame.
- **5 P1 Risks**: **C7** (`resolveConflicts` in-place `squash` + non-cancelling `mergeBoundElements`), **C8** (silent Undo-skipping cascades & irreversible Redo erasure when Peer B deletes Peer A's recent element), **C9** (`reorderElements` fallback mutating unchanged caller elements in-place), **C10** (`createGetter` partial skeleton injection), **C11** (`Collab.tsx:973` deprecated `getSceneVersion` sum drop silencing broadcasts after element pruning).
- **1 P2 Cluster (C12)**: wholesale `groupIds` overwrite, delayed `selectedElementIds` clear on `EVENTUALLY`, `updateScene` `appState` snapshot spread, `lockedMultiSelections` missing existence check, unsequenced `async decryptPayload`.
- **Planned Verification Harness**: Deterministic 2-peer in-process simulation (`collabUndo.fuzz.test.ts`) covering 8 scenarios (**S1–S8**: concurrent delete vs arrow bind, dual bound-text, fractional-index collision + unrelated Undo, equal-version tie-break Undo isolation, mid-drag remote edit, frame Undo with remote child, remote arrow rebind between Undo & Redo, remote deletion + pruning broadcast drop).

## Deferred Normal-Path Precision / Discretization Evaluations (Do Not Churn Snapshots)

- **`curveIntersectLineSegment` uniform `1e-10` root tolerance** vs legacy `1e-4` single-root Newton (`transform.test.ts` Snapshot 4 locks `1.5e-5` residual).
- **`curveClosestParameter` 64-step golden-section** vs legacy 30-step bisection (`transform.test.ts` Snapshot 11 `labelPosition` locks 30-step stop point by `3.8e-4`).
- **`deconstructDiamondElement` `curveOffsetPoints` step count (`50` -> `10`)**: evaluate against `transform.test.ts` Snapshot 4 before altering so zero native snapshots shift.
- **`App.tsx:5704-5741` arrow-key nudge `fixedPoint`**: recalculates `fixedPoint` without snapping via `updateBoundArrow` (can drift `0.008px` on subsequent Undo->Redo if nudged to exact center `0.5`).

## Frozen Until Core Defect Remediation & Live Verification Complete

- **Wave 4 New UI Buttons / Chrome** (Smart Tidy-Up button, Canvas Frame Outline panel, Minimap UI additions): **FROZEN** per Human Director directives (`13:56`, `16:27`).
