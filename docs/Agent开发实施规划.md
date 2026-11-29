# CompBench · Agent 开发实施规划

> 版本 v1.1 ｜ 2026-11-29 ｜ 代码基线：`main`，W0-1 / W1-1 已落地（`src/compbench.html` 6279 行）
>
> 上游依据：`docs/CompBench-架构拆解与设计方案.md`（下称**方案**，v4）、`docs/项目开发进度记录.md`（下称**进度**，v1.3）、`llm-wiki/`
> 本文只回答一件事：**接下来按什么顺序改、每张卡怎么改、改完怎么证明改对了**。设计理由不在这里重复，一律指向方案章节与 wiki 条目。

---

## 0. 怎么用这份文档

### 0.1 开工前必读（顺序固定，不要跳）

1. `README.md` → §开发约定（5 条硬规矩）
2. 本文 §1 基线、§2 约束
3. 本文 §3 波次表，选定**一张**任务卡
4. 该卡「参考」列出的方案章节 / wiki 条目
5. 用 §1.2 锚点表定位代码，**不要通读 6279 行 HTML**

### 0.2 一次只做一张卡

- 卡的边界就是提交边界。不允许"顺手"改别的卡涉及的东西。
- 波次内按卡号顺序执行；只有标注「可并行」的卡允许换序。
- 跨波次跳跃的唯一合法理由：下一张卡的前置条件由本次改动满足，且验收已通过。必须在提交信息里写明。

### 0.3 单卡执行闭环（6 步）

| 步 | 动作 | 完成标志 |
|---|---|---|
| 1 | **核对前置**：前置卡是否已完成，锚点是否还在原位 | 前置全部满足，锚点行号偏差 ≤ 30 行 |
| 2 | **定位**：用 §1.2 的函数名 grep 出真实行号，读该函数全文 | 能复述该函数当前的职责与调用方 |
| 3 | **改**：按卡内步骤逐条改，一次只改一处，改完立刻语法检查 | 语法检查 0 错误 |
| 4 | **验收**：逐条执行卡内「验收」，把命令与关键输出贴进提交 body | 全部通过 |
| 5 | **回写文档**：按 §6 模板更新进度文档 | D-xx 已追加，看板已改 |
| 6 | **提交**：按 §0.6 格式 | 一次提交，工作区干净 |

### 0.4 完成判定（Definition of Done）

同时满足才算完成，缺一即视为「进行中」：

- 卡内「验收」全部实际执行过（不是推断）
- `node` 语法检查 0 错误（命令见 §5.2）
- 浏览器实测至少覆盖该卡声明的影响面
- 进度文档已回写（D 项 + 看板 + 变更日志）
- 提交信息带卡号

### 0.5 受阻处理

验收连续失败 **2 次**，停止改代码，输出四件事：现象原文、已排除的假设、两个候选方案（含代价）、需要谁决策。**不要第 3 次盲试**。

### 0.6 提交规范

```
<type>: <卡号> <一句话>

- 改了什么（文件:函数）
- 验收：<命令> → <关键输出>
```

`type ∈ {feat, fix, refactor, docs, test, chore}`。单次提交 diff 控制在 300 行以内、文件数 ≤ 3；超了就拆卡。

### 0.7 禁止清单（违反即回滚，无需讨论）

- 不引入 Vue/React、不引入构建工具、不做 TypeScript 全量迁移（ADR-02、方案 §13.6）
- 不改 `getParam` / `setParam` / `canonicalFieldName` 的签名（方案 §11 原则 1）
- 不让 `raw_params` 做 canonical 化（ADR-05）
- 不在服务端做参数归一（方案 §11.8）
- 新增的 `catch` 不许静默：至少 `console.warn`，数据类失败走 `dataLoadHint`
- 不把 token / 密钥 / `.env` 写进仓库，不 force push
- 不删 `.codebuddy/`、`docs/`、`llm-wiki/`

### 0.8 文档回写义务

每完成一张卡，固定改三处（模板见 §6）：进度文档「四、已完成事项」加一行 D-xx、「五、待办看板」标注对应 T-xx、「九、变更日志」加一行。**结论若推翻旧判断，不删旧行**，标「已废弃」并写原因。

---

## 1. 基线（2026-11-29 实测）

### 1.1 代码与数据

| 项 | 实测值 | 复核命令 |
|---|---|---|
| 分支 / HEAD | `main`，W0-1 与 W1-1 已在本地提交 | `git log --oneline -3` |
| 应用主体 | `src/compbench.html` 6279 行 / 362 KB（W1-1 前为 9672 行 / 464 KB） | `wc -l src/compbench.html` |
| 内嵌数据 | **已移除**：`DEFAULT_TEMPLATES` / `DEFAULT_PRODUCTS` 只剩空壳常量（2391/2392） | `grep -n '^const DEFAULT_' src/compbench.html` |
| 竞品数据 | `data/products.json` 399 条，`type` 全为 `competitor` | 见 §5.3 |
| 自有产品 | `data/own_products.json` 86 条（含 1 条 demo，运行时被 `isDemoSeed` 过滤成 85） | 见 §5.3 |
| 模板 | `data/templates.js`（`window.__TEMPLATES__`，15 个），`<head>` 同步加载 | `node -e "console.log(window.__TEMPLATES__.length)"` |
| 本体 | `data/ontology.json` 80 参数 / 13 类 / 377 别名 | 见 §5.3 |
| 运行时合计 | 484 产品（399 竞品 + 85 自有），`dataLoadIssue` 为空 | 浏览器 console |
| 图片 | `data/images/` 不存在，397 条图片 404，但全部回落到占位图（无破图） | `ls data/images` |
| 自动化 | 无测试、无 lint；CI 只部署不校验 | `.github/workflows/static.yml` |

### 1.2 锚点表（按函数名定位，行号为当前值）

> 行号会漂移。永远先 `grep -n "function <名字>" src/compbench.html` 拿真实行号，再用本文的行号做**数量级校验**（偏差 > 30 行说明基线变了）。
> 本节数字为 6279 行版本（W1-1 之后）的实测值；W1-1 之前的历史行号已失效，不要参照旧文档。

