# Excalidraw Deep Refactoring & Evolution Roadmap (`ai-lab/excalidraw-pro`)

> Base branch: `master` (`dabd83c`) Monorepo layering strictly enforced: `@excalidraw/math` -> `@excalidraw/common` -> `@excalidraw/element` -> `@excalidraw/excalidraw` Compatibility invariant: **100% `.excalidraw` file format & SVG export backward compatibility**, zero native test/snapshot churn, zero `any`/`@ts-ignore`/`eslint-disable`, `app.ownerDocument`/`app.ownerWindow` & `Merge<Base, Overrides>` compliance.

## Wave 0 — Baseline Lock & Lab Infrastructure

- [x] Branch `ai-lab/excalidraw-pro` created from `master` (`dabd83c`).
- [x] 5-minute daemon heartbeat scheduled (`*/5 * * * *`).
- [x] Persistent 3-subagent architecture defined (`canvas-core-agent`, `geom-test-agent`, `reviewer-agent`).
- [x] Full native baseline locked in `BASELINE.md` (`155` files / `2,731` passed, `tsc`/`eslint`/`prettier`/`build:packages` 0 errors).
- [x] 2,000-element baseline benchmark locked (`packages/excalidraw/tests/lab/largeCanvas.perf.test.ts`, 7/7 passed).

## Wave 1 — Atomic `@excalidraw/math` Boundary Commits (Zero Snapshot Impact)

- [x] **Commit #1 (`7a6581b`, `ellipse.ts`)**: Guard zero-axis (`rx === 0 || ry === 0`) and non-finite inputs in `ellipseIncludesPoint`, `ellipseDistanceFromPoint`, `ellipseSegmentInterceptPoints`, `ellipseLineIntersectionPoints`; preserve exact native root ordering.
- [x] **Commit #2 (`7cd8310`, `triangle.ts`)**: Reject degenerate/collinear triangles in `triangleIncludesPoint` while preserving boundary-inclusion semantics for `heading.ts`.
- [x] **Commit #3 (`38a81bd`, `angle.ts`, `line.ts`, `pca.ts`, `polygon.ts`, `segment.ts`, `utils.ts`)**: Strict `[0, 2π)` `normalizeRadians`, equal-arc `radiansBetweenAngles`, scale-invariant `linesIntersectAt`, empty-array guards in `polygon.ts`/`pca.ts`, `roundToStep(v, 0)` guard, finiteness guards in `segment.ts`.
- [x] **Commit #4 (Lab Baseline & 2,000-Element Benchmark)**: `BASELINE.md`, `ROADMAP.md`, `DECISIONS.md`, `MEMORY.md`, `HOURLY_BRIEF.md`, `packages/excalidraw/tests/lab/largeCanvas.perf.test.ts`.
- [ ] **Commit #5 (`curve.ts` + `geometry.fuzz.test.ts`)**: Multi-root `curveIntersectLineSegment` + multi-valley bounded `curveClosestParameter` preserving exact `transform.test.ts` 48/48 snapshot parity (pending `reviewer-agent` delta `APPROVE`).

## Priority 1 — Undo/Redo & Arrow Binding Data Corruption (PR-1C)

- Fix `elbowArrow.ts`: deep-clone `fixedSegments` instead of mutating Undo/Redo snapshots in place (`L124,157,176,220,509,535`), fix double-splice index shift & multi-collapse index drift, guard A\* closed-endpoint deadlock + `global[0][0]` orthogonal fallback + `bendMultiplier` overflow cap (preserving all 17 exact-coordinate tests in `elbowArrow.test.tsx`).
- Fix `resizeElements.ts`: call `unbindBindingElement(latestElement, "end", scene)` symmetrically on single-element arrow resize (no dangling `boundElements`), guard zero-width/zero-height division-by-zero (`NaN`/`Infinity`) across single & multi-element resize (preserving `0`-axis linear elements & `actionFlip`).
- Fix `binding.ts` & `heading.ts`: guard `if (boundElement)` in `unbindBindingElement` & `extractBinding`, replace falsy `||` with `??` in `updateBoundPoint` (prevent coord `0` jump inside target), fix `if (distance === null)` in `getHeadingForElbowArrowSnap`, guard tiny-element outline ray & zero-vectors, replace throwing Vitest `invariant`s in `headingForPointFromDiamondElement` with safe fallbacks.
- Fix `delta.ts` + `binding.ts:1650`: pre-merge `elementsMap` with `changed` once in `ElementsDelta.redrawBoundArrows` (eliminating $O(K \cdot N)$ Undo/Redo map-cloning stall).
- Fix `distribute.ts` + `actionDistribute.tsx`: fix P0 overlap center-collapse (`index0 === index1`) and missing `predicate` (`Alt+H` 1-element `0/0 = NaN` & Frame orphan move).

