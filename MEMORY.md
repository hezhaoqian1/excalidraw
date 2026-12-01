# Lab Operational Memory (`MEMORY.md`)

> Branch: `ai-lab/excalidraw-pro` (base: `master` `dabd83c`, fork remote: `github` -> `hezhaoqian1/excalidraw`) | Workspace: `D:\oss-labs\excalidraw` | Ephemeral Dev Server Port: `16573` (`http://127.0.0.1:16573`) | Last Updated: `2026-12-01 23:39 +08:00`

---

## 子代理交接 — `canvas-core-agent` 轮换（2026-12-01 23:39，会话 `b1883906` → 后继）

- **轮换原因**：Perf-1 / Perf-2 赛道全部收官验收完成，按 `SUBAGENT_POLICY.md`（赛道切换 + 人类总监指令）执行干净轮换。
- **本轮已合入并验证的提交（当前 `HEAD = ba15054`，工作区干净，全量单测 `165/165` 文件 / `3,105/3,105` 活跃用例全绿，`0` `.snap` 改动）**：
  - **`#93`（`9ba7a42`）**：Wave 8 收官 — `listMarker.ts`（修 `isNonDeletedElement` 从 `.` 导入 + 列表编号扩缩同步绑定箭头）、`App.tsx`（粘贴/素材库扩高容器同步简单与弯头箭头）、`textWysiwyg.tsx` + `App.text.ts`（将自由文本 `onSubmit` 绑定箭头同步前移到 `scheduleCapture()` / `flushSync` 之前保证单步 Undo 原子性）、`actionProperties.tsx`（`actionChangeTextAlign`/`actionChangeVerticalAlign` 不可变克隆 + 箭头同步）、`delta.ts`（`ElementsDelta.redrawBoundArrows` 合并 `textResizedContainerIds` 且 Branch 1 补 `!textResizedContainerIds?.has(id)` 守卫防 Undo 弯头箭头内埋）。8 套单测 412/412 PASS，`tsc` 0，红队 APPROVE。
  - **`Perf-1`（`4d53243`）**：`packages/element/src/bounds.ts` 3-tier WeakMap 平移不变 `localBounds` 缓存（Bench #7 200 子元素 Frame 拖拽 `80.05 -> 16.36 ms` `-79.6%` / `4.89×`，checksum `267044301.44` 逐位一致；`:16573` FD2 `bounds.ts 10.65 -> 7.67 ms` `-28.0%`、`gcMs -40.3%`、`.excalidraw` SHA-256 逐字节锁死 `6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc`）。9 套单测 296/296 PASS，`tsc` 0，Round 1 APPROVE。
  - **`Perf-2`（`3978057`）**：`packages/excalidraw/snapping.ts` `buildDirectSoAGapIndexForAxis` 1 趟稠密秩计数排序替掉 8 趟 Float64 基数排序（Bench #3 `15.88 -> 12.55 ms` `-21.0%`，Bench #8 700 元素冷构建 min `9.58 -> 6.67 ms` `-30.4%`，`ovChecksum=1099341.84` 逐位一致；`:16573` SHA-256 逐字节一致）。5 套单测 160/160 PASS，`tsc` 0，Round 1 APPROVE。