| 语义 | 函数 / 常量 | 行号 | 备注 |
|---|---|---|---|
| 数据目录唯一入口 | `DATA_BASE` / `DATA_PATHS` | 2518 / 2519 | 含 `products/own/shared/ontology` 四项 |
| 数据加载失败提示 | `dataLoadHint` / `showDataBanner` | 2527 / 2537 | 失败必须可见 |
| 文件目录合并 | `mergeFileCatalog` | 2593 | 自有产品 → 竞品 → 共享库 |
| 本体加载 | `bootOntology` | 3106 | 目前 fetch `ontology.json` |
| 产品库恢复 | `bootProductsStore` | 2323 | IDB → localStorage |
| 启动收尾 | `finishBoot` | 1067 | 有 6 s 兜底 |
| 首屏初始化 | `DOMContentLoaded` | 6227 | 同步渲染 + 异步补数据 |
| 参数读写 | `getParam` / `setParam` | 1427 / 1441 | **签名不可改** |
| 字段归一 | `canonicalFieldName` | 1424 | 委托 `window.Ontology` |
| 值合法性 | `valueFitsField` | 1574 | 30 行硬编码 gates（调用点 1634） |
| 值清洗 | `sanitizeFieldValue` | 1611 | 字段特判 |
| 展示单位 | `FIELD_META` | 1409 | 2 处使用（4773/4775） |
| 归一主流程 | `normalizeProductParams` | 1832 | 81 行 / 6 种职责 |
| 长句拆叶子 | `splitSmartBlob` | 1765 | rollup 组成 |
| rollup 合成 | `composeCapabilityRollups` | 1914 | 硬编码 `from` |
| 合并（先到先得） | `mergeParamsInto` | 1954 | 只在空值写入 |
| raw 合并 | `mergeRawParams` | 1519 | |
| 入库 | `upsertProduct` | 1979 | 走 SKU 去重 |
| SKU | `skuKey` / `findProductBySku` | 1944 / 1947 | **W0-1 已加弱型号守卫** |
| 身份判定 | `hasProductIdentity` | 2194 | **W0-1 已改用 isWeakModel/isWeakBrand** |
| 弱型号 | `isWeakModel` / `isWeakBrand` | 4478 / 4474 | **W0-1 已认 unknown/n-a** |
| 解析结果应用 | `applyParsedToProduct` | 4482 | |
| Excel 通道 | `parseImportedSheet` | 4005 | 绕过统一汇聚点 |
| 文件通道 | `ingestExtractedDocument` | 3980 | |
| 上传入口 | `ingestUploadedDatasheet` | 3658 | 扩展名分派（其一） |
| 统一汇聚点 | `ingestFromParsed` | 4331 | |
| 网页解析 | `parsePageDoc` | 4153 | 截断 20/120 字符 |
| 文本解析 | `parseDatasheetText` | 4266 | |
| 附录标签 | `DATASHEET_EXTRA_LABELS` | 4235 | 应改由 schema 生成 |
| 抓取取页 | `fetchPageHtml` / `probeLocalFetch` | 1329 / 1292 | 三级降级 |
| 重跑映射 | `remapAllProducts` | 2922 | 依赖 raw_params |
| 对齐页 | `renderAlignReview` | 2993 | dropped 的落地点 |
| 导出 | `exportExcel` / `exportPPTX` | 5585 / 5645 | 必须同源取值 |
| 竞品发现 | `runDiscovery` / `bindDiscoveryUpload` | 5939 / 6021 | 上传被 `slice(0,1200)` 截断（6044） |
| 占位图 | `productPlaceholderImage` / `fixBrokenProductImg` | 3518 / 3529 | 破图已自动回落 |

### 1.3 启动与数据链路（理解 W1 的前提）

```
DOMContentLoaded (6227)
 ├─ 同步渲染：renderDashboard / renderProducts / ...   ← 此刻产品数为 0，模板已就绪（templates.js 同步加载）
 └─ 异步链：bootOntology(3106) → bootProductsStore(2323) → mergeFileCatalog(2593)
      mergeFileCatalog：own_products.json（自有，先加载） → products.json（竞品） → shared_products.json
      → remapAllProducts → （可选）syncSharedCatalog → finishBoot(1067)
 兜底：setTimeout(finishBoot, 6000)
```

**W1-1 之后的关键事实**：内嵌数据已清空，自有产品从 `data/own_products.json` 加载。首屏会有短暂空列表（<1 s），由 `mergeFileCatalog` 的 fetch 补齐后重渲染。这也是为什么 **`data/templates.js` 必须用同步 `<script>`**：模板没有异步补齐通道。

### 1.4 已完成（不要重做）

- 阶段 0（T-01~T-04）：数据路径集中、失败可见、PPTX 取值统一、`file://` 提示
- 目录重组（D-15/D-16）：代码进 `src/`、数据进 `data/`、`DATA_BASE` 单一入口、工程 README
- 远端同步：`4091b1e` 已推送到 `origin/main`
- **W0-1**：弱型号判定收口（`isWeakModel` 认 `unknown`/`n-a`，`findProductBySku` 不再让弱型号参与匹配）
- **W1-1**：数据外置（3427 行内嵌 → `data/own_products.json` 86 条 + `data/templates.js` 15 个；HTML 9672 → 6279 行）
- **W0-2 判定取消**：破图早已有兜底（`renderProductImage` 的 `onerror` → `fixBrokenProductImg` → 占位图），实测 484 张图 `naturalWidth>0` 且 `broken=0`。残留问题只是 397 条 console 404 噪音，属预期（`data/images/` 未提交），无需改代码

### 1.5 当前缺口（本规划的输入）

| # | 缺口 | 影响面 | 归属卡 |
|---|---|---|---|
| 1 | 44 条自有产品型号为 `Unknown`（每条的 `tag` 有产品线名，可作型号来源） | 导入/共享会合并成 1 条 | W1-2（**待确认**） |
| 2 | ~~399 条产品图片全 404，页面破图~~ → 已确认**不破图**，仅 404 噪音 | — | W0-2 已取消 |
| 3 | ~~数据与代码同文件（3427 行内嵌）~~ → 已外置 | — | W1-1 已完成 |
| 4 | 字段定义散在 6 处 | 加一个参数要改 5-6 处 | W2-* |
| 5 | 4 条导入入口 / 3 个汇聚点 | 同数据走不同路径结果不同 | W3-* |
| 6 | 抓取服务在仓库外 | 他人环境不可复现 | W4-1 |
| 7 | 无测试、CI 不校验 | 回归全靠手工 | W5-1 |

---

## 2. 硬约束