## Priority 2 — Rotated Element Collision, Bounding Boxes & `mutateElement` Integrity (PR-1B)

- Fix `bounds.ts:elementsOverlappingBBox` (`L1748`): remove double rotation (`2 * element.angle`) causing false marquee selection in empty space.
- Fix `bounds.ts:getLinearElementRotatedBounds` (`L1240`) & `linearElementEditor.ts:getMinMaxXYWithBoundText` (`L2158-2260`): eliminate world-vs-local coordinate mixing for rotated bound-text arrows and vertical-arrow (`x1 === x2`) quadrant degeneracy.
- Fix `bounds.ts:getArrowheadPoints` (`L996-1168`) & `getMinMaxXYFromCurvePathOps`: guard `ops.length < 2`, zero-length end segment (`distance === 0` -> `NaN` arrowhead), `"lineTo"`/`"qcurveTo"`, and empty point arrays (preserving exact `bounds.test.ts:139-161` floats).
- Fix `mutateElement.ts` (`L101-140`): fix `while (--index)` skipping `points[0]` diff detection; invalidate `ShapeCache` on visual/geometry props ONLY (never on pure `x`/`y`/`angle`/`opacity` transforms).

## Priority 3 — Redraw & Large-Canvas (2,000+ Elements) Performance + Serialization/SVG Stability

- Fix `renderElement.ts`: fix `element.startArrowhead || element.endArrowhead` typo in `getCanvasPadding`; stop `containingFrameOpacity` from invalidating offscreen element bitmaps; replace global `document.body` RTL mount with `context.canvas.ownerDocument?.body`.
- Optimize `Renderer.ts`, `sizeHelpers.ts`, `staticScene.ts`: decouple `getRenderableElementsMap` memoization from `scrollX`/`scrollY`/`zoom`; hoist viewport-to-scene bounds; element-aware viewport culling margin; replace unstable `Math.tan` in `getLockedLinearCursorAlignSize` with exact vector dot-product projection; eliminate double `.filter()` in `_renderStaticScene`.
- Optimize `frame.ts`, `utils.ts`, `collision.ts`, `snapping.ts`, `dragElements.ts`, `groups.ts`, `linearElementEditor.ts`: inclusive `PRECISION`-padded AABB early-out in `isElementIntersectingFrame` (`439.88 ms` -> target `< 10 ms`), analytical 200->4 offset curves in `deconstructRectanguloidElement`, O(1) strict-interior `isPointInElement`, sweep-line visible gaps + binary-search `SnapCache` + `sideOffsetBottom` `round()`, batched drag updates & O(N) group helpers.
- Harden `restore.ts`, `export.ts`, `staticSvgScene.ts` (finite-number sanitization, soft-deleted target cleanup on `repairBindings`, `max === 0` export guard, clean SVG `<mask>` & precision without breaking `export.test.tsx.snap`).
- Live Chromium E2E verification on `http://127.0.0.1:16573` (draw shapes, connect arrows/elbow arrows, rotate/resize, undo/redo, zero Console errors, screenshot capture, immediate server/browser teardown).

## Deferred Normal-Path Precision / Discretization Evaluations (Do Not Churn Snapshots)

- **`curveIntersectLineSegment` uniform `1e-10` root tolerance** vs legacy `1e-4` single-root Newton (`transform.test.ts` Snapshot 4 locks `1.5e-5` residual).
- **`curveClosestParameter` 64-step golden-section** vs legacy 30-step bisection (`transform.test.ts` Snapshot 11 `labelPosition` locks 30-step stop point by `3.8e-4`).
- **`deconstructDiamondElement` `curveOffsetPoints` step count (`50` -> `10`)**: evaluate against `transform.test.ts` Snapshot 4 before altering so zero native snapshots shift.

## Frozen Until Core Defect Remediation & Live Verification Complete

- **Wave 4 New UI Buttons / Chrome** (Smart Tidy-Up button, Canvas Frame Outline panel, Minimap UI additions): **FROZEN** per Human Director directives (`13:56`, `16:27`).