- **后继 `canvas-core-agent` 必知关键不变量与防踩坑清单**：
  1. **严格 TypeScript / 测试夹具**：禁止 `any`/`@ts-ignore`/`@ts-expect-error`/`eslint-disable`/2 参数 `expect()`；测 `ElementsDelta.updated[id].inserted` 上子类专属字段（如 `textAlign`）须用 `toMatchObject` 或类型收窄，不能直接属性访问；`newTextElement` 会按内容重测 `width`/`height`（测试断言需读 `label.width`/`label.height`）；`API.createElement` 默认 `width: 100`（短文本缩扩用例需显式传实测宽高）。
  2. **`packages/element/src/delta.ts` 契约**：`ElementsDelta.redrawTextBoundingBoxes` 在 Undo/Redo/协同 apply 阶段强制保持“容器包住绑定文本”，会通过 `textResizedContainerIds` 通知 `redrawBoundArrows`——必须保持 `idsToRedraw` 合并 `changed.keys()` 与 `textResizedContainerIds`，且 Branch 1 & Branch 2 均以 `!textResizedContainerIds?.has(id)` 守卫。
  3. **`packages/element/src/bounds.ts` 3-tier WeakMap 契约**：Tier 1 精确命中（0 分配）→ Tier 2 平移命中（`x + localX1`，0 累积漂移，原位覆写 cache entry；`isLinear && boundText && points.length < 2` 禁复用；`isFinite` 守卫防 `NaN`/`±Infinity` 毒化）→ Tier 3 冷路径（本地原点 `(0,0)` 计算 + 线性原位变更清 stale `ShapeCache`）；`isBoundToContainer` 始终跳过缓存；`bounds.test.ts` 4 个 bit-exact `toEqual` 不得破坏。
  4. **`packages/excalidraw/snapping.ts` 稠密秩与别名铁律**：`vOrder` 别名 `radixIdxScratchA/B`，必须在 `cacheSnapData` 中先把 `hMinYRank`/`vMinXRank`/`xRankValues`/`yRankValues` 建完再调 `buildDirectSoAGapIndexForAxis`；空场景守 `groupCount === 0`；`-0` 归一为 `0`；复用 scratch（含 `gapTmpOvRankScratch`/`gapOrderScratch`/`gapRankCountsScratch`）上限锁死 `GAP_SCRATCH_MAX = 65536`（超限走瞬态数组不常驻），且切勿单独扩容 `radixIdxScratchA`（须与 `radixEncodedScratch`/`radixIdxScratchB` 等长，当前 `gapOrderScratch` 已完全解耦）。
  5. **快照与现有契约红线**：严禁改任何 `.snap`；`contextmenu.test.tsx.snap` 序列化 action 对象所有键，禁增删 `predicate`/`viewMode` 元数据；`wrap.test.tsx:637` 含锁定成员编组仍允许被 Frame 包裹是原生有意契约，切勿误伤；严禁未获授权动渲染管线（`staticScene.ts`/`interactiveScene.ts`/`renderElement.ts`/`staticSvgScene.ts`）或新增 UI 按钮；Vitest 必带 `--minWorkers=1 --maxWorkers=1`；PowerShell 5.1 禁 `&&`。
- **当前接力状态**：`HEAD = ba15054`（除本交接编辑外工作区完全干净），全量 `165/165`（`3,105/3,105`）全绿，可直接承接 **Wave 9（`#94`–`#97`）**！

---

## 子代理交接 — `canvas-core-agent` 轮换（2026-12-01 21:46）

- **轮换原因**：原 `canvas-core-agent`（`7bf88679`，488K tokens / step 755）在 `20:33` 遇到 TCP 断流挂起 70 分钟，按 `SUBAGENT_POLICY.md`（上下文吃紧 + 卡死）终止并交接给新的长期复用 `canvas-core-agent`。`reviewer-agent`（`5433775c`）状态健康，继续复用不轮换。
- **已完成并本地提交（当前 `HEAD = 9b35b8c`，未推送）**：
  - `#91a`（`a851935`）：锁定元素删/剪/翻/改图层 + 方向键 `keyDown`/`keyUp` + 右键菜单保护（290/290 PASS）。
  - `#91b-1`（`5a0ed08`）：样式/属性面板/`showSelectedShapeActions`/便签/双路径 EyeDropper/CommandPalette 锁定与只读态保护（335/335 PASS）。
  - `#91b-2`（`2d4adc7`）：绑定文本/`W` 包裹/编组解组/对齐分布/`Tab` 切形/`Ctrl+Arrow` 流程图/线性点复制锁定与只读态保护（465/465 PASS）。
  - `#92`（`af64021`）：`export.ts` 未裁切框内箭头与 `frames.clip: false` 包围盒 + PNG `embedScene` 墓碑过滤（105/105 PASS）。