| 编号 | 约束 | 违反后果 |
|---|---|---|
| C-01 | 零构建：不许新增打包器、不许新增编译步骤 | 失去"双击即用"，直接违反 ADR-02 |
| C-02 | 纯静态部署：所有资源必须能由 `python3 -m http.server` 直接提供 | Pages 部署失败 |
| C-03 | 数据访问只经 `DATA_BASE` / `DATA_PATHS` | 换目录要改多处，重现 P0-1 |
| C-04 | 读参数一律 `getParam()`，写参数一律 `setParam()` | 双轨键空间（英文 86 / 中文 399）会漏值 |
| C-05 | `raw_params` 只存原始键值 | "改规则整库重跑"失效（ADR-05） |
| C-06 | 三个公共函数签名冻结：`getParam` / `setParam` / `canonicalFieldName` | 30+ 调用点全炸 |
| C-07 | 每个改动点必须可独立验收、可 `git revert` | 回滚会带走无关改动 |
| C-08 | 弱值判定只能有一个实现（`isWeakModel` / `isWeakBrand`） | 三套名单各说各话（当前就是） |
| C-09 | 新增字段先改 `data/field-schema.json`，再改代码 | 回到"改 6 处"的老路 |
| C-10 | 文档与代码同一次提交 | 行号漂移后无法复核 |

---

## 3. 波次总览

执行顺序 = 波次顺序。波内按卡号。标「并行」的可与同波其他卡同时开工。

| 波次 | 目标 | 卡 | 工期 | 风险 | 出波验收 |
|---|---|---|---|---|---|
| **W0 止血** ✅ | 数据不被污染 | W0-1 ✅、W0-2 ⛔取消 | 0.5 天 | 极低 | `findProductBySku('imou','Unknown')===null`；破图本就无 |
| **W1 数据独立** ◐ | 数据离开代码文件 | W1-1 ✅、W1-2 待确认 | 0.5-1 天 | 低 | 已完成：6279 行；484 产品不变 |
| **W2 字段契约** | 字段定义单一真源 | W2-1 → W2-2 → W2-3、W2-4（并行） | 1-2 天 | 低 | 399 条 `params` 哈希不变；本体 80 条 |
| **W3 通道归一** | 一条导入链 | W3-1 → W3-2 → W3-3 | 2-3 天 | 中 | 三通道键集合一致；dropped 可见 |
| **W4 抓取加固** | 服务入库 | W4-1a → W4-1b（可与 W2/W3 并行） | 0.5-2 天 | 低 | `/health` 可用；tapo 抓取 ≥ 22 参数 |
| **W5 工程化** | 改动可自动验证 | W5-1、W5-2 | 1 天 | 低 | CI 有校验步骤；冒烟 1 条命令跑完 |
| **W6 分层** | 单文件拆模块 | 见 §4.9 | 1-2 周 | 中 | 触发条件满足才启动 |

**暂缓**：T-12 字段级 provenance（值结构升级）。触发条件见 §4.10。

---

## 4. 任务卡

> 统一格式：目标 / 前置 / 工期 / 风险 / 锚点 / 步骤 / 验收 / 回滚 / 坑。
> 「验收」里的命令和 console 片段必须实际跑过再打勾。

### 4.1 W0-1 弱型号判定收口（T-17 + 派生）

| 项 | 内容 |
|---|---|
| 状态 | ✅ 已完成（2026-11-29） |
| 目标 | `Unknown` / `N/A` 等弱型号不再被当作合法产品身份，44 条自有产品不再共用 `imou\|\|unknown` 这个 SKU |
| 前置 | 无 |
| 工期 | 1 小时 |
| 风险 | 极低（3 处小改，全是纯函数） |
| 参考 | `llm-wiki/issues/003`、方案 §10 P2、C-08 |

**现状（三套名单，各说各话）**

```javascript
// 4478（W1-1 前的行号 7871）
function isWeakModel(m) {
  m = String(m || '').trim();
  return !m || m === '未知型号' || m === '产品' || /\.(html?|php|aspx)$/i.test(m);
}
// 2194 自带一套
const modelOk = p.model && !['未知型号', '产品', 'Product'].includes(p.model);
// 1947 完全不看弱型号
function findProductBySku(brand, model, excludeId) { ... products.find(p => skuKey(p.brand, p.model) === k) ... }
```

**步骤**

1. `isWeakModel` 改为统一判定（大小写不敏感，覆盖中英 N/A）：

```javascript
function isWeakModel(m) {
  m = String(m || '').trim();
  return !m || /^(unknown|未知型号|未知|产品|product|n\/?a|null|-+)$/i.test(m) || /\.(html?|php|aspx)$/i.test(m);
}
```

2. `hasProductIdentity`（2194）改用 `!isWeakModel(p.model)` 与 `!isWeakBrand(p.brand)`，删掉内联数组。
3. `findProductBySku`（1947）入口加守卫，弱型号不参与 SKU 匹配：

```javascript
function findProductBySku(brand, model, excludeId) {
  if (isWeakModel(model)) return null;
  const k = skuKey(brand, model);
  if (!k || k === '||') return null;
  ...
}
```

> 注意：`isWeakModel` 定义在 4478，`findProductBySku` 在 1947 —— 函数声明提升，直接调用没问题，不要为此挪代码。

**验收**

```
# 浏览器 console（先清 localStorage 再刷新，避免旧数据干扰）
isWeakModel('Unknown')            // true
isWeakModel('C216')               // false
isWeakModel('n/a')                // true
findProductBySku('imou','Unknown')// null
products.filter(p => shouldShareProduct(p)).filter(p => /^unknown$/i.test(p.model)).length  // 0
```

外加：连续导入同一个 `imou / Unknown` 产品两次，产品总数不增加（`upsertProduct` 的 id 去重分支兜底）。

**回滚**：`git revert <sha>`。

**坑**

- 只改 `isWeakModel` 不够：`findProductBySku` 不看它，SKU 照样碰撞。三处必须一起改。
- 弱型号返回 `null` 后，`upsertProduct` 会走新增分支；因为 `products.find(x => x.id === prod.id)` 有判断，不会产生重复条目，但会更新 `updatedAt`——这是预期。
- 本卡**不补数据**，44 条 `model` 仍是 `Unknown`，所以 UI 上还是同名卡片。数据补全在 W1-2。

---

### 4.2 W0-2 图片 404 不再破图 —— ⛔ 已取消（前提不成立）

| 项 | 内容 |
|---|---|
| 状态 | ⛔ 取消（2026-11-29 实测后判定无需改动） |
| 原目标 | `data/images/` 缺失时显示占位图而不是破图标 |
| 参考 | 方案 §11.3 图片段、R-03 |

**核查结论**：破图兜底早就存在，不需要新增代码。

- 全文件只有一处 `<img>`（`renderProductImage`，约 3520 行），生成时已带 `data-ph`（占位图 data URI）与 `onerror="fixBrokenProductImg(this)"`。
- `fixBrokenProductImg`（3529）逻辑：第一次失败尝试 `.png → .jpg` 换扩展名，再失败就 `img.src = data-ph` 并摘掉 `onerror`——正是本卡想加的行为。
- 浏览器实测（`127.0.0.1:8125` 冷启动，产品库页）：`img` 总数 484，`complete && naturalWidth===0` 的 **0** 张，`src` 以 `data:image/svg` 开头的 **484** 张。