- **未提交工作区现状（`#93` `[P1]` 进度 ~95%，5 个文件已写完，6 套定向单测过 5 套 359/365）**：
  - 修改文件：`packages/element/src/listMarker.ts`、`packages/excalidraw/components/App.tsx`、`packages/excalidraw/wysiwyg/textWysiwyg.tsx`、`packages/excalidraw/actions/actionProperties.tsx`、`packages/element/tests/binding.test.tsx`。
  - 仅剩 2 处失败待修（不要重写已完成部分）：
    1. `packages/element/src/listMarker.ts:232`：`TypeError: (0 , isNonDeletedElement) is not a function`（`@excalidraw/element` 内部循环 barrel 导入 `./index` 所致，改从 `./typeChecks` 导入或直接判 `!target.isDeleted`）。
    2. `packages/element/tests/binding.test.tsx:3075`（`actionChangeTextAlign`/`actionChangeVerticalAlign` Undo 用例）：`expect(r1Undone.height).toBe(30)` 收到 `110`——排查是测试初始化未 `CaptureUpdateAction.IMMEDIATELY` 落基线快照，还是 `applyTextAlignmentProperty` 里 `redrawTextBoundingBox` 仍有就地修改或 Undo 步数偏差，修干净并确保真测出 Undo 回退。
- **后续顺序（`DECISIONS.md` 已锁）**：`#93` 合完 → 先录基线（微基准 + `:16573` 三轮无插桩 Frame 拖拽 + V8 CPU Profile + `.excalidraw` SHA-256）→ **Perf-1（`packages/element/src/bounds.ts` 平移不变 `localBounds` 缓存）** → 同场景复测 → **Perf-2（`packages/excalidraw/snapping.ts` 1 趟稠密计数排序）** → 同场景复测。
- **核心边界铁律**：严禁 `git commit`/`git push`；禁改任何 `.snap`；禁动渲染管线；禁 `any`/`@ts-ignore`/`eslint-disable`/`.skip`；DOM API 用 `app.ownerDocument`/`app.ownerWindow`；Vitest 必带 `--minWorkers=1 --maxWorkers=1`（严禁并行重进程）；PowerShell 5.1 禁 `&&`。
- **复现命令**：
  ```powershell
  .\node_modules\.bin\vitest.cmd run --minWorkers=1 --maxWorkers=1 packages/element/tests/binding.test.tsx
  ```

---

## 会话交接（2026-12-01）

### 1. 做完了什么（当前 `HEAD = f401ae5`，工作区完全干净）
- **大画布拖拽与渲染性能（`#20`–`#38`, `#47`；`6990581`..`53f108a`）**：完成直通 Canvas 绕过 React（含 `snapLines` / `frameToHighlight` / Frame 缩放与带子元素 Frame 拖拽）、多块 z-order 精确背景板缓存、零分配逆序命中探测、隐式最大线段树 + SoA 吸附与 Float64 基数排序、增量视口可见性缓存、2-pass 批量移动/旋转/对齐/分布/微调/翻转。`:16573` 2,000 元素基准实测 `0` 掉帧、`0` LongTasks、`.excalidraw` 导出逐字节 SHA-256 锁定为 `6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc`。
- **协同、Undo/Redo 与全链路正确性（Waves 1–7 `#39`–`#87` + `#88`–`#90`）**：
  - 全量单测（`ce101ff` 后）：**`164/164` 测试文件、`3,037/3,037` 活跃用例全绿**，`0` `.snap` 改动；Waves 3–7 连续 **29/29 提交** 经只读回顾审计均 `CLEAN`（零渲染管线改动）。
  - 协同与状态机关键提交：`aaf10af`/`09fd78e`/`f6e438c`/`0a7118f`/`0c38ae0`/`6117e6e`（`reconcile.ts` 活跃手势保护、不可变确定性重排、去伪造版本回滚、零分配同步指纹）。
  - 最近一批已合提交（`#82`–`#90`）：
    - `#82`/`#82b`（`90acc0c` / `ce101ff`）：`selection.ts`/`duplicate.ts` 跳过删除墓碑、保留框内箭头标签，对齐 `zindex.test.tsx`。
    - `#83`（`54c2d00`）：`actionDeselect.ts` / `App.tsx` 手势中途 `Escape` 保护与统一退组。
    - `#84`（`8b3d360`）：`Stats/*` 2-pass `moveElementsWithBindings`、防弯头箭头崩溃、锁定元素拦截、裁剪拖拽与 `FontSize` 绑定箭头同步。
    - `#85a`/`#85b`/`#85c`（`ee8ec4d` / `5b8a40f` / `fef895c`）：修复 `actionToggleLinearEditor` `invariant` 崩溃与 `selectedLinearElement` 传递；裁剪/Frame 改名/文本锁定与只读保护（保 `contextmenu.test.tsx.snap` 0 改动）。
    - `#86`（`abea064`）：`actionUngroup` 改为纯不可变 Frame 重算，堵上锁定 Frame 包裹/解包/移除绕过。
    - `#87`（`d099735`）：`textWysiwyg.tsx`/`App.text.ts` 容器自动回缩钳位到原始高度（防 `200px->35px` 塌缩）、锁定保护、小容器扩高同步绑定箭头、绑定文本继承 `container.frameId`。
    - `#88`（`ddbdebe`）：中文/CJK IME 组字态保护（`textWysiwyg.tsx` + Frame 改名 `<input>` + 全局 `App.onKeyDown` 拦截 `Esc`/`Enter`/`Tab`/`Ctrl+S`(含 Windows `key:"Process", code:"KeyS"`)、Alt-Tab 失焦复位防锁死、延迟 `.value` 归一化与 `followsScene` 防覆写），已在 `:16573` 实机通过。
    - `#89`（`c0c783a`）：`linearElementEditor.ts` 折线拖回起点闭环改为先吸附再按 `isValidPolygon` 置 `polygon: true`，消除 3 点退化 4 点、缩放多插第 5 点、`point[0]` 锚点偏移与绑定自环箭头误吸附。
    - `#90`（`7e8caa7`）：`Hyperlink.tsx` / `ElementLinkDialog.tsx` / `actionLink.tsx` / `actionElementLink.ts` / `types.ts` 修复编辑态点垃圾桶复活链接、补全 `app.scheduleCapture()` Undo/Redo、Embeddable 视频改尺寸调 `updateBoundElements`、锁定/只读保护与 `app.ownerWindow`。