**残留问题（不在本卡范围）**：397 条 `404 /data/images/*.jpg` 仍会打 console。请求已发出，前端无法回收；README 已注明属预期。真要消除只有两条路：补图（W4-1b 抓图落到 `data/images/`）或把 `products.json` 的 `image` 置空。后者会让产品彻底没有图，不建议。

**教训（写进后续卡）**：动手前先 grep 现有实现，别按"看起来该缺"推断缺失。`llm-wiki/issues/` 里没记录过破图问题，就是因为它从来没出过。

---

### 4.3 W1-1 数据外置（T-15，切口 1）

| 项 | 内容 |
|---|---|
| 状态 | ✅ 已完成（2026-11-29，含两处与计划的偏离，见卡末「实施记录」） |
| 目标 | 删除 `DEFAULT_TEMPLATES`（428 行）与 `DEFAULT_PRODUCTS`（2999 行），`compbench.html` 降到约 6250 行；数据在任何版本间可直接累积 |
| 前置 | W0-1（否则自有产品入库时 SKU 碰撞） |
| 工期 | 0.5-1 天 |
| 风险 | 低-中（唯一风险点是自有产品落盘） |
| 参考 | 方案 §13.5 切口 1、R-09 |

**必须先知道的事实**

- `data/products.json` 只有 399 条**竞品**，自有 85 条只活在内嵌的 `DEFAULT_PRODUCTS` 里。
- 因此顺序是「先导出 → 再删 → 再改加载」，不能先删。
- 模板被 `migrateLegacyTemplates`（2413）、`ensureDefaultTemplates`（2427）**同步**使用，不能改成纯异步 fetch。

**步骤**

1. 新建 `tools/export-embedded.mjs`：从 HTML 文本里截取两段字面量并落盘。