### 2. 手上没做完的 & 遗留状态
- **工作区与后台任务**：`git status` 100% 干净（0 未提交代码）；所有旧子代理均为 `idle`（0 运行中）；旧 15 分钟心跳已停，新会话如需可自建。
- **远端推送阻塞（需用户操作）**：`025ad5b` 及以前已推 `github/ai-lab/excalidraw-pro`；本地 `ef8f96d..HEAD`（约 155 个提交）因本地 GitHub CLI 凭证过期未推，等用户执行 `gh auth refresh -h github.com` 后再 `git push github ai-lab/excalidraw-pro`（绝不推 `origin`、绝不动 `master`）。
- **已剖析完成、待用户拍板二选一的下一步（尚未动代码）**：
  - **方向 1 — Frame 拖拽性能非渲染小刀**（已跑完 `HEAD` V8 CPU Profile `scratch/frame_drag_frame_drag_after_88.json`：20 子元素 Frame 无插桩已 `0` 掉帧，JS 仅 `3.6–4.4ms/步`，Chromium Skia `programMs` 占 4–5 倍；`react_ui` 已见底，拖拽中途 0 React 渲染）：
    - **小刀 A（推荐优先，1 文件）**：`packages/element/src/bounds.ts` 给 `ElementBounds.getBounds` 加平移不变 `localBounds` 缓存（FD1 第一 JS 函数，`10.7%`，大子元素 Frame 收益随子元素数线性放大）。
    - **小刀 B（1 文件）**：`packages/excalidraw/snapping.ts` 用 1 趟稠密计数排序替掉 `buildDirectSoAGapIndexForAxis` 的 8 趟基数排序（FD2 第一 JS 文件，`16.3%`，削起步尖峰）。
    - **渲染管线红线**：`staticScene.ts`（合并 Frame 子元素 `roundRect/clip`）和 `interactiveScene.ts`（每帧 2,000 次空数组分配）**必须先经用户明确同意才能改**。
  - **方向 2 — Wave 8 剩余 `[P0]`/`[P1]` 缺陷队列**（均不碰渲染管线）：
    - **`#91a` `[P0]` 锁定元素右键破坏性操作绕过**（已读完代码，未改）：`actionDeleteSelected.tsx`、`actionClipboard.tsx`（`actionCut`）、`actionFlip.ts`、`actionZindex.tsx`、`App.tsx:12806-12865`（右键选中锁定元素后仍能删/剪/翻/改图层）。**注意**：这 8 个 action 在 `contextmenu.test.tsx.snap` 里都没有 `predicate` 键，绝不能给它们加 `predicate`，要守住 `perform` 与 `getContextMenuItems`！
    - **`#91b` `[P0]` 锁定元素样式/面板绕过**：`actionStyles.ts`（`actionPasteStyles`）、`actionBoundText.tsx`、`actionProperties.tsx`、`actionGroup.tsx`、`actionAlign.tsx`、`actionDistribute.tsx`、`showSelectedShapeActions.ts`。
    - **`#92` `[P1]` 导出裁切缺陷**：`packages/excalidraw/scene/export.ts:709-711,1361`（未裁切的框内箭头/标签及 `frames.clip: false` 导出 bbox 被 `getRootElements` 截断；PNG `embedScene` 未过滤删除墓碑）。
    - **`#93` `[P1]` 绑定箭头脱节**：`packages/excalidraw/components/App.tsx:5303-5316`（粘贴/素材库）与 `packages/element/src/listMarker.ts:207-232` 调完 `redrawTextBoundingBox` 撑大容器后漏调 `updateBoundElements`。

### 3. 踩过的坑（新会话铁律）
1. **快照禁区**：`contextmenu.test.tsx.snap` 会序列化 action 对象的所有键，增删 `predicate`/`viewMode` 元数据必炸快照（参考 `#85c` `fef895c`）；严禁修改任何原生 `.snap` 文件。
2. **内存与并发红线**：同一时刻严格只跑 **1 个重进程**（`tsc` / Vitest / build / Chromium 绝不重叠）；Vitest 必带 `--minWorkers=1 --maxWorkers=1`（全量最多 `--maxWorkers=2`）；`:16573` Vite 用完必在 `finally` 里 `taskkill /PID ... /T /F` 并验 `PORT_16573_OPEN=False`。
3. **开发流程红线**：一小刀一提交（不攒大改动），严格 TDD RED → GREEN；每次提交前过 Prettier → ESLint `--max-warnings=0` → `tsc --noEmit` → 定向 Vitest → 只读红队子代理 `APPROVE`；合完立刻更新并提交 `HOURLY_BRIEF.md`；UI 按钮冻结；渲染管线改前必须先通知用户；子代理按角色长期复用（见 `AGENTS.md`）。
4. **Windows & 代码细节坑**：
   - PowerShell 5.1 禁 `&&`，串联用 `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE };`，二进制用 `.\node_modules\.bin\<tool>.cmd`。
   - 新 DOM API 必须用 `app.ownerDocument` / `app.ownerWindow`；类型覆写用 `Merge<Base, Overrides>`；禁 `any` / `@ts-ignore` / `eslint-disable` / 2 参数 `expect()` / `.skip`。
   - Windows 中文 IME 按 `Ctrl+S` 会发 `key: "Process", code: "KeyS", keyCode: 229`，快捷键拦截需同时判 `event.code === CODES.S`。
   - `isTextBindableContainer(el, false)` 本身已排除 `locked: true`；`App.tsx` 关 `viewModeEnabled` 会清选区；`API.setSelectedElements` 不维护 `selectedLinearElement`（用 `h.app.selection.select`）；`API.createElement` 不透传 `link`（用 `{ ...API.createElement(...), link }`）。
   - `:16573` Vite 必须以 `-WorkingDirectory "D:\oss-labs\excalidraw\excalidraw-app"` 启动；Playwright 必须传 `executablePath: "C:\\Users\\hezha\\AppData\\Local\\ms-playwright\\chromium-1248\\chrome-win64\\chrome.exe"`。

### 4. 怎么跑测试与 `:16573` 基准（直接复制运行）
- **静态门禁 + 定向单测**（把 `<files>` 和 `<tests>` 换成改动项）：
  ```powershell
  .\node_modules\.bin\prettier.cmd --write <files>; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\node_modules\.bin\eslint.cmd --max-warnings=0 <files>; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\node_modules\.bin\tsc.cmd --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\node_modules\.bin\vitest.cmd run --minWorkers=1 --maxWorkers=1 <tests>
  ```
- **全量单测**（单跑，不与 Chromium 并行）：
  ```powershell
  .\node_modules\.bin\vitest.cmd run --minWorkers=1 --maxWorkers=2
  ```
- **`:16573` 导出逐字节 SHA-256 + 实机点击 + Frame 拖拽 V8 CPU Profile**（脚本均在旧会话 scratch 目录 `C:\Users\hezha\.gemini\antigravity-cli\brain\9079c920-2e04-49fe-9d82-55f8f770f9cb\scratch\`）：
  ```powershell
  $scratch = "C:\Users\hezha\.gemini\antigravity-cli\brain\9079c920-2e04-49fe-9d82-55f8f770f9cb\scratch"
  $vite = Start-Process -FilePath "D:\oss-labs\excalidraw\node_modules\.bin\vite.cmd" -ArgumentList "--host","127.0.0.1","--port","16573","--strictPort" -WorkingDirectory "D:\oss-labs\excalidraw\excalidraw-app" -PassThru -WindowStyle Hidden
  try {
    for ($i = 0; $i -lt 60; $i++) { try { if ((Invoke-WebRequest "http://127.0.0.1:16573" -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200) { break } } catch {}; Start-Sleep -Milliseconds 500 }
    node (Join-Path $scratch "verify_16573_large_canvas_drag.mjs") "http://127.0.0.1:16573" $scratch "tag_name"
    node (Join-Path $scratch "profile_16573_frame_drag.mjs") "http://127.0.0.1:16573" "frame_drag_tag"
  } finally {
    if ($vite -and -not $vite.HasExited) { cmd /c "taskkill /PID $($vite.Id) /T /F" | Out-Null }
    Start-Sleep -Milliseconds 500
    Write-Host ("PORT_16573_OPEN=" + (Test-NetConnection -ComputerName 127.0.0.1 -Port 16573 -WarningAction SilentlyContinue).TcpTestSucceeded)
  }
  ```
  验收基线：`exportHash === "6c1d7f13f2e5e23bbe73ed8e0db17dca681276a261d4828921d004d9573a09dc"`、`exportedElementCount === 2000`、`0` Console/Page/HTTP 错误、`0` LongTasks、截图目视检查、`PORT_16573_OPEN=False`。

---

## 1. Historical Protocol Archive (`2026-11-29`)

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