```javascript
import fs from 'node:fs';
const html = fs.readFileSync('src/compbench.html', 'utf8');
function sliceLiteral(name) {
  const start = html.indexOf(`const ${name} = [`);
  if (start < 0) throw new Error(name + ' not found');
  const end = html.indexOf('\n];', start);
  return JSON.parse(html.slice(html.indexOf('[', start), end + 2));
}
const own = sliceLiteral('DEFAULT_PRODUCTS');
const tpl = sliceLiteral('DEFAULT_TEMPLATES');
fs.writeFileSync('data/own_products.json', JSON.stringify({ products: own }, null, 2));
fs.writeFileSync('data/templates.js',
  'window.__TEMPLATES__ = ' + JSON.stringify(tpl, null, 2) + ';\n');
console.log('own:', own.length, 'templates:', tpl.length);
```

2. 跑一次，得到 `data/own_products.json`（86 条，含 demo）与 `data/templates.js`（15 个模板）。**核对条数再继续**。
3. 在 `src/compbench.html` 的 `<head>` 中、主 `<script>` **之前**插入：

```html
<script src="../data/templates.js"></script>
```

4. 删掉两段字面量，替换为：

```javascript
const DEFAULT_TEMPLATES = (typeof window !== 'undefined' && window.__TEMPLATES__) || [];
const DEFAULT_PRODUCTS = [];   // 自有产品改由 data/own_products.json 加载
```

5. `DATA_PATHS`（2519）加一项 `own: DATA_BASE + 'own_products.json'`。
6. `mergeFileCatalog`（2593）加自有产品合并。**实际实施时放在竞品库之前**（见卡末偏离说明），并保留 demo 过滤：

```javascript
// 自有产品（人工资产）：先于竞品库加载，竞品库抓取失败时也不能丢
try {
  const or = await fetch(DATA_PATHS.own, { cache: 'no-store' });
  if (or.ok) {
    const od = await or.json();
    (od.products || []).forEach(p => {
      if (!p || !p.brand || isDemoSeed(p)) return;   // demo 条不入库，保持 85 条
      const before = products.length;
      const up = upsertProduct({
        id: p.id || ('own_' + p.brand + '_' + (p.model || '')),
        brand: p.brand, model: p.model || '',
        category: p.category || '未分类',
        officialUrl: p.officialUrl || '', image: p.image || '',
        params: p.params || {}, raw_params: p.raw_params || p.params || {},
        type: 'own', tag: p.tag || 'own'
      }, { overwriteRaw: false });
      if (up && up.product && (up.merged || products.length > before)) changed++;
    });
  } else {
    console.warn('[CompBench] 自有产品未加载：' + DATA_PATHS.own + ' HTTP ' + or.status);
  }
} catch (e) { console.warn('[CompBench] 自有产品读取异常：' + (e && e.message)); }
```

7. 把 `if (!r.ok) { dataLoadHint(...); return; }` 的 `return` 去掉，改成标志位，避免竞品库 404 时整段合并提前退出：

```javascript
if (!r.ok) dataLoadHint(DATA_PATHS.products, 'HTTP ' + r.status);
const data = r.ok ? await r.json() : { products: [] };
```

8. `stripDemoSeeds`（2450）与 `DEMO_SEED_SKUS`（2395）保留——`data/own_products.json` 里的 demo 条在加载时用 `isDemoSeed` 过滤。

**验收**

```
wc -l src/compbench.html                            # 约 6200-6300（原 9672）
grep -c '^const DEFAULT_' src/compbench.html        # 4（两个常量名保留，内容已空）
grep -c '"id": "imou-10ad7ff1"' src/compbench.html  # 0（内嵌产品已移出）
node -e "const d=require('./data/own_products.json');console.log(d.products.length)"  # 86

# 浏览器（先清 localStorage + IndexedDB 再刷新，模拟新用户冷启动）
products.length                                  # 484
products.filter(p=>p.type==='competitor').length # 399
products.filter(p=>p.type==='own').length        # 85
templates.length                                 # 15
# console 无 [CompBench] 数据加载失败
# 仪表盘、产品库、模板页、对比页各看一次
```

**回滚**：`git revert`；`data/own_products.json` 与 `data/templates.js` 留着无害。

**坑**

- 老用户浏览器里已有数据，`compbench_products_rev = 1` 会让 `ensureDefaultProducts` 直接 return——所以本卡必须用「清空存储」的方式验收，否则看不出问题。
- 不要顺手把 `data/templates.js` 改成 `templates.json`：模板在首屏同步渲染时就要用，异步 fetch 会闪空模板列表。
- 不要把 `own_products.json` 并进 `products.json`：竞品库会随抓取频繁重写，自有产品是人工资产，混在一起容易被覆盖。
- `.js` 数据文件不违反 C-01（它不是构建产物，是直接可读的数据）。

**实施记录（2026-11-29）**

| 项 | 计划 | 实际 | 原因 |
|---|---|---|---|
| 加载顺序 | products.json 之后、shared 之前 | **自有产品最先加载** | 自有产品是人工资产，竞品库 404 不应连带丢失 |
| 竞品库失败 | `return` 提前退出 | 去掉 `return`，用 `r.ok` 判空数据 | 同上：一次失败不该中断整条合并链 |
| demo 过滤 | 依赖 `stripDemoSeeds` 二次清理 | 加载时直接 `isDemoSeed(p)` 跳过 | 自有产品在 `stripDemoSeeds` 之后才入数组，靠二次清理会有一次 86 条的窗口 |

实测结果（`http://127.0.0.1:8125`，新 origin = 冷启动）：
`products 484 / competitor 399 / own 85 / templates 15 / dataLoadIssue "" / unknownModels 44`，
`isWeakModel('Unknown')=true`、`isWeakModel('n/a')=true`、`findProductBySku('imou','Unknown')=null`，
产品库页 484 张图 `broken=0`，console 里 `[CompBench]` 告警 0 条。

---

### 4.4 W1-2 44 条 `Unknown` 型号补全（T-20）

| 项 | 内容 |
|---|---|
| 目标 | `data/own_products.json` 中 `model` 为 `Unknown` 的条目 = 0；补不出来的置空并标 `incomplete` |
| 前置 | W1-1 |
| 工期 | 0.5 天（**含人工确认**） |
| 风险 | 中（数据正确性，猜错比空着更糟） |
| 参考 | `llm-wiki/issues/003` |

**步骤**

1. 出清单：`data/own_products.json` 中 `model === "Unknown"` 的 44 条。
2. **实测已确认取证面（2026-11-29）**：这 44 条的 `raw_params` **全空**、`officialUrl` **全空**、`params` 里没有型号键、`id` 是随机哈希——唯一可用线索是 **`tag`**（产品线名，如 `cruiser sc` / `cell pt 2c` / `ps7f` / `titan pro`）。
3. 候选规则：`tag` 首字母大写即型号（`Cruiser SC`、`Cell PT 2C`、`PS7F`）。
4. **3 组 tag 重名**，只靠 tag 仍会撞 SKU，必须加分辨率后缀：
   - `cell 3c` → `Cell 3C 3MP` / `Cell 3C 5MP`
   - `cell 3c all in one` → `Cell 3C All in One 3MP` / `Cell 3C All in One 5MP`
   - `cell pt 2c` → `Cell PT 2C 3MP` / `Cell PT 2C 5MP`
5. **候选值必须交用户确认后才写盘**，不要自己拍板（C-07：错值改不回来）。若用户要求保守，可只把 `tag` 原样写入并保持 lowercase，但重名三组仍需处理。
6. 补不出的置 `model: ""`，并加 `needsModel: true`；`isWeakModel('')` 返回 true，产品会自动走"待补全"路径。

**验收**

```
node -e "
const d=require('./data/own_products.json');
const bad=d.products.filter(p=>/^unknown$/i.test(p.model||''));
const dup=d.products.length - new Set(d.products.map(p=>(p.brand||'').toLowerCase()+'||'+(p.model||'').toLowerCase())).size;
console.log('unknown:',bad.length,'dupSku:',dup);
"   # 期望 unknown: 0，dupSku: 0
```

**回滚**：数据文件走 git，`git revert` 即可。

**坑**：`Unknown` 全部改成空字符串会让 44 条卡片显示"未知型号"，从"看起来有型号"变成"明显缺型号"——这是**想要**的效果（R-07 的要求是可见，不是好看）。

---

### 4.5 W2 字段契约（切口 2）

三张卡强序：**W2-1 → W2-2 → W2-3**。W2-4 独立可并行。

#### W2-1 生成 `data/field-schema.json`（T-05）

| 项 | 内容 |
|---|---|
| 目标 | 把 6 处元数据合成 1 份 schema，80 条字段 | 
| 前置 | W1 |
| 工期 | 0.5-1 天 |
| 风险 | 低（只新增文件，不改逻辑） |
| 参考 | 方案 §11.1（结构、新增键语义、生成脚本） |

**6 处来源**

| 来源 | 位置 | 进 schema 的键 |
|---|---|---|
| `ontology.json` 的 `parameters` | `data/ontology.json` | `id/name/category/aliases/unit/dataType/role` |
| `FIELD_META` | 1409 | `displayUnits` |
| `valueFitsField` 的 `gates` | 1574-1609 | `gate` |
| `sanitizeFieldValue` 特判 | 1611-1636 | `values` |
| `generateAdvantageSummary` 硬编码 | 4844 | `compare` |
| `composeCapabilityRollups` 硬编码 `from` | 1914 | `from` / `expandFrom` |

**步骤**

1. 新建 `tools/legacy-gates.json`：把 1574-1636 的 gates/units/values **人工抄一次**（这是唯一一次性手工活，抄完就删掉原表）。
2. 新建 `tools/gen-field-schema.mjs`（骨架见方案 §11.1），输入 `data/ontology.json` + `tools/legacy-gates.json`，输出 `data/field-schema.json`。
3. 跑生成，人工抽查 4 条：`像素`（数值型）、`人形检测`（布尔）、`功耗`（数值反向）、`夜视`（rollup）。

**验收**

```
node -e "
const s=require('./data/field-schema.json'), o=require('./data/ontology.json');
const a=new Set(s.fields.map(f=>f.id)), b=new Set(o.parameters.map(p=>p.id));
console.log('fields:',s.fields.length,'missing:',[...b].filter(x=>!a.has(x)).length,'extra:',[...a].filter(x=>!b.has(x)).length);
console.log('withGate:',s.fields.filter(f=>f.gate).length,'rollup:',s.fields.filter(f=>f.type==='rollup').length);
"   # 期望 fields: 80, missing: 0, extra: 0
```

**坑**：`gate` 写成能匹配空串的正则（如 `.*`）等于没门禁——抽查时用 `'高清'` 当像素值，必须不通过。

#### W2-2 `ontology.js` 改 shim（T-06）

| 项 | 内容 |
|---|---|
| 目标 | `ontology.js` 从 `field-schema.json` 取数据，`window.Ontology` API 一个不少 |
| 前置 | W2-1 |
| 工期 | 0.5 天 |
| 风险 | 低（调用点零改动） |
| 参考 | 方案 §11.1「迁移技巧」 |

**步骤**

1. 在 `ontology.js` 增加 `initSchema(data)`：把 schema 的 `fields` 映射成现有 `FILE_ITEMS` 形状（`{name, aliases, category, unit, role, dataType}`），`CAT_ORDER` 取 `categoryOrder`，然后 `rebuildAliasIndex()`。保留 `applyFile` 作为兼容入口。
2. 新增三个方法：`fits(name, val)`、`clean(name, val)`、`units(name)`——内部读 schema 的 `gate/values/displayUnits`。
3. `bootOntology`（3106）的 URL 改为 `DATA_PATHS.schema`（`DATA_PATHS` 加 `schema: DATA_BASE + 'field-schema.json'`）；失败时回退读 `ontology.json` 并 `console.warn`。

**验收**

```
# 浏览器 console
Ontology.allItems().length        // 80
Ontology.canonicalFieldName('Resolution')  // '像素'
Ontology.isRollupKey('夜视')       // true
Ontology.fits('像素','2304×1296')  // true
Ontology.fits('像素','高清')       // false
# 对比表、产品库、模板页各看一次，无报错
```

**坑**：`initSchema` 必须在 `rebuildAliasIndex` 之前设置 `FILE_ITEMS`，否则别名索引为空——症状是"所有字段都归一到原名"。

#### W2-3 删除硬编码（T-07）

| 项 | 内容 |
|---|---|
| 目标 | 删掉 `FIELD_META`、`valueFitsField.gates`、`sanitizeFieldValue` 特判、`DATASHEET_EXTRA_LABELS`，全部委托 schema |
| 前置 | W2-2 |
| 工期 | 0.5 天 |
| 风险 | 中（`valueFitsField` 是导入闸门，删错会大面积丢值） |
| 参考 | 方案 §11.1「删除清单」 |

**步骤**

1. 先记录基线哈希（§5.4），**这是本卡的生死线**。
2. `FIELD_META`（1409）→ 两处调用（4773/4775）改 `Ontology.units(name)`。
3. `valueFitsField`（1574）→ 函数体改为 `return Ontology.fits(field, val)`，保留函数名（1 处调用在 1634）。
4. `sanitizeFieldValue`（1611）→ 字段特判改 `Ontology.clean`，非 schema 字段走原逻辑。
5. `DATASHEET_EXTRA_LABELS`（4235）→ `knownSpecLabels()` 改为遍历 schema 的 `aliases`。
6. 删 `tools/legacy-gates.json`（已并入 schema）。

**验收**：§5.4 哈希与基线**逐位相同**；再跑 §5.5 的 8 条手工用例。

**回滚**：`git revert`；若哈希不一致且 30 分钟内定位不到，直接 revert，不要硬顶。

**坑**：`valueFitsField` 对"空值"的行为必须保持——空串应当**通过**（空值不是脏值），只删非空判定分支。

#### W2-4 模板英文字段别名补齐（T-18）

| 项 | 内容 |
|---|---|
| 目标 | 15 个模板里的英文字段（`Night Vision` 等）在竞品上 `getParam` 均非空 |
| 前置 | W2-1 |
| 工期 | 0.5 天 |
| 风险 | 低 |
| 参考 | `llm-wiki/issues/002` 遗留段 |

**步骤**

1. 遍历 `data/templates.js` 的字段名，对 399 条竞品跑 `getParam(p, field)`，列出命中率为 0 的字段。
2. 对每个未命中的字段，在 `field-schema.json` 对应条目补 `aliases`（如 `night vision` → `夜视` 的别名集合，注意 `夜视` 是 rollup，应补到 rollup 的 `from` 上）。
3. 复查命中率；仍为 0 的，在 wiki 记一条"待补"，不要硬造别名。

**验收**

```
# 浏览器 console
(() => { const bad = []; templates.forEach(t => t.fields.forEach(f => {
  const hit = products.filter(p => getParam(p, f.name)).length;
  if (!hit) bad.push(t.name + ' / ' + f.name);
})); console.log([...new Set(bad)]); })()
# 期望：[] 或仅剩已在 wiki 标注的少数项
```

---

### 4.6 W3 通道归一（切口 3）

强序：**W3-1 → W3-2 → W3-3**。

#### W3-1 `RawDoc` + `ADAPTERS` + `parseDocument`（T-08）

| 项 | 内容 |
|---|---|
| 目标 | 六种输入统一产出 `RawDoc`，替代三套扩展名分派 |
| 前置 | W2-2（归一需要 schema） |
| 工期 | 1 天 |
| 风险 | 中 |
| 参考 | 方案 §11.2 契约与注册表、`llm-wiki/design/002` |

**契约**（照抄方案，不要自创字段）

```javascript
/** @typedef {{rawKey:string, rawValue:string, locator?:string}} RawField */
/** @typedef {{identity:{brand?:string,model?:string,category?:string,url?:string},
 *             fields:RawField[], images:string[], price?:string,
 *             meta:{format:string, file?:string, fetchedAt:string}}} RawDoc */
```

**步骤**

1. 在 M11 区开头（`ingestUploadedDatasheet` 3658 之前）加 `ADAPTERS` 与 `parseDocument(input)`，`try/catch` 返回 `{ok:false, adapter, error}`。
2. 六个适配器**先做薄封装**：`xlsx/csv` 复用现有 `parseImportedSheet` 的读表逻辑、`pdf/pptx` 复用 `extractPdfDocument`（3750）/`extractPptDocument`（3838）、`html` 复用 `parsePageDoc`（4153）、`text` 复用 `parseDatasheetText`（4266）。**本卡只统一输出形状，不改解析算法**。
3. 加 `normalize(rawDoc)`：`Ontology.resolve` → `Ontology.fits` → `Ontology.expand` → 产出 `{fields, dropped}`。其中 `resolve`（别名 → schema 条目，含模糊）与 `expand`（长句拆叶子）是 **W3 新增方法**，`ontology.js` 里目前没有，需在 W2-2 的 shim 上补两个导出。

**验收**

```
# 浏览器 console：六种输入各喂一个样本
for (const f of ['a.xlsx','a.csv','a.pdf','a.pptx','a.html','a.txt']) { /* 用现有上传控件走一遍 */ }
# 期望：parseDocument 返回 ok:true 且 doc.fields 非空；adapter 字段与扩展名一致
```

**坑**：`RawDoc.fields` **不截断**（当前 `parsePageDoc` 截 20/120 字符）。统一时先保留截断行为并标 TODO，取消截断放到 W4-1b——否则本卡会把回归面扩大到抓取链路。

#### W3-2 Excel 通道改走统一链（T-09）

| 项 | 内容 |
|---|---|
| 目标 | `parseImportedSheet`（4005）不再直接 `upsertProduct`，改产 `RawDoc` → `ingestRawDoc` |
| 前置 | W3-1 |
| 工期 | 0.5 天 |
| 风险 | 中（多行导入是主力路径） |
| 参考 | 方案 §11.2「三处具体改动」 |

**步骤**

1. 拆 `ingestFromParsed`（4331）为 `ingestRawDoc(rawDoc, opts)`；原函数保留为薄包装（表单值作为 `identity` 覆盖项）。
2. `parseImportedSheet` 每行产一个 `RawDoc`，交 `ingestRawDoc`。
3. 确认多行导入时的用户标记（`userContributed`）、共享推送（`shouldShareProduct`）、图片附件三条都不丢。

**验收**

```
# 浏览器：一份 3 行 xlsx 导入
products.length                          # 增加 3（或按 SKU 合并）
products.filter(p=>p.userContributed).length  # 与导入前对比，新增 3
# 再导入同一文件一次：产品数不变（幂等，方案 §11.6 用例 2）
```

**坑**：`ingestRawDoc` 必须**先** `normalizeProductParams` 再 `upsertProduct`，否则 SKU 匹配用的是未归一数据，合并会错配。

#### W3-3 `raw_params` 语义固定 + `dropped` 落到对齐页（T-10）

| 项 | 内容 |
|---|---|
| 目标 | 三条通道的 `raw_params` 都是"原始键 → 原始值"；被 gate 拦下的值可见 |
| 前置 | W3-2 |
| 工期 | 0.5-1 天 |
| 风险 | 中 |
| 参考 | 方案 §11.2 末段、ADR-05 |

**步骤**

1. 改 `ingestFromParsed` 里的 `Object.assign({}, params)`（4331 之后），换成 `mergeRawParams(p, rawDoc.fields)`（原始键值）。
2. 把 `normalize` 产出的 `dropped`（`reason: 'unmapped' | 'gate'`）挂到产品上（如 `p.dropped`，**不持久化到 `params`**）。
3. `renderAlignReview`（2993）增加一个分区：「已抓取但值不合法」，显示 `rawKey / rawValue / reason`，并提供"改别名后重跑"入口（复用 `remapAllProducts` 2922）。

**验收**

```
# 浏览器：给像素字段喂脏值「高清」导入
# 1) 产品 params 里没有 像素
# 2) 对齐页 gate 分区出现该项
# 3) 改 schema 里像素的别名后点「重跑映射」，raw_params 不变、params 更新
```

**回滚**：本卡改动跨三处，回滚时确认 `raw_params` 里没有混入 canonical 键（用 §5.4 哈希比对）。

---

### 4.7 W4 抓取服务入库（T-11）

拆两张，**4a 必做、4b 视需要**。可与 W2/W3 并行，不阻塞主链。

#### W4-1a 服务入库（半天）

| 项 | 内容 |
|---|---|
| 目标 | 仓库自带 `/health` + `/fetch`，他人 clone 后一条命令起服务 |
| 前置 | 无 |
| 风险 | 低 |
| 参考 | 方案 §11.3 服务骨架 |

**步骤**

1. 新增 `compbench_fetch.py`（照方案 §11.3 骨架，先只实现 `/health`、`/fetch`），新增 `requirements.txt` 记 `scrapling[fetchers]`。
2. `package.json` 的 `playwright` 依赖删除（node 侧不再需要）。
3. README「可选：本机抓取服务」改为 `pip install -r requirements.txt && scrapling install && python compbench_fetch.py`。
4. 服务只绑 `127.0.0.1:8766`，串行 + 24 h 缓存。

**验收**

```
python compbench_fetch.py &
curl -s http://127.0.0.1:8766/health    # {"ok":true,"browser":true,...}
curl -s "http://127.0.0.1:8766/fetch?url=https://www.tapo.com/en/product/smart-camera/tapo-c216/" | head -c 200
```

#### W4-1b `/extract` + 站点适配器 + 取消截断（1-2 天）

| 项 | 内容 |
|---|---|
| 目标 | 服务产出 `raw_params` 原文；`tapo C216` 参数 ≥ 22；前端零改动可接 |
| 前置 | W3-1（`RawDoc` 就位） |
| 风险 | 低-中 |
| 参考 | 方案 §11.3「/extract 返回契约」「硬约束三条」 |

**步骤**

1. 服务端加 `ADAPTERS`（先 tapo.com、dahuasecurity.com）+ `GENERIC_ADAPTER` 兜底。
2. `/extract` 返回顶层字段与现有 `parsed` 同名，多一个 `raw_params` 透传。
3. 前端 `fetchPageHtml`（1329）优先 `/extract`，404 回落 `/fetch`；`probeLocalFetch`（1292）徽标显示三档能力。
4. 删除 `parsePageDoc` 的键 20 字符 / 值 120 字符截断（4153 之后），同名键按 `locator` 分桶。
5. `bindDiscoveryUpload`（6021）的 `slice(0,1200)`（6044）一并去掉，改为直接把 `RawDoc.fields` 交给关键词提取。

**验收**：方案 §11.6 用例 3、7、8。

**坑**：服务端**不做归一**（C-05 + 方案 §11.8）。`/extract` 的 `raw_params` 必须与页面原文逐字一致，否则 schema 会出现第二真源。

---

### 4.8 W5 工程化

#### W5-1 冒烟脚本 + CI 校验（T-16a）

| 项 | 内容 |
|---|---|
| 目标 | `npm test`（或 `node tools/smoke.mjs`）一条命令跑完静态检查；CI 在部署前跑一次 |
| 前置 | W1 |
| 工期 | 0.5 天 |
| 风险 | 低 |
| 参考 | 方案 §12 阶段 6、R-05 |

**步骤**

1. 新增 `tools/smoke.mjs`：① 内联脚本语法检查（§5.2）② `data/*.json` 可解析且条数符合预期 ③ `field-schema.json` 的 id 集合 == `ontology.json`（W2 后）④ 关键常量存在（`DATA_BASE`）。
2. `package.json` 加 `"scripts": { "smoke": "node tools/smoke.mjs" }`（不新增依赖）。
3. `static.yml` 在 deploy job 前加一个 `check` job 跑 `npm run smoke`，失败则 `needs` 阻断部署。

**验收**

```
node tools/smoke.mjs        # 全绿，退出码 0
# 故意把 products.json 改成非法 JSON，应退出码 1 并指出文件
```

**坑**：CI 里没有浏览器，冒烟只做静态与数据层；渲染回归仍需 §5.5 手工清单。

#### W5-2 依赖本地化（可选）

CDN 的 4 个库（html2canvas / xlsx / jsPDF / pdf.js）下载到 `src/vendor/` 并加 `integrity`，解决内网导出全废（P2-5）。风险低但体积 +2 MB，需用户确认后再做。

### 4.9 W6 分层拆分（暂缓）

**触发条件**（满足其一才启动，否则不做）：

- `compbench.html` 再涨 2000 行以上，或单次改动需要同时动 3 个以上分段注释区域
- W2/W3 完成后再看：若契约层已稳，拆文件的收益主要是可读性，可以等

顺序照方案 §12：`core/ontology.js` → `core/store.js` → `core/parse.js` → `core/export.js` → `views/*.js` → 事件委托（206 处内联 `onclick`）。**不引框架、不引构建**。

### 4.10 T-12 provenance（暂缓）

**触发条件**：出现 ≥ 2 个"两个来源给了不同值、无法判断谁对"的真实案例。届时按方案 §11.4 走 `paramValue()` 兼容层 + `PRODUCTS_REV` 升版，**不与结构改动同批**。

---

## 5. 通用验收手册

### 5.1 启动

```bash
cd /Users/ziyi/CodeBuddy/AI-Compench-main
python3 -m http.server 8000
# 打开 http://localhost:8000/  （自动跳 src/compbench.html）
```

`file://` 下数据不加载是**预期行为**，用 HTTP 验收。IDE 内置浏览器不支持 `file:` 协议，T-04 的红条需人工双击验证。

### 5.2 静态检查（每张卡必跑）

```bash
node -e '
const fs=require("fs");
const h=fs.readFileSync("src/compbench.html","utf8");
const blocks=[...h.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]);
let bad=0;
blocks.forEach((b,i)=>{try{new Function(b)}catch(e){bad++;console.log("block",i,"->",e.message)}});
console.log("inline scripts:",blocks.length,"| syntax errors:",bad);
'
# 期望：syntax errors: 0
```

### 5.3 数据计数

```bash
node -e '
const fs=require("fs");
const d=JSON.parse(fs.readFileSync("data/products.json","utf8"));
const arr=Array.isArray(d)?d:(d.products||[]);
console.log("products:",arr.length,"| types:",JSON.stringify(arr.reduce((a,p)=>{a[p.type||"none"]=(a[p.type||"none"]||0)+1;return a},{})));
const o=JSON.parse(fs.readFileSync("data/ontology.json","utf8"));
console.log("ontology:",o.parameters.length,"params /",o.categoryOrder.length,"cats");
'
# 基线：products: 399 | {"competitor":399} ；ontology: 80 params / 13 cats
```

### 5.4 参数哈希比对（W2/W3 的生死线）

改动前后各在浏览器 console 跑一次，哈希必须逐位相同：

```javascript
(async () => {
  const s = JSON.stringify(products
    .map(p => [p.id, Object.keys(p.params || {}).sort(), Object.keys(p.params || {}).sort().map(k => p.params[k])])
    .sort());
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  console.log([...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''));
})()
```

前置：两次运行的产品集必须一致（同一份 IndexedDB / 同一浏览器配置）。

### 5.5 手工回归清单（每次发布前）

1. 冷启动：清 localStorage + IDB → 刷新 → 484 产品 / 399 竞品 / 85 自有 / 15 模板
2. 导入：xlsx 3 行 → 产品数 +3；再导一次 → 不增加
3. 对比：选 3 个产品 → 单元格可编辑 → 单位切换（像素 原文/万/MP）
4. 导出：Excel 与 PPTX 同一组产品，字段与值逐格一致
5. 沙盘：网格 / 四象限各渲染一次，无破图
6. 对齐页：脏值（像素=高清）出现在 gate 分区
7. 抓取：服务未启动时给明确提示（不是空结果）
8. console：无 `[CompBench]` 开头以外的未捕获异常

### 5.6 部署校验

```bash
# push 后 1-2 分钟
curl -sI https://ziyihan13-cyber.github.io/AI-Compench/ | head -1
```

私有仓库 + 免费计划下 Pages 会 404（README 已注明）；如果 404，先确认仓库可见性与 Pages Source 设置，再怀疑代码。

---

## 6. 回写模板

### 6.1 进度文档「四、已完成事项」追加

```
| D-17 | <卡号> <一句话> | <改了什么 + 验收命令与关键输出> | 完成 |
```

### 6.2 看板状态

把对应 `T-xx` 状态改为 ✅ / 进行中 / 受阻，并在「九、变更日志」加一行：

```
| 2026-11-29 | v1.4 | <卡号> <变更> | <验证方式与结果> |
```

### 6.3 结论冲突

若本卡结论与方案/进度不一致：不改旧行，在 `llm-wiki/issues/` 新增一条，写清"现象 → 根因 → 结论 → 与旧结论的差异"，再在进度文档引用。

---

## 7. 附录

### A. 卡号 ↔ 原任务编号

| 卡 | 原编号 | 状态 |
|---|---|---|
| W0-1 | T-17（扩展） | 未开始 |
| W0-2 | R-03 缓解 | 未开始 |
| W1-1 | T-15 | 未开始 |
| W1-2 | T-20（新） | 未开始，需人工确认 |
| W2-1 | T-05 | 未开始 |
| W2-2 | T-06 | 未开始 |
| W2-3 | T-07 | 未开始 |
| W2-4 | T-18 | 未开始 |
| W3-1 | T-08 | 未开始 |
| W3-2 | T-09 | 未开始 |
| W3-3 | T-10 | 未开始 |
| W4-1a | T-11（前半） | 未开始 |
| W4-1b | T-11（后半）+ T-19 | 未开始 |
| W5-1 | T-16（前半） | 未开始 |
| W5-2 | P2-5 | 未开始，需确认 |
| W6 | T-13 / T-14 | 暂缓 |
| — | T-12 | 暂缓 |

### B. 锚点漂移自查

```bash
# 一次性打印本文依赖的全部锚点真实行号
for f in getParam setParam canonicalFieldName valueFitsField sanitizeFieldValue \
  normalizeProductParams parseImportedSheet ingestFromParsed parsePageDoc isWeakModel \
  findProductBySku hasProductIdentity mergeFileCatalog renderAlignReview remapAllProducts; do
  grep -nE "^(async )?function $f\(" src/compbench.html | sed "s/^/$f -> /"
done
wc -l src/compbench.html
```

若与 §1.2 偏差 > 30 行，说明基线已变，先按 §6.3 记录，再执行卡。

### C. 与上游文档的关系

| 问题 | 看哪里 |
|---|---|
| 为什么这么改、不这么做 | 方案 §9 / §13、`llm-wiki/design/001-003` |
| 每个模块现在干什么 | 方案 §4 M0-M17、附录 A |
| 缺陷细节与复现 | 方案 §10、`llm-wiki/issues/001-003` |
| 改到哪一步了 | 进度文档 §二 / §五 |
| **下一张卡怎么改、怎么验** | **本文 §4 / §5** |
