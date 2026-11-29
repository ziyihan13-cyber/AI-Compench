# CompBench 架构拆解与设计方案

| 项 | 内容 |
|---|---|
| 分析对象 | `AI-Compench-main/`（`compbench.html` 为主） |
| 代码基线 | 拆解基线与全文行号取自阶段 0 改造前：9633 行 / 470,913 字节；阶段 0 后为 9667 行 / 472,855 字节（+34 行）。`ontology.js` 284 行；`products.json` 399 条 |
| 文档性质 | 只读拆解 + 改造方案；代码改动仅限阶段 0 的 4 处修复（见 §10 状态标记） |
| 版本 | v4（2026-11-28：新增 §13 基于需求的架构调整判断，§9.8 增加交叉引用）<br>v3（2026-11-28：§11.3 改为 Scrapling 抓取服务方案；同步 §2.1/§7.2/§9.6/§10/§11.5-11.8/§12/附录 A）<br>v2（新增 §9 实体契约层评估、§11 落地解决方案；§10/§12 重编号） |
| 结论口径 | 所有数字与行号均可按附录 B 的方法复核 |

## 0. 一句话概括

CompBench 是一个**单文件、零构建、本地优先**的摄像机竞品参数工具：用「本体（Ontology）+ 别名 + 人工对齐页」把各家官网千奇百怪的规格表压成同一套中文规范名，再在此基础上做横向对比、二维沙盘和 PPT/PDF/Excel 导出。

它解决的核心痛点不是"展示参数"，而是**参数对齐**——同一件事在不同厂商叫 `Resolution` / `最大分辨率` / `Max. Resolution (H×V)` / `解析度`，不先归一就没法对比。

## 1. 项目定位与关键指标

| 指标 | 数值 | 出处 |
|---|---|---|
| 交付形态 | 纯静态站点，源码即产物 | `.github/workflows/static.yml`（无 build 步骤） |
| 前端框架 | 无（原生 JS + `innerHTML` + 内联 `onclick`） | 全文件无框架痕迹 |
| 顶层函数 | 353 个，全部挂在全局作用域 | `grep -c "^function\|^async function"` |
| 内联 `onclick` | 206 处 | 事件绑定以 HTML 属性为主 |
| 页面 | 8 个视图 + 14 个弹窗 | `compbench.html:269-276`、`679-920` |
| 内置模板 | 15 个品类 | `compbench.html:2386-2812` |
| 内置自有产品 | 86 条（全部 imou，英文键） | `compbench.html:2814-5812` |
| 外部竞品库 | 399 条（全部 competitor，中文键） | `products.json` |
| 本体参数 | 13 大类 / 80 参数 / 377 别名 | `ontology.json:4-82` |
| 静态数据占比 | 内置数据 3430 行，占全文 **35.6%** | 见 §3 |

## 2. 架构总览

### 2.1 分层

```
┌─ 视图层 ────────────────────────────────────────────────┐
│ 8 个 .page 容器 + 14 个 modal，全部常驻 DOM               │
│ 渲染 = 拼字符串 → innerHTML；事件 = 内联 onclick          │
│ 伪路由 switchPage() 只切 .hidden，不改 URL（:6480）      │
└─────────────────────────────────────────────────────────┘
             ▲ 直接读全局变量，无中间层
┌─ 领域层 ────────────────────────────────────────────────┐
│ M5 本体与参数归一（ontology.js + normalizeProductParams）│
│ M4 值与单位解析（像素/价格/距离/角度）                    │
│ 导出器（Excel / PPTX / PDF / PNG）                       │
└─────────────────────────────────────────────────────────┘
             ▼
┌─ 存储层 ────────────────────────────────────────────────┐
│ IndexedDB `compbench_files` v2 → 失败降级 localStorage   │
│ 可选后端 /api（同源 8787）→ 不可达则纯本机模式            │
│ 可选本机抓取服务 127.0.0.1:8766（Scrapling）             │
└─────────────────────────────────────────────────────────┘
```

### 2.2 两种运行形态

设计上同一份代码支持两种形态，靠环境自适应（`compbench.html:931-933`）而不靠构建：

| | 本机模式 | 静态部署（GitHub Pages） |
|---|---|---|
| `API_BASE` | `http://127.0.0.1:8787` | `''`（同源） |
| 认证 | 默认免登录，本机用户即管理员（`:937`） | 同左（`/api/health` 404 → `apiOnline=false`） |
| 数据源 | IDB + 后端 + `data/*.json` | 仅 IDB |
| AI 分析 | `/api/analyze` 真调用 | 降级为本地规则摘要（`:8347`） |
| 产品库 | 400+ 条 | **空**（原因见 P0-1） |
| 官网抓取 | 本机 Scrapling 服务（静态/动态/反爬三档） | 公共 CORS 代理或粘贴入库（§11.3） |

## 3. 物理结构：9633 行是怎么切开的

### 3.1 HTML 部分

| 区间 | 行数 | 内容 |
|---|---|---|
| 1-9 | 9 | doctype / meta（含 3 条禁缓存）/ title |
| 10-255 | 246 | 全部 CSS，末尾 `:202` 起是 Dark Theme 覆盖 |
| 256-262 | 7 | 7 个依赖：html2canvas、xlsx、jsPDF、pdf.js（CDN）+ jszip、pptxgen、ontology（本地） |
| 264-675 | 412 | body 骨架：sidebar 8 个 nav + 8 个 `.page` |
| 679-920 | 242 | 14 个 `.modal-overlay` |
| 926-9631 | 8706 | 唯一的内联 `<script>` |

### 3.2 脚本部分（按源码自带分段注释）

| 起始行 | 段落 | 归属模块 |
|---|---|---|
| 927 | Backend API & Auth（阶段二） | M1 |
| 1177 | Utilities | M2 |
| 1208 | Official Site & Web Search Helpers | M3 |
| 1371 | Value extraction helpers | M4 |
| 1415 | *(无分段注释)* 参数/本体桥接 | M5 |
| 2230 | State | M6 |
| 2255 | Persistence | M6 |
| 2386 | `DEFAULT_TEMPLATES` | M7 |
| 2814 | `DEFAULT_PRODUCTS` | M7 |
| 5816 | *(无分段注释)* 迁移与共享库 | M8 |
| 6479 | Navigation | M9 |
| 6497 | Toast / 6507 Modal / 6512 Settings / 6650 Tag Input | M9 |
| 6686 | Templates | M10 |
| 6782 | Products | M11 |
| 8069 | Compare Table | M12 |
| 8242 | AI 智能分析 | M13 |
| 8594 | Sandbox | M14 |
| 8924 | Export | M15 |
| 9174 | Discovery | M16 |
| 9443 | Project / 9580 Init | M17 |

**关键事实**：`2386-5815` 这 3430 行（占全文 35.6%）是**纯静态数据**，不是逻辑。其中 `DEFAULT_TEMPLATES` 428 行、`DEFAULT_PRODUCTS` 2999 行（86 条 imou 自有产品，英文参数键）。这意味着"8700 行逻辑"这个说法要修正为"约 5200 行逻辑 + 3400 行内嵌数据"——前者仍偏大，但性质不同：数据本该外置。

## 4. 模块拆解

编号 M0-M17，按依赖方向排列。每模块给出「职责 / 入口 / 关键函数 / 对外契约 / 问题」。

### M0 启动与引导
- **职责**：编排一次完整的冷启动。
- **入口**：`DOMContentLoaded`（`:9581`）。
- **流程**：`loadSettings` → `checkBackend` → 免登录则 `startFreeMode` → 先渲染 6 个页面（空态）→ `bootProductsStore` → `bootOntology` → `mergeFileCatalog` → `remapAllProducts` → `finishBoot`。
- **设计亮点**：`finishBoot` 防重入（`:1065`）+ 6 秒兜底 `setTimeout`（`:9626`），专门防 Promise 链卡死——这类"启动竞态"在同类工具里很常见，作者显式处理了。
- **问题**：`bootProductsStore()` 被调用两次（`:9604`、`:9616`）；兜底注释写"3 秒"但代码是 6000ms（`:9622` vs `:9626`），注释与代码不一致。

### M1 后端 API 与认证
- **职责**：可选后端同步、登录注册、AI 代理。
- **入口**：`checkBackend`（`:970`）、`api()`（`:952`）。
- **契约**：`GET /api/health`、`POST /api/auth/{login,register,logout}`、`GET|PUT /api/products`、`POST /api/analyze`。
- **设计亮点**：token 只存内存（`:941`），刷新需重登；`AUTH_ENABLED` 由后端 `authEnabled` 下发（`:937`），前端零改动切换鉴权。
- **问题**：`isAdminUser()` 是纯前端判断（`:963`），仅能约束 UI，真权限必须依赖后端。

### M2 工具与转义
- **职责**：`escapeHtml`（`:1178`）、`escapeHtmlAttr`（`:1127`）、`uuid`、时间格式化。
- **现状**：`escapeHtml` 被调用 95 次，覆盖率较好。

### M3 站点抓取
- **职责**：取竞品官网 HTML，交给 M11 的解析器抽规格。
- **前端降级链**：本机服务 `127.0.0.1:8766/fetch`（`:1309`）→ 公共 CORS 代理（`:1338`）→ 直连（`:1353`）；`probeLocalFetch`（`:1290`）先探 `/health` 判断能力。
- **接口契约（前端已固化，改造时必须保持）**：`GET /health` → `{ok, browser, browserEngine}`；`GET /fetch?url=` → `{ok, html, via, error}`，前端只消费 `html`，**解析不在服务端**。
- **问题**：服务端代码不在仓库（`compbench_fetch.py` 缺失，`package.json` 只剩 playwright 依赖）；公共代理会把目标 URL 交给第三方；无超时、无重试、无失败分类。
- **改造方向**：用 Scrapling 实现该服务并纳入仓库，见 §11.3。

### M4 值与单位解析
- **职责**：把自然语言值变成可比较的数。
- **关键函数**：`parsePrice`（`:1377`，含币种识别 `detectPriceCurrency:2203`）、`parsePixel`（`:1383`，兼容 1080P/2K/MP/1920×1080）、`toMeters`（`:1640`）、`extractIlluminationDistances`（`:1646`）、`normalizePtzAngleValue`（`:1476`）。
- **局限**：仅价格与像素可用于定量比较（`generateAdvantageSummary:8198`），其余字段只能做文本 diff。

### M5 本体与参数归一 ★核心
- **职责**：把任意来源的规格表映射到统一中文规范名，并剔除噪声。
- **组成**：
  - `ontology.js`（IIFE，只暴露 `window.Ontology`）：别名索引 `rebuildAliasIndex`、规范化 `canonicalFieldName`、噪声判定 `isNoiseKey`、模糊推荐 `suggestCanon`、用户扩写 `addAlias`/`addEntry`。
  - 页面侧桥接：`canonicalFieldName`（`:1422`）、`getParam`（`:1425`）、`setParam`（`:1439`）。
  - 清洗流水线 `normalizeProductParams`（`:1830`）。
- **六步流水线**：

  | 步 | 动作 | 函数 |
  |---|---|---|
  | 1 | 键别名归一 | `canonicalFieldName:1422` |
  | 2 | 噪声剔除（导航/营销文案黑名单 100+ 条） | `STATIC_NOISE_KEYS`（`ontology.js:20`）、`isNoisePair:1838` |
  | 3 | 长句拆能力叶子（人形/宠物/哭声/遮挡…） | `splitSmartBlob:1763`、`splitNightBlob:1800`、`splitGeneralFunction:1718` |
  | 4 | 字段门禁正则（功耗须含 W、像素须含 MP/K/1920×1080） | `valueFitsField:1572`、`sanitizeFieldValue:1609` |
  | 5 | 回拼汇总项 | `composeCapabilityRollups:1912` |
  | 6 | 完整性标记（<3 项 → 待补全） | `markProductCompleteness:2198` |

- **rollup 设计**：`ontology.json` 显式标记 `role: "rollup"` 的"AI检测/夜视"，规定**只做模板汇总、不参与对齐**，能力必须拆成叶子。这是防止"一个字段包住所有能力"导致无法对比的关键约束。
- **问题**：`normalizeProductParams` 单函数 81 行，把噪声过滤、blob 拆分、门禁、PTZ 归一混在一起，无法单测（因为它同时写全局状态和 `p.params`）。

### M6 状态与持久化
- **职责**：全局状态 + 双层存储 + 配额治理。
- **全局状态**：75 个顶层 `let/const`（`:2230-2262` 起），包括 `products`、`projects`、`templates`、`compareFields`、`sandbox*`、`selected*`、`appSettings`、`authUser`。
- **IDB**：库 `compbench_files` v2（`:2006`），store `files`（图片/datasheet Blob）与 `kv`（`products`/`projects`/`ontology_extras`）。
- **降级**：IDB 打开超时 2.5s 即降级（`:2015`），KV 写失败落 `localStorage` 前缀 `compbench_idb_fallback_`。
- **配额治理**：`purgeBloatedLocalStorage`（`:2277`）白名单只保留 5 个"小键"，其余 `compbench_*` 一律清；产品软上限 1000 条（`:1993`）、图片上限 200 张（`:6905`）。
- **问题**：状态是 75 个可变全局变量，任一函数都能改，这是后续拆模块最大的阻力（见 §12 阶段 5）。

### M7 内置数据
- **内容**：15 个模板（`:2386`，字段为英文：Resolution / Lens / Field of View…）+ 86 条 imou 自有产品（`:2814`，参数键同样是英文）。
- **问题**：这是 §5.3「双轨键空间」的源头，也是文件体积的主因。

### M8 迁移与共享库
- **职责**：模板/产品结构版本迁移、同事间共享产品库。
- **关键**：`migrateLegacyTemplates`（`:5833`，`compbench_template_rev` 当前 6）、`mergeFileCatalog`（`:5976`）、`pullSharedCatalog`/`pushSharedCatalog`（`:6125`/`:6146`）、2 分钟轮询（`:9619`）。
- **设计亮点**：`overwriteRaw: !(existLocal && existLocal.userContributed)`（`:6003`）——本地人工录入的数据不被文件库覆盖，这是正确的优先级取舍。
- **问题**：`mergeFileCatalog` 里 404 直接 `return`（`:5986`），错误被静默吞掉，导致 P0-1 长期未被发现。

### M9 通用 UI
- `switchPage:6480`（伪路由）、`showToast:6499`、`showModal/hideModal:6508`、`showConfirm:6638`、`applyTheme:6633`、设置读写 `:6513`。

### M10 模板
- **职责**：15 个品类模板的增删改、批量删除、字段自定义。
- **关键**：`renderTemplateList:6766`、`saveTemplateEdit:6718`、`saveFields:6668`。
- **语义**：模板只决定「对比表看哪些字段」，不改产品数据（`applyCompareTemplate:8143`）。这个"视角与数据分离"的取舍是对的。

### M11 产品库与文档导入 ★最大模块
- **职责**：产品 CRUD、图片、六种格式的文档解析、入库去重。
- **CRUD**：`renderProducts:6840`、`addNewProduct:7931`、`saveProductEdit:7966`、`upsertProduct:1975`（按 `brand||model` 去重合并）。
- **导入分派**（`:7012`）：xlsx/xls → SheetJS；csv/txt → 纯文本；pdf → pdf.js 按坐标聚行 + 双栏拆分（`:7053-7103`）；pptx → JSZip 解 `slideN.xml` 抽 `<a:tbl>`；旧 ppt → UTF-16LE 字节扫描（`:7173`）。
- **文本解析**：`parseDatasheetText:7620`（只认本体已知标签）、`parseSpecText:7559`、`parsePageDoc:7507`（解析 table/dt/`class*=spec`/JSON-LD）。
- **问题**：三套重复入口 `ingestUploadedDatasheet:7012` / `extractDocumentFromFile:7221` / `bindDiscoveryUpload:9375`，扩展名分派逻辑复制三遍。

### M12 对比表
- **职责**：N 产品 × M 字段的对比矩阵，可编辑、可拖列、可切模板。
- **关键**：`renderCompareTable:8381`（按本类目插分组行）、`bindCompareHeaderDrag:8084`、`editCell:8431`（单元格即编辑器）、`setOwnProduct:8162`（标记"本品"列）、`setDisplayUnit:8176`（像素 原文/万/MP 换算）。
- **设计亮点**：编辑就地生效并回写产品库，避免"看一个页面、改另一个页面"的割裂。

### M13 AI 分析
- **职责**：基于当前对比表生成优劣势结论。
- **契约**：`POST /api/analyze`，body `{question, model, context}`（`:8355`）。
- **设计亮点**（三点都正确）：
  1. **前端不放 Key**，设置页明确"API Key 只存后端"（`:874`）。
  2. **context 只发当前对比表内的产品与字段**（`collectAiContext:8240`），从源头限制模型编造。
  3. **离线降级**为本地规则摘要（`buildLocalSummary:8270`），不联网也能出结论。

### M14 沙盘
- **职责**：把对比表投影成二维产品矩阵。
- **两种模式**：网格模式（卡片按 X/Y 轴分组，HTML5 drag 换位 `:8720`）与四象限模式（`renderSandboxQuadrant:8660`，中位数切分，位置映射 8%-92%，手动坐标优先）。
- **可用性守卫**：X、Y 都为数值轴且币种不混用才允许象限模式（`:8646`）——避免把"¥999 与 $99"放进同一坐标系。
- **配置持久化**：轴/象限/显示字段/手动坐标写入 `compbench_compare_state`（`:6205`）。

### M15 导出
- **职责**：Excel / PPTX / PDF / PNG 四种产物。
- **实现**：Excel 走 `getParam`（`:8941`）；PPTX 走 PptxGenJS 标题页+表格页（`:8999`）；PDF 是 html2canvas 截图塞进 jsPDF 横向 A4，超高切片（`:9049`）；PNG 截图 `scale:3`（`:8978`）。
- **问题**：
  - PPTX 直接用 `p.params[field]`（`:9023`），字段名是英文模板名，对中文键的竞品产品会取空（见 P1-1）。
  - PDF 无文字层，导出件不可检索、不可复制。
  - 导出历史的文件大小是硬编码字符串（`:8953`/`:8994`/`:9107`），"下载"按钮只弹 toast（`:9151`），属占位实现。

### M16 竞品发现
- **职责**：从 datasheet 或一句话描述出发，找到竞品候选。
- **链路**：`parseDiscoveryInput:9226` → `extractKeywords:9197` → `scrapeOfficialCompetitors:9253` → `scoreMatch:9235`。
- **打分规则**：每命中关键词 +15、同品类 +25、竞品类型 +5，上限 100；`>=30` 自动勾选，按分取前 12（`:9288`）。
- **性质**：这是全项目唯一的"推荐算法"，且只是启发式规则，不是评分模型。

### M17 项目与仪表盘
- **职责**：把"一组产品 + 一个模板 + 一套对比状态"存成项目快照（`saveCurrentAsProject:9516`、`loadProject:9531`），仪表盘聚合统计（`renderDashboard:9455`）。
- **设计取舍**：项目存的是 `slimProjectProduct`（`:6194`）精简副本而非引用，好处是快照稳定、坏处是产品改了项目不跟着变。

## 5. 数据模型

### 5.1 实体

| 实体 | 存储位置 | 主键 | 关键字段 |
|---|---|---|---|
| Product | `products.json` / IDB `products` / localStorage 兜底 | `id`（语义键 `brand\|\|model` 小写去空格） | brand, model, category, type(own/competitor), `params`, `raw_params`, image, officialUrl, flags |
| Template | `compbench_templates` | `id`（`tpl-*`） | name, category, fields[] |
| Project | IDB `projects` | `id` | name, templateId, 产品快照[], 对比状态 |
| OntologyParam | `ontology.json` + `ontology_extras` | `id` | name, aliases[], unit, dataType(text/flag), category, role(rollup) |
| Settings | `compbench_settings` | 单例 | userName/dept/logoUrl, theme, defaultTemplate, aiEndpoint, aiModel, enableSharedCatalog |
| ExportHistory | `compbench_exportHistory` | `id` | name, format, project, size(硬编码), time |
| CompareState | `compbench_compare_state` | 单例 | fields[], productIds[], ownId, unit, 沙盘轴/象限/坐标 |

### 5.2 产品对象实际结构

```json
{
  "id": "tapo-c216",
  "brand": "Tapo", "model": "C216",
  "category": "室内外云台",          // 自由文本，products.json 里有 41 种写法，无稳定枚举
  "type": "competitor",              // own | competitor
  "officialUrl": "...", "source": "tapo.com Specifications",
  "image": "data/images/tapo-c216.jpg",
  "params":     { "像素": "2304 × 1296 px", "AI检测": "人形 / 哭声 / 移动 / 遮挡" },
  "raw_params": { "夜视": "850 nm IR 12 m，彩色夜视", "编码": "H.264" }
}
```

`params` 是已对齐结果，`raw_params` 是官网原文。**原文永不丢**是这个设计最重要的可维护性决策：对齐规则改了可以整库重跑（`remapAllProducts:6277`），而不会造成信息损失。

### 5.3 双轨键空间 ⚠

项目里同时存在两套参数键：

| 轨道 | 数据来源 | 键语言 | 条数 |
|---|---|---|---|
| A 模板轨 | `DEFAULT_TEMPLATES` + `DEFAULT_PRODUCTS` | 英文（`Resolution`/`Lens`/`Night Vision`） | 86 条自有产品 |
| B 本体轨 | `products.json` + 导入的竞品 | 中文（`像素`/`光圈/焦距`/`夜视类型`） | 399 条竞品 |

两者靠 `canonicalFieldName` 的别名表在**读取时**桥接（`getParam:1425` 三级回退：规范名直取 → 原键直取 → 遍历别名比对）。桥接能跑通，但代价是：

- 任何"直接取 `p.params[field]`"的代码只对 A 轨有效——这就是 PPTX 导出的空值 bug（P1-1）。
- 同一字段在两轨里值格式不同（A 轨 `"1080P"`、B 轨 `"2304 × 1296 px"`），比较逻辑必须同时兼容。

## 6. 数据流

### 6.1 冷启动

```
DOMContentLoaded
  → loadSettings / checkBackend
  → 免登录？startFreeMode : showLoginOverlay
  → 空态渲染 6 个页面
  → bootProductsStore(读 IDB → normalize → markCompleteness)
  → bootOntology(fetch data/ontology.json → 失败用 FALLBACK 15 条)
  → mergeFileCatalog(fetch data/products.json → upsert 不覆盖人工数据)
  → remapAllProducts(按最新对齐规则整库重跑)
  → finishBoot(后端在线则以后端为准 / 否则把本地推上去)
  ↳ 6s 兜底强制 finishBoot
```

### 6.2 导入入库

```
文件 → 按扩展名分派(xlsx/csv/pdf/pptx/pptx-legacy)
     → 抽取为「键值对集合」或「二维表」
     → 是产品表？逐行导入 : 整篇文本按本体标签解析
     → normalizeProductParams(六步清洗)
     → upsertProduct(按 brand||model 去重合并，保留已有值)
     → persistProducts → scheduleApiSync
```

### 6.3 对比 → 沙盘 → 导出

```
选模板(决定字段视角) + 选产品(+本品)
  → renderCompareTable(分组行 + 可编辑单元格 + 可拖列)
  → generateAdvantageSummary(仅价格/像素可比)
  → generateSandbox → 网格或四象限(中位数切分)
  → export{Excel|PPTX|PDF|PNG}
```

## 7. 外部契约

### 7.1 存储键清单

| 存储 | 键 | 用途 |
|---|---|---|
| IDB kv | `products` / `projects` / `ontology_extras` | 主数据 |
| IDB files | `{productId}:{kind}` | 图片 / datasheet Blob |
| localStorage | `compbench_settings` | 设置 |
| localStorage | `compbench_templates` | 模板 |
| localStorage | `compbench_template_rev` | 模板迁移版本（当前 6） |
| localStorage | `compbench_products_rev` | 产品迁移版本（当前 1） |
| localStorage | `compbench_compare_state` | 对比 + 沙盘状态 |
| localStorage | `compbench_exportHistory` | 导出历史（元数据） |
| localStorage | `compbench_last_email` | 登录邮箱回填（不存 token） |
| localStorage | `compbench_ontology_extras` | 本体扩展（旧位置） |
| localStorage | `compbench_idb_fallback_*` | IDB 不可用时的降级副本 |

### 7.2 网络端点

| 目标 | 端点 | 用途 |
|---|---|---|
| 后端 | `GET /api/health` | 探活 + `authEnabled` |
| 后端 | `POST /api/auth/{login,register,logout}` | 认证 |
| 后端 | `GET/PUT /api/products` | 全量同步 |
| 后端 | `POST /api/analyze` | AI 分析代理（Key 只在后端） |
| 抓取 | `127.0.0.1:8766/health` | 探活 + 浏览器能力：`{ok, browser, browserEngine}` |
| 抓取 | `127.0.0.1:8766/fetch?url=` | 取 HTML：`{ok, html, via, error}`，`via ∈ {static,dynamic,stealthy}` |
| 抓取 | `127.0.0.1:8766/extract?url=`（可选，§11.3） | 直接出 `parsed`：`{ok, brand, model, title, url, raw_params, images, via, warnings}` |
| 共享库 | `settings.sharedCatalogUrl` | 同事共享产品库 |
| CDN | html2canvas / xlsx / jsPDF / pdf.js | 导出与解析 |
| 静态 | `data/products.json`、`data/shared_products.json`、`data/ontology.json` | 内置数据 ⚠ 见 P0-1 |

## 8. 设计决策评价

做对了的五件事（这些是项目的真正价值，重构时应保留）：

1. **`raw_params` 与 `params` 双存**。原文不可变、对齐结果可重算，让"对齐规则迭代"成为可能，而不是一次性清洗。
2. **本体 + 别名 + 人工对齐页三位一体**。自动归一必然有长尾，`renderAlignReview`（`:6348`）把长尾显式暴露给用户处理，而不是静默丢失。这是同类工具最缺的一环。
3. **rollup 显式排除对齐**（`ontology.json:3`）。规定"AI检测/夜视只做汇总"，逼着把能力拆成可比较的叶子，避免了粒度混乱。
4. **三层降级且每层都有兜底超时**：IDB 2.5s、AI 离线回退、启动 6s 兜底。说明作者真实遇到过卡死，不是纸面设计。
5. **AI 的边界控制**：Key 在后端、上下文只取当前对比表、离线可降级。这是"AI 作为辅助而非依赖"的正确姿态。

## 9. 实体契约层评估（双通道导入）

### 9.1 评估命题

产品库的核心是「由一组关键特征参数描述的产品实体」；数据入口有两条：① 外部文件导入（Excel/CSV/PDF/PPT），② 网页数据抓取。问题：当前架构是否支撑这个定位。

### 9.2 结论

**方向对，工艺不足。** 写入口选对了（`upsertProduct` 是单一汇聚点），但**实体契约层是缺失的**：一个产品"应该有哪些参数、每个参数长什么样"没有单一真源，而是散落在 6 处；两条导入通道也只是在末端碰头，中间产物没有统一契约。

| 层 | 评分 | 依据 |
|---|---|---|
| 存储层 | 8/10 | IDB + 降级 + 配额治理 + 单一写入口 |
| 视图层 | 7/10 | 编辑就地生效、模板与数据视角分离 |
| 导入层 | 4/10 | 四条入口、三套分派、`raw_params` 三语义 |
| 实体契约层 | 3/10 | schema 六处分散；无字段级 provenance |

### 9.3 对导入通道有直接影响、必须保留的三点

1. **单一写入口** `upsertProduct`（`:1975`），配 `skuKey = brand||model` 去重（`:1942`），并区分"本地人工录入不被文件库覆盖"的优先级（`:6003`）。改造时所有通道都应继续汇到这一个函数。
2. **中间产物的概念已经存在**：`parsed = {brand, model, title, params, images, url}`，`ingestFromParsed`（`:7685`）就是汇聚点 —— 说明作者本来就想要"统一中间层"，只是没做彻底（§9.5）。
3. **抓取三级降级**：本机 Playwright 服务 → CORS 代理 → 直连（`:1309`/`:1353`），并探测浏览器引擎能力（`:1290`）。适配器化只需替换"取到 HTML 之后"的解析段；本项目选择把它放服务端（§11.3），前端仍只认 `parsed` 契约。

其余设计优点见 §8。

### 9.4 问题 A：产品实体的 schema 没有单一真源（最严重）

"关键特征参数"的元数据分散在 6 处，彼此独立、互不知道对方存在：

| # | 位置 | 内容 | 缺口 |
|---|---|---|---|
| 1 | `ontology.json`（80 条） | name / aliases / unit / dataType / category | 无枚举值、无范围、无必填、无比较语义 |
| 2 | `FIELD_META`（`:1407`） | 仅 **6 个**字段的 type + units | 其余 74 个字段无类型 |
| 3 | `valueFitsField`（`:1572`） | **30+ 个**字段硬编码正则门禁 | 与 ① 的中文名硬绑，改名必须同步改代码 |
| 4 | `sanitizeFieldValue`（`:1609`） | 个别字段特判（如"彩色夜视"） | 与 ③ 职责重叠 |
| 5 | `splitSmartBlob` / `splitNightBlob`（`:1763`/`:1800`） | 能力词表（人形/宠物/哭声…） | 新增能力词要改这里 |
| 6 | `DATASHEET_EXTRA_LABELS`（`:7584`） | 49 个额外标签白名单 | 只影响 PDF/PPT 文本解析，与 ① 的别名表并行 |

后果不是"难看"，而是**故障模式静默**：

- 本体里加参数但忘配 gate → `valueFitsField` 走 `if (!re) return true` 直接放行，脏值入库；
- 加了参数但忘配 alias → 值只能停在 `raw_params`，永远进不了 `params`，对比表显示空白，无任何报错；
- 无法回答"这个品类应该有哪些必填参数"，"待补全"只能靠 `meaningfulParamCount < 3` 这个粗糙阈值（`:2195`）。

对一个价值全部落在"参数准不准"的工具，**schema 分散在六处等于没有契约**。

### 9.5 问题 B：两条导入通道没有真正归一

描述中是两条通道，代码里实际是**四条**，且汇合点不一致：

| 入口 | 行号 | 是否走 `ingestFromParsed` | 后果 |
|---|---|---|---|
| Excel/CSV **表格** | `parseImportedSheet:7359` | ❌ 直接 `upsertProduct` | 缺 `hasProductIdentity` 校验、`markUserContributed`、`queueSharedPush`、图片附件逻辑 |
| PDF/PPT/纯文本 | `ingestExtractedDocument:7334` | ✅ | — |
| 网页抓取 | `parsePageDoc:7507` → `parsedFromHtml:7723` | ✅ | — |
| 竞品发现上传 | `bindDiscoveryUpload:9375` | 又一套扩展名分派 | 与 `:7012`、`:7221` 重复三遍 |

竞品发现这条路更极端：解析出的全文被 `String(text).slice(0, 1200)` 截断后塞进文本框（`:9397`），表格结构和大半内容直接丢弃，只为了"提关键词"这个目的。

更值得警惕的是 **`raw_params` 有三种互不兼容的语义**：

| 来源 | `raw_params` 实际内容 | 证据 |
|---|---|---|
| 精选目录 `products.json` | 官网**原始键**（`"云台"`、`"编码"`、`"对讲"`） | `products.json` 首条 |
| 文件/抓取入库 | `Object.assign({}, params)` —— **已归一的中文键**副本 | `:7702` |
| Excel 表格导入 | **Excel 表头原文** | `:7392` |

所以设计承诺的"原文永不丢，规则改了可整库重跑"，**只在第一条通道成立**。抓取进来的产品，原文键在 `parseSpecText`（`:7559`）阶段就已丢弃，且没有保留任何 locator（来源位置）。

### 9.6 问题 C：抓取层没有适配器抽象，只有通用启发式

按品牌名搜索全文件，**没有任何站点特化代码**。`parsePageDoc`（`:7507`）只认四种模式：`tr` 两列表格、`dt/dd`、`[class*=spec]` 内含冒号的文本、JSON-LD 的 price。

具体限制：

- 键截断 20 字符（`:7527` `.slice(0, 20)`）、值截断 120 字符（`:7528`）—— 长规格整段被切掉；
- 同名键只保留第一个（`:7529` `if (!specs[key])`）—— 分栏规格表（"视频/音频"各有"压缩"）会丢值；
- 无分页、无变体 SKU、无重试、无限速、无 robots 处理；
- JS 渲染站完全依赖本机 8766 服务，而它是**仓库外的独立服务**（`package.json` 只有 playwright 依赖，无服务端代码），抓取能力不可随项目分发 —— 解法见 §11.3。

结论：对结构化良好的官网（tapo.com、dahua 的 spec 表）能跑通；长尾站点成功率低，且失败原因不作区分、不告知用户。

### 9.7 问题 D：合并策略"先到先得"，无字段级可信度

```javascript
// compbench.html:1950  mergeParamsInto
const cur = getParam(target, canon);
if (!cur) setParam(target, canon, val);   // 已有值就永不覆盖
```

配合 `stampProduct`（`:1961`）只记**产品级** `sourceLabel`，后果：

- 先写入的错值永远改不掉（除手工编辑）；
- 无法判断某参数来自 Excel 还是官网；
- 无法表达"两源冲突，官网更可信"。

在一个所有价值都在"参数对不对"的工具里，**没有字段级 provenance，数据可信度不可治理**。这比单文件 8700 行更影响长期可用性。

### 9.8 判定

| 定位 | 是否合适 | 说明 |
|---|---|---|
| 内部小工具 | 合适 | 单入口 + 本体 + 人工对齐页已覆盖"塞进库再对比"的主流程 |
| 以产品实体为核心的产品 | 不合适 | 短板不在 UI/存储，而在**实体契约层缺失**：schema 无单一真源、导入无统一中间契约、字段无可信度 |

产品库越大，"参数到底准不准"越无法回答——而这个问题正是这类工具存在的理由。

> 另见 §13：从**需求演进**（R1-R4、仓库演进史）角度重做了一次裁决，结论一致，并补充了"数据独立"这一条结构性调整与"流程项"（版本管理/可验证）。

## 10. 问题清单

### P0（阻断核心价值）

**P0-1：静态部署下产品库为空。** ✅ 已修复（2026-11-28）
> 修法：新增 `DATA_PATHS`（`compbench.html:5938`）集中定义三个数据文件路径，`fetch` 改用根目录；失败走 `dataLoadHint`（`:5945`）打 warn。实测 399 竞品正常加载。详见 `../llm-wiki/issues/001-静态部署产品库为空.md`。

代码请求 `data/products.json`（`:5985`）、`data/shared_products.json`（`:6012`）、`data/ontology.json`（`:6463`），但三个 JSON 都在仓库**根目录**，仓库里**没有 `data/` 目录**；产品图片路径 `data/images/...` 同样不存在。404 被 `catch` 静默吞掉（`:5986`、`:6475`），表现为"打开是空的，也不报错"。
修法（三选一，改路径最省事）：把 `fetch('data/x.json')` 改成 `fetch('x.json')`；或建 `data/` 目录并移入数据；或改 workflow 在部署时拷贝。

**P0-2：`file://` 直开时 399 条竞品全部不可用，与宣传文案矛盾。** ⚠️ 已缓解（2026-11-28）
> 现状：不再静默空白，`location.protocol==='file:'` 时页面底部常驻红色说明（`showDataBanner`，`compbench.html:5955`）引导用户改用本地 HTTP 服务；数据本身仍未在 `file://` 下加载。彻底解决需把数据落成 `products-data.js`。
`index.html:6` 的 meta description 写"打开即可使用…产品库已预装"，但浏览器在 `file://` 下禁止 `fetch`，而产品数据只能通过 `fetch('data/products.json')` 获取 ⇒ 双击打开后产品库为空，"已预装"是假的。修法：把数据落成 `products-data.js` 挂 `window.__PRODUCTS__`（script 标签不受 file:// 限制），或明确要求用本地静态服务器打开。

### P1（功能性缺陷）

**P1-1：PPTX 导出对竞品产品为空。** ✅ 已修复（2026-11-28）
> 修法：`:9057` 改为 `getParam(p, field)`，与 Excel 同源。实测 `Resolution` 由空变为 `2304 × 1296 px`；`Night Vision` 仍为空，属别名覆盖问题（阶段 1），详见 `../llm-wiki/issues/002-PPTX导出对竞品产品为空.md`。
Excel 用 `getParam(p, field)`（`:8941`）能命中中文别名，PPTX 用 `p.params[field]`（`:9023`）只对英文键有效。竞品 399 条是中文键 ⇒ PPTX 表格大面积空白。修法：统一改 `getParam`。

**P1-2：三套重复的文档解析入口。**
`ingestUploadedDatasheet:7012`、`extractDocumentFromFile:7221`、`bindDiscoveryUpload:9375` 各自复制了扩展名分派与解析调用。任一处加格式支持要改三遍。

**P1-3：导出历史是假数据。**
文件大小硬编码（`:8953`/`:8994`/`:9107`），"下载"只弹 toast 不重出文件（`:9151`）。

**P1-4：PDF 导出无文字层。**
截图 → jsPDF，导出件不可搜索、不可复制、体积大。若需正式交付，应改为 jsPDF 文本绘制或服务端渲染。

**P1-5：导入通道未归一，`raw_params` 有三种语义。**（详见 §9.5）
Excel 表格路径 `parseImportedSheet:7359` 绕过 `ingestFromParsed`，丢失身份校验、用户录入标记、共享库推送；`raw_params` 在"精选目录/文件抓取/Excel 导入"三种入口含义不同，导致"原文可重算"只在一条通道成立。

**P1-6：抓取无站点适配器，且解析期截断。**（详见 §9.6；解法见 §11.3）
键截断 20 字符、值截断 120 字符、同名键只留第一个（`:7527-7529`）；无重试与失败分类；JS 渲染依赖仓库外的 8766 服务。

**P1-7：合并"先到先得"，无字段级 provenance。**（详见 §9.7）
`mergeParamsInto:1950` 只在空值时写入，错值无法被更权威来源纠正；`stampProduct:1961` 仅产品级来源，无法做冲突决策。

### P2（可维护性）

| 编号 | 问题 | 证据 |
|---|---|---|
| P2-1 | 3430 行内嵌静态数据混在逻辑文件里 | `:2386-5815`（35.6%） |
| P2-2 | 75 个可变全局变量，任一函数可改 | `:2230-2262` |
| P2-3 | 206 处内联 `onclick`，无法用事件委托统一治理 | 全文 |
| P2-4 | `normalizeProductParams` 81 行承担 6 种职责，不可单测 | `:1830` |
| P2-5 | 依赖全走 CDN，无 SRI、无本地兜底，内网环境导出全废 | `:256-262` |
| P2-6 | 文案与能力不符：3 处页面提示称"产品库已集中存放在后端数据库"，静态部署无后端 | `:300`、`:880`、`:896` |
| P2-7 | 注释与代码不一致（"3 秒"vs 6000ms） | `:9622` vs `:9626` |
| P2-8 | 无 TS / lint / 测试 / CI 校验 | 仓库无相关配置 |
| P2-9 | 字段 schema 分散 6 处，加一个参数要改 5-6 个文件位置 | 详见 §9.4 |

## 11. 落地解决方案

针对 §9 的四个问题给出可执行方案。总体原则三条：

1. **不改调用签名**。`getParam`/`canonicalFieldName`/`setParam` 是 11+19+4 处调用点的公共接口，保持签名，只换内部实现。
2. **先迁数据、再改逻辑**。先让 `field-schema.json` 成为真源并跑通等价性验证，再删硬编码。
3. **每步可独立验收**。四步之间不留"半成品状态"，任一步停下来系统都是可用的。

### 11.1 第一步：字段契约单一真源（1-2 天）

**目标**：把 §9.4 的 6 处元数据合并成 1 份 `data/field-schema.json`。

**结构**（节选真实字段，覆盖四种类型）：

```json
{
  "version": 2,
  "categoryOrder": ["成像", "镜头", "云台", "夜视能力", "智能能力", "音频", "网络", "存储", "电源", "结构", "环境", "认证", "商务"],
  "fields": [
    {
      "id": "pixels", "name": "像素", "category": "成像",
      "aliases": ["分辨率", "解析度", "resolution", "max. resolution (h × v)"],
      "unit": "", "type": "text", "required": true,
      "gate": "\\d{3,}\\s*[x×]\\s*\\d{3,}|\\d+(\\.\\d+)?\\s*mp|\\d+\\s*k\\b",
      "displayUnits": ["原文", "万", "MP"],
      "compare": { "kind": "numeric", "parser": "pixel", "better": "higher" }
    },
    {
      "id": "human_det", "name": "人形检测", "category": "智能能力",
      "aliases": ["human detection", "person detection", "人形"],
      "type": "flag", "values": ["支持", "不支持"],
      "gate": "支持|不支持|yes|no|true|false|supported|on|off",
      "compare": { "kind": "boolean", "trueValue": "支持" },
      "expandFrom": ["AI检测", "智能检测", "智能分析"]
    },
    {
      "id": "power_consumption", "name": "功耗", "category": "电源",
      "aliases": ["power consumption", "最大功耗"],
      "type": "text",
      "gate": "\\d+(\\.\\d+)?\\s*w\\b|瓦",
      "compare": { "kind": "numeric", "parser": "watt", "better": "lower" }
    },
    {
      "id": "night_rollup", "name": "夜视", "category": "夜视能力",
      "type": "rollup",
      "from": ["夜视类型", "红外距离", "白光距离", "彩色夜视", "红外夜视"],
      "compare": { "kind": "none" }
    },
    {
      "id": "price", "name": "价格", "category": "商务",
      "aliases": ["price", "售价"], "type": "text",
      "gate": "[\\$¥￥€£]\\s*\\d+|\\d+(\\.\\d+)?\\s*(usd|eur|cny|元)",
      "compare": { "kind": "numeric", "parser": "price", "better": "lower" }
    }
  ]
}
```

新增字段的语义（都是当前缺失的）：

| 键 | 作用 | 替代了原来的什么 |
|---|---|---|
| `gate` | 该字段的合法值正则 | `valueFitsField` 的 30 行硬编码表（`:1572`） |
| `values` | 枚举取值 | 散落在 `sanitizeFieldValue` 特判（`:1609`） |
| `displayUnits` | 展示单位与换算 | `FIELD_META`（`:1407`） |
| `compare` | 比较语义（数值/布尔/无，better 方向，解析器名） | 目前只有 `generateAdvantageSummary:8198` 里硬编码"价格+像素"两种 |
| `required` | 品类必填 | 现在只有 `meaningfulParamCount < 3` |
| `expandFrom` | 长句 blob 拆成叶子的来源字段 | `splitSmartBlob`/`splitNightBlob` 的隐式约定 |
| `from` | rollup 的组成字段 | `composeCapabilityRollups:1912` 里硬编码 |
| `templateGroups`（可选） | 该字段属于哪些品类模板 | 模板里重复的英文字段表（`:2386`） |

**迁移技巧（关键，决定风险高低）**：不要改调用点，把 `ontology.js` 改成读 `field-schema.json` 的 shim，保持 `window.Ontology` 的 API 完全不变：

```javascript
// ontology.js 尾部（替换原 applyFile 的数据源）
async function initSchema(url) {
  const s = await (await fetch(url, { cache: 'no-store' })).json();
  FILE_ITEMS = s.fields;
  CAT_ORDER = s.categoryOrder;
  rebuildAliasIndex();
  return s;
}
// 保持不变：canonicalFieldName / isNoiseKey / suggestCanon / addAlias
// 新增：fits(name,val) / clean(name,val) / compareMeta(name)
```

这样 11 处 `canonicalFieldName` 调用、19 处 `getParam`、4 处 `setParam` 全部零改动；只有 `valueFitsField`（1 处调用，`:1632`）、`sanitizeFieldValue`（2 处调用，`:1894`/`:1900`）、`FIELD_META`（2 处使用，`:8127`/`:8129`）改为委托 `Ontology.fits/clean/units`。

**删除清单**：

| 删除项 | 行号 | 替代 |
|---|---|---|
| `FIELD_META` | `:1407` | `Schema.units(name)` |
| `valueFitsField` 的 `gates` 对象 | `:1572-1607` | `Ontology.fits` |
| `sanitizeFieldValue` 的字段特判 | `:1609-1634` | `Ontology.clean` |
| `DATASHEET_EXTRA_LABELS` | `:7584` | 由 schema 的 `aliases` 生成（`knownSpecLabels` 改为遍历 schema） |

**生成脚本**（一次性，把现有 6 处合成新文件，避免手抄 80 条）：

```javascript
// tools/gen-field-schema.mjs
import fs from 'node:fs';
const onto = JSON.parse(fs.readFileSync('ontology.json', 'utf8'));
const legacy = JSON.parse(fs.readFileSync('tools/legacy-gates.json', 'utf8')); // 从 :1572 的 gates 对象手工抄一次
const fields = onto.parameters.map(p => {
  const g = legacy[p.name] || {};
  return {
    id: p.id, name: p.name, category: p.category,
    aliases: p.aliases || [], unit: p.unit || '',
    type: p.role === 'rollup' ? 'rollup' : (p.dataType === 'flag' ? 'flag' : (g.type || 'text')),
    values: p.dataType === 'flag' ? ['支持', '不支持'] : (g.values || null),
    gate: g.gate || null,
    displayUnits: g.units || ['原文'],
    compare: g.compare || { kind: 'none' },
    required: !!g.required
  };
});
fs.writeFileSync('data/field-schema.json', JSON.stringify(
  { version: 2, updatedAt: new Date().toISOString().slice(0, 10), categoryOrder: onto.categoryOrder, fields }, null, 2));
```

**验收**：迁移前后各跑一次 `products.json` 全量导入，`params` 的键值集合必须 **100% 相同**（写 20 行 diff 脚本即可）。不同就是漏了 gate 或 alias。

### 11.2 第二步：导入通道统一（2-3 天）

**目标**：四条入口 → 一个入口；`raw_params` 语义固定为"原始键 → 原始值"。

**契约：RawDoc**（所有适配器的唯一输出，也是 Normalizer 的唯一输入）

```javascript
/**
 * @typedef {Object} RawField
 * @property {string} rawKey    原始键，原样保留，不截断
 * @property {string} rawValue  原始值，原样保留，不截断
 * @property {string} [locator] 来源位置（pdf 第 3 页 / xlsx Sheet1!B12 / html 选择器）
 *
 * @typedef {Object} RawDoc
 * @property {{brand?:string, model?:string, category?:string, url?:string}} identity
 * @property {RawField[]} fields
 * @property {string[]} images
 * @property {string} [price]
 * @property {{format:string, file?:string, fetchedAt:string}} meta
 */
```

**适配器注册表**（替代 `:7012`、`:7221`、`:9375` 三套分派）

```javascript
const ADAPTERS = [
  { id: 'xlsx', match: i => /\.(xlsx|xls)$/i.test(i.name || ''),  run: xlsxAdapter },
  { id: 'csv',  match: i => /\.csv$/i.test(i.name || ''),         run: csvAdapter },
  { id: 'pdf',  match: i => /\.pdf$/i.test(i.name || ''),         run: pdfAdapter },
  { id: 'pptx', match: i => /\.pptx?$/i.test(i.name || ''),       run: pptxAdapter },
  { id: 'html', match: i => /\.html?$/i.test(i.name || '') || i.html, run: htmlAdapter },
  { id: 'text', match: () => true,                                 run: textAdapter }
];

async function parseDocument(input) {
  const a = ADAPTERS.find(x => x.match(input));
  let raw;
  try { raw = await a.run(input); }
  catch (e) { return { ok: false, adapter: a.id, error: e.message }; }  // 失败要分类上报，不再静默
  return { ok: true, adapter: a.id, doc: raw };
}
```

**Normalizer**（唯一的 schema 消费者，替代 `normalizeProductParams` 里的六种职责）

```javascript
function normalize(rawDoc) {
  const fields = [], dropped = [];
  for (const f of rawDoc.fields) {
    const meta = Ontology.resolve(f.rawKey);            // 别名 → 规范名，支持模糊
    if (!meta) { dropped.push({ ...f, reason: 'unmapped' }); continue; }
    if (!Ontology.fits(meta, f.rawValue)) { dropped.push({ ...f, reason: 'gate' }); continue; }
    for (const leaf of Ontology.expand(meta, f.rawValue)) {   // 长句拆叶子
      fields.push({ name: leaf.name, value: leaf.value, raw: f });
    }
  }
  return { identity: rawDoc.identity, fields, dropped, images: rawDoc.images, price: rawDoc.price };
}
```

**三处具体改动**：

| 改什么 | 现状 | 改成 |
|---|---|---|
| `parseImportedSheet:7359` | 直接构造产品并 `upsertProduct` | 产 `RawDoc`（每行一个），交给 `ingestRawDoc` |
| `ingestFromParsed:7685` | 从 DOM 表单读品牌型号 | 拆成 `ingestRawDoc(rawDoc, opts)`，表单值作为 `identity` 覆盖项传入 |
| `bindDiscoveryUpload:9375` | 重复的扩展名分派 + `slice(0,1200)` 截断 | 直接调 `parseDocument`，关键词从 `RawDoc.fields` 提取，不再走文本框 |

**`raw_params` 语义固定**：`raw_params[rawKey] = rawValue`，**永不做 canonical 化**。这样三条通道一致，"规则改了整库重跑"才真正成立；`remapAllProducts` 也才有东西可重跑。

**副作用要处理**：`dropped` 队列不能丢。复用现有"参数对齐"页（`renderAlignReview:6348`）作为它的落地方——现在那个页面只统计 `raw_params` 里未映射的键，改成同时显示 `reason: 'gate'`（有键但值不合法），用户能立刻看到"抓到了但这值不像像素"。

### 11.3 第三步：抓取服务与站点适配器（Scrapling，先做 3-5 个主力站）

**为什么选 Scrapling**：一个 Python 库同时覆盖「静态 HTML / JS 渲染 / 反爬站点」三档取页能力，把现在散落的前端启发式 + 仓外 Playwright 服务收敛成一个可入库、可测试的单进程服务，直接销掉 §9.6 与 R-02。

**依赖与分发**

```bash
pip install "scrapling[fetchers]" && scrapling install   # 装 Playwright 浏览器（数百 MB，一次性）
python compbench_fetch.py                                # http://127.0.0.1:8766
```

- 新增 `compbench_fetch.py`（服务 + 适配器），新增 `requirements.txt` 记录 `scrapling[fetchers]`；
- 删除 `package.json` 的 `playwright` 依赖（node 那套不再需要）；
- 服务只绑回环地址，`Access-Control-Allow-Origin: *` 仅对 `127.0.0.1/localhost` 打开的页面有效，不设鉴权。

**取页三级降级（服务端实现）**

| 档 | Scrapling | 触发条件 | `via` |
|---|---|---|---|
| 1 | `Fetcher.auto_match(auto_save=True)` | 默认；含正文 > 2 KB | `static` |
| 2 | `DynamicFetcher().fetch(network_idle=True)` | 档 1 正文过短，或域名在 `JS_ONLY_HOSTS` | `dynamic` |
| 3 | `StealthyFetcher().fetch()` | 403 / 429 / Cloudflare 挑战页 | `stealthy` |

判定看「正文够不够解析」而不是只看 status —— 大量站点 200 却返回空壳。`auto_save=True` 会把 DOM 指纹存到 `.scrapling/`，站点改版后靠自适应重定位，而不是直接抓空。

**服务骨架（保持现有契约，前端零改动）**

```python
# compbench_fetch.py —— 只做取页与抽原文，不做归一
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
from scrapling.fetchers import Fetcher, DynamicFetcher, StealthyFetcher

def grab(url, timeout=30):
    try:
        p = Fetcher.auto_match(url, auto_save=True, disable_adaptive=False)
        if getattr(p, "status", 0) == 200 and len(p.body or "") > 2048:
            return p, "static"
    except Exception as e:
        print("static fail:", e)
    try:
        p = DynamicFetcher().fetch(url, timeout=timeout * 1000, network_idle=True)
        if getattr(p, "status", 0) == 200 and len(p.body or "") > 2048:
            return p, "dynamic"
    except Exception as e:
        print("dynamic fail:", e)
    return StealthyFetcher().fetch(url, timeout=timeout * 1000), "stealthy"

class Handler(BaseHTTPRequestHandler):
    # reply(obj, code=200)：统一写 JSON + Access-Control-Allow-Origin，实现从略
    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/health":
            return self.reply({"ok": True, "browser": True, "browserEngine": "scrapling/playwright"})
        if u.path in ("/fetch", "/extract"):
            url = (parse_qs(u.query).get("url") or [""])[0]
            try:
                page, via = grab(url)
                body = ({"html": page.body} if u.path == "/fetch"
                        else extract(page, url))
                self.reply({"ok": True, "via": via, **body})
            except Exception as e:
                self.reply({"ok": False, "error": {"code": "net", "message": str(e)}})
        else:
            self.reply({"ok": False, "error": {"code": "not_found"}}, 404)
```

**适配器放服务端，不放前端**

四个理由：① `compbench.html` 已 9633 行，不再往里塞站点规则；② 可 `pytest` 离线跑固定 HTML 快照；③ 只有服务端能同时产出 `raw_params`（§9.5 要求原文不丢）；④ 站点改版只发服务端，前端不用动。

```python
ADAPTERS = {
    "tapo.com": {"row": "tr", "key": "td:first-child", "val": "td:last-child",
                 "images": ".product-gallery img"},
    "dahuasecurity.com": {"row": ".product-param li", "split": ":", "images": ".banner img"},
}

def pick_adapter(url):
    host = urlparse(url).hostname.removeprefix("www.")
    return next((a for h, a in ADAPTERS.items() if host.endswith(h)), GENERIC_ADAPTER)
```

`GENERIC_ADAPTER` 即现有 `parsePageDoc:7507` 的四种启发式的 Python 版（`tr` 两列 / `dt-dt` / `[class*=spec]` 冒号文本 / JSON-LD），作为兜底。

**`/extract` 返回契约**

```json
{
  "ok": true, "via": "static",
  "brand": "Tapo", "model": "C216", "title": "...", "url": "...",
  "raw_params": { "Resolution": "2304 × 1296 px", "Frame Rate": "30 fps" },
  "images": ["https://.../c216-1.jpg"],
  "warnings": [{ "key": "Power", "reason": "looks_like_nav" }]
}
```

顶层字段与现有 `parsed`（§9.3）同名，前端可直接喂给 `ingestFromParsed:7685`，只多一个 `raw_params` 透传。

硬约束三条：

1. **服务端不归一**：只抽原文键值，`canonical` 化仍在前端 `ingestFromParsed → normalizeProductParams` 完成，否则会出现第二份 schema 真源（§9.4）。
2. **不截断**：`raw_params` 原样存，截断只发生在展示层（`formatParamDisplay:2215`）；同名键按 `locator` 分桶，不丢弃（`:7529`）。
3. **不静默失败**：`error.code ∈ {net, timeout, 403, 429, captcha, empty}`，前端据此给出可区分的提示。

**前端改动面（只有 3 处）**

| 位置 | 改法 |
|---|---|
| `fetchPageHtml:1327` | 优先 `GET /extract`，`raw_params` 直接进 `ingestFromParsed`；404 时回落 `/fetch` 走现有 `parsePageDoc` |
| `probeLocalFetch:1290` | `/health` 读能力位，徽标显示「静态 / 动态 / 反爬」三档，而不是只显示"已就绪" |
| `:1338` 公共代理 | 移除或降为最后手段：它会把用户输入的官网 URL 交给 allorigins / corsproxy 第三方 |

**服务端运维约束**

- 同域名请求间隔 ≥ 1.5 s，同一 URL 结果缓存 24 h（`~/.cache/compbench/`）；
- 遵守目标站 `robots.txt` 与 ToS；`StealthyFetcher` 只用于公开规格页，**不用于登录墙、验证码、付费墙**；
- 抓图用 `img::attr(src)` 绝对化后落 `data/images/{id}.jpg` ——`products.json` 399 条的 `image` 全指向该目录，而目录当前不存在，需随服务一并补上（或改为远程 URL）；
- 服务不做并发队列：单进程串行 + 缓存即可，规模到 100+ 站再谈（见 §11.8）。

### 11.4 第四步：字段级 provenance（3-5 天，可选但推荐）

**值结构**：

```json
// 现在
"params": { "像素": "2304 × 1296 px" }

// 目标
"params": {
  "像素": {
    "v": "2304 × 1296 px",
    "src": "https://www.tapo.com/en/product/smart-camera/tapo-c216/v1/",
    "at": "2026-11-28T10:12:00Z",
    "conf": 0.9
  }
}
```

**兼容层**（27 处 `.params[` 直接取值的平滑过渡方案）：

```javascript
function paramValue(p, field) {
  const v = p.params && p.params[Ontology.canonicalFieldName(field)];
  return (v && typeof v === 'object') ? v : { v: String(v || ''), src: 'legacy', at: '', conf: 0.5 };
}
// getParam 签名不变，内部改用 paramValue(p, field).v —— 20 处调用点零改动
```

**合并策略**（替代 `if (!cur) set`）：

```javascript
const SOURCE_PRIORITY = { manual: 100, official: 80, datasheet: 60, inferred: 30, legacy: 10 };

function mergeField(cur, inc) {
  if (!cur) return inc;
  if (inc.conf > cur.conf + 0.1) return inc;          // 明显更可信才覆盖
  if (cur.v === inc.v) return { ...cur, at: inc.at }; // 值一致只更新时间
  return { ...cur, conflict: [ ...(cur.conflict || []), inc ] }; // 冲突留痕，不静默丢
}
```

**迁移开关**：`compbench_products_rev` 从 1 升到 2，`migrateParamsToObjects()` 在启动时跑一次，把字符串值包成 `{v, src:'legacy', conf:0.5}`。旧数据不丢、失败可回滚（IDB 里保留迁移前快照）。

### 11.5 影响面清单

| 位置 | 改动 | 风险 | 回归点 |
|---|---|---|---|
| `getParam:1425` / `setParam:1439` | 内部改，签名不变 | 低 | 对比表全部字段 |
| `valueFitsField:1572` / `sanitizeFieldValue:1609` | 删除，委托 `Ontology` | 中 | 导入 5 种格式各 1 个样本 |
| `FIELD_META:1407` | 删除，改 `Schema.units` | 低 | 像素单位切换（原文/万/MP） |
| `normalizeProductParams:1830` | 瘦身为 `normalize(rawDoc)` | 中高 | `products.json` 全量 399 条 |
| `parseImportedSheet:7359` | 改产 `RawDoc` | 中 | Excel 多行导入去重 |
| `parsePageDoc:7507` | 改为服务端 `GENERIC_ADAPTER` + 前端保留兜底 | 低 | 抓 tapo.com/c216 |
| `compbench_fetch.py`（新增） | Scrapling 服务 + 站点适配器 + `/extract` | 低 | `/health` 可用、tapo 静态页抓通 |
| `package.json` / `requirements.txt` | 删 playwright 依赖，改记 `scrapling[fetchers]` | 低 | 新机器按 README 一条命令起服务 |
| `fetchPageHtml:1327` | 优先 `/extract`，回落 `/fetch` | 中 | 官网抓取 3 站各 1 例 |
| `ontology.js` | 数据源换 `field-schema.json` | 低 | 启动后本体参数数 = 80 |
| `params` 值结构（可选） | 字符串 → 对象 | 高 | 27 处 `.params[` + 全部导出器 |

### 11.6 验收用例（可执行）

1. **等价性**：`products.json` 399 条导入前后 `params` 键值集合完全一致。
2. **幂等**：同一份 xlsx 连续导入两次，产品数不变、字段数不变、不产生重复。
3. **通道一致**：tarpo C216 分别用 ① 官网抓取 ② 手工粘贴规格 ③ Excel 导入，三次结果的 `params` 键集合一致（值允许差异）。
4. **原文可重跑**：修改 schema 里"像素"的别名后执行 `remapAllProducts`，`params` 能按新规则更新，且 `raw_params` 不被改动。
5. **导出一致性**：Excel 与 PPTX 对同一组产品导出，字段与值逐格相同（P1-1 回归）。
6. **不静默失败**：给一个 `valueFitsField` 不通过的脏值（如像素填"高清"），导入后它必须出现在对齐页的 gate 分类里，而不是凭空消失。
7. **抓取分级可观测**：同一 URL 强制走 static / dynamic / stealthy 各一次都返回 HTML；403 站点返回 `error.code='403'` 与可读提示，而不是空 `html`。
8. **抓取不越权归一**：`/extract` 返回的 `raw_params` 键值必须与页面原文逐字一致（含未识别的噪声键），归一结果只出现在前端 `params` 里。

### 11.7 只给 2 天时的裁剪版

按收益/成本排序，只做三件：

1. 修 P0-1 数据路径（30 分钟）+ P1-1 取值统一（30 分钟）。
2. `field-schema.json` 落地并把 `valueFitsField` 表搬进去（1 天）——**加参数从改 6 处变改 1 处**，这是复利最高的一步。
3. `parseImportedSheet` 改走 `ingestFromParsed`（半天）——消掉 Excel 表格路径漏掉共享推送/用户标记的隐形 bug。

provenance（§11.4）和抓取适配器（§11.3）可以往后放，前者影响的是"能不能治理"，后者影响的是"抓取成功率"，都不阻断主流程。若只有半天，可先只做 §11.3 的**服务入库**（`/health` + `/fetch` 两接口，不动前端、不写适配器），收益是抓取能力随仓库分发、JS 站不再依赖私人脚本。

### 11.8 不建议做的

- **不要引入 TypeScript 全量迁移**：收益是类型安全，代价是丢掉"双击即用"；★ 若要类型，只给 `field-schema.json` 和 `RawDoc` 写 JSDoc。
- **不要为抓取引入后端队列**：当前规模下，本机 Scrapling 单进程 + 24 h 缓存就够，不需要 Redis/Celery；等到需要批量抓 100+ 站再考虑。
- **不要在服务端做参数归一**：服务端只产 `raw_params`，归一留在前端 `Ontology` 一侧，否则 schema 会出现第二份真源（§9.4）。
- **不要把 provenance 做成"每字段一个数据库表"**：值结构升级即可，IDB 仍存整条产品。

## 12. 演进路线

项目有两条独立的重构线：**结构线**（拆文件、降耦合）与**契约线**（§11 的 schema / RawDoc / provenance）。二者互不阻塞，可并行，但**契约线优先级更高**——结构拆分不改变数据可靠性，契约修正直接决定产品库能不能被信任。

| 阶段 | 结构线 | 契约线 | 工期 | 风险 |
|---|---|---|---|---|
| 0 止血 | — | 修 P0-1 数据路径、P1-1 取值统一、404 不再静默 | 半天 | 极低 |
| 1 单一真源 | 数据外置（`DEFAULT_*` 移出，`compbench.html` 降到约 6200 行） | §11.1 `field-schema.json` + ontology.js shim | 2-3 天 | 低 |
| 2 通道归一 | 合并三套解析入口为 `parseDocument` | §11.2 RawDoc + 适配器注册表 | 2-3 天 | 中 |
| 3 抓取加固 | `compbench_fetch.py` 入库（Scrapling 服务） | §11.3 三级取页 + 3-5 站适配器 + `/extract` + 取消解析期截断 | 持续（服务入库约半天） | 低 |
| 4 可信度 | — | §11.4 值结构升级 + 来源优先级合并 | 3-5 天 | 中高 |
| 5 分层拆分 | 按 M1-M17 边界拆模块、事件委托替代内联 `onclick` | — | 1-2 周 | 中 |
| 6 工程化 | 最小构建（esbuild）、冒烟测试、依赖本地化 + SRI | — | 视需要 | 低 |

**阶段 5 的拆分顺序**（依赖倒置，先纯函数后视图）：

```
1. core/ontology.js   M5 + M4   —— 纯函数，最该先拆、最该加测试
2. core/store.js      M6        —— 只暴露 get/set/save，收口 75 个全局变量
3. core/parse.js      M11 解析  —— 即阶段 2 的 parseDocument
4. core/export.js     M15       —— 统一取值为 getParam
5. views/*.js         M9-M17    —— 每个 page 一个文件，渲染只读 store
6. 事件委托           data-action 替代 206 处内联 onclick
```

约束：不引入框架，仅用 ES module + 原生 DOM。项目最大优势是"零构建打开即用"，引入构建会破坏它。

**不建议做的**：重写为 React/Vue，或引入 TypeScript 全量迁移。收益不足以抵消"双击即用 + 纯静态部署"这两个核心优势的损失。

## 13. 基于当前需求的架构调整判断

> §9 从"双通道导入"切入评估架构，§11 给出改造方案；本章从**需求演进**角度重做一次裁决，结论一致，但补充了"数据独立"与"流程项"两类之前没有的调整，并明确优先级。

### 13.1 需求盘点

| # | 需求 | 状态 |
|---|---|---|
| R1 | 产品库是核心资产，产品 = 一组关键特征参数描述的实体 | 2026-11-28 明确提出 |
| R2 | 数据入口只有两条：外部文件（Excel 等）与网页抓取 | 2026-11-28 明确提出 |
| R3 | 团队共享同一份产品库（后端同步、共享库、Pages 部署） | 代码与仓库中已存在 |
| R4 | 可持续迭代（版本管理、进度沉淀、改动可验证） | 近期行为中浮现，尚未成为显式需求 |

### 13.2 分条判断

| 需求 | 现架构支撑度 | 差距 | 调整幅度 |
|---|---|---|---|
| R1 实体为核心 | **弱** | 字段 schema 散在 6 处（§9.4）；无字段级来源；参数值只有字符串，无单位/置信度 | **结构性，必须改**：插入契约层，不动存储与 UI 骨架 |
| R2 双通道导入 | **弱** | 实际是 4 条入口、3 个汇聚点；Excel 表格路径绕过汇聚点；`raw_params` 三种语义（§9.5） | **结构性，必须改**：适配器 + 统一中间契约 |
| R3 团队共享 | **中** | 单一写入口、覆盖优先级、三层降级都做对了；但权限仅前端校验，44 条 `Unknown` 共用同一 SKU 会污染共享库 | **非结构性，补漏** |
| R4 可持续迭代 | **无** | 无 git 关联、无测试、CI 只部署不校验（`.github/workflows/static.yml` 无 test 步骤） | **成本最低，应最先做** |

### 13.3 分水岭：个人工具还是团队资产

判断"是否需要调整"的关键不在技术细节，而在于：

- **只一个人用、只在浏览器里点**：现架构够用，不必动。单文件难改，但需要改的地方少。
- **多人维护、长期积累参数库**：实体契约层无法回避。产品的全部价值是"参数准不准"，而现在没有机制能回答——字段定义分散、来源不可追溯、错值改不掉（`mergeParamsInto:1950` 先到先得）。

R3、R4 已经存在，答案偏向后者。

### 13.4 证据：仓库演进史本身就是架构问题

`ziyihan13-cyber` 名下 5 个仓库，按创建时间排列：

| 仓库 | 创建时间 | 最近推送 | 可见性 |
|---|---|---|---|
| `database` | 2026-03-31 | 2026-03-31 | 公开 |
| `New-database-html` | 2026-04-02 | 2026-04-02 | 公开 |
| `database-V3.0` | 2026-04-03 | 2026-06-01 | 公开 |
| `database-V4.0` | 2026-04-10 | 2026-06-01 | 公开 |
| `AI-Compench` | 2026-11-25 | 2026-11-25 | 私有 |

这不是版本管理，而是**每升级一次就复制一个新仓库**。根因在架构：

- **数据与代码未分离**：`products.json`（1.89 MB）躺在代码仓库里；
- **同一份数据存两遍**：`DEFAULT_PRODUCTS` 还有 2999 行内嵌在 `compbench.html`（`:2814-5812`）。

后果是参数库无法跨版本累积——下次大改还得再复制一个仓库，历史数据合不回来。即使只考虑"数据能长期积累"这一个需求，架构也需要调整。

### 13.5 最小充分调整：三个切口

不推翻任何东西，三个插入点即可闭合 R1/R2/R4：

| 切口 | 内容 | 工期 | 风险 | 验收标准 | 对应章节 |
|---|---|---|---|---|---|
| **1 数据独立** | `products.json`/`ontology.json` 移出代码目录；删除内嵌的 `DEFAULT_PRODUCTS`/`DEFAULT_TEMPLATES`，改为启动加载 | 半天 | 低 | 数据条数不变；`compbench.html` 降到约 6200 行 | `T-15` |
| **2 字段契约** | `field-schema.json` 合并 6 处元数据；`ontology.js` 改为 shim，保持 `window.Ontology` API | 1-2 天 | 低 | 399 条 `products.json` 导入前后 `params` 完全一致 | §11.1 / `T-05` |
| **3 通道归一** | `parseDocument → RawDoc → normalize → upsert` 一条链，替代 4 条入口 | 2-3 天 | 中 | 同一产品走抓取/粘贴/Excel 三条通道，`params` 键集合一致 | §11.2 / `T-08` |

三个切口相互独立、可分别验收、每步可回滚。**provenance（字段级来源）暂缓**：它改变值结构，影响 27 处取值与全部导出器，不适合与结构改动混在一起做。

**不在三个切口内、但可并行推进的**：抓取服务入库（Scrapling，见 §11.3 与 §12 阶段 3）。它解决的是"取页能力不可分发"，不改变实体契约，与三个切口互不阻塞。

### 13.6 明确不做的

- **不引 Vue/React**：没有复杂状态同步难题，换框架是纯成本。
- **不引构建工具**：会丢掉"双击即用"这个真优势。
- **不拆微服务/不加队列**：400 条产品的数据量用不上。
- **不做 TypeScript 全量迁移**：给 schema 与 `RawDoc` 写 JSDoc 足够。

### 13.7 结论

**需要调整，但是"一处结构性 + 两处流程性"，不是重写。**

一句话：现在的架构把"产品实体"当成一个字典塞进单文件，代码、数据、字段定义三者缠在一起；需求已从"个人工具"变为"团队资产"，因此必须把**实体契约层**插进去、把**数据从代码里分出来**。UI、存储、导出这些反而都不用动。

## 14. 数据存储与容量设计

> 提出背景：2026-11-29 明确"以后可能会有大量数据"，需要先回答"现在能装多少、先崩在哪、按什么阈值升级"。本章只描述现状与分档方案，不改既有结论；执行卡见 `Agent开发实施规划.md` §4.11-§4.14。

### 14.1 四层结构

| 层 | 位置 | 存什么 | 性质 |
|---|---|---|---|
| 出厂数据 | `data/products.json`、`data/own_products.json`、`data/templates.js`、`data/ontology.json` | 399 竞品 / 86 自有 / 15 模板 / 80 参数 | 只读，随仓库发布，启动时 merge 进内存 |
| 运行时主库 | IndexedDB `compbench_files`（`openFileDb:2010`） | `kv` store：`products` / `projects` / `ontology_extras`；`files` store：图片与 datasheet 的 Blob | 唯一可写的全量库 |
| 小配置 | localStorage `compbench_*` | settings、templates、compare_state、exportHistory、两个 rev 版本号 | 单键小数据，预算约 5 MB |
| 可选同步层 | 8787 的 `/api/products`、共享库 URL | 整库快照、共享机型 | **全量 PUT，不是增量** |

写入路径（改一个字段会发生什么）：

```
editCell / 导入 / mergeFileCatalog
  → normalizeProductParams
  → saveProducts()                        // 2829：全库序列化，不是单条
      → saveData('products') → putKv      // 2302 / 2049：整数组写入 IDB kv
      → scheduleApiSync() → PUT /api/products   // 1093 / 1098：整库再发一遍
图片 → compressImageFile → putProductFile   // 2090：Blob 进 IDB files，软上限 200 张（3551）
启动 → bootProductsStore()（2323，IDB 覆盖内存）→ mergeFileCatalog（2593）→ saveProducts()
```

结论：**本地优先、整库读写、JSON 全量快照**。500 条量级很舒服，量一大就到处是 O(n) 与全量写。

### 14.2 实测容量

| 指标 | 实测值 |
|---|---|
| 当前库 | 484 条 = 1.56 MB 紧凑 JSON（`products.json` 文件 1.89 MB 含缩进） |
| 单条均值 | 3,367 B（其中 `raw_params` 1,562 B，占 46%） |
| 单条最大 | 16,405 B（多目产品，参数最多） |
| 1000 条 | ≈ 3.2 MB |
| 2000 条 | ≈ 6.4 MB |
| 5000 条 | ≈ 16.1 MB |
| 10000 条 | ≈ 32.1 MB |

IDB 容量不是瓶颈（Chrome/Edge 按磁盘可用空间给 origin 配额，Safari 更保守且长期不访问会被清理）。瓶颈是围绕 IDB 的所有假设：全量写、线性查找、全量渲染、localStorage 降级。

### 14.3 规模瓶颈清单

| # | 位置 | 现状 | 崩点 |
|---|---|---|---|
| 1 | `upsertProduct`（1979，判定在 1993-1998） | `if (products.length >= 1000)` 拒收 | **1000 条硬墙**，导入直接提示"已达软上限" |
| 2 | `findProductBySku`（1947）被 `mergeFileCatalog`（2593）逐条调用 | 线性 `products.find` + `skuKey` | 启动合并 **O(n²)**：5000 条约 2500 万次 `skuKey`，秒级卡顿；1 万条十几秒 |
| 3 | `saveProducts`（2829） | 每次改动全库 `JSON.stringify` | 2000 条每改一格序列化 6.4 MB 并整写 IDB |
| 4 | `apiSyncProducts`（1098） | `PUT /api/products` 全量 | 2000 条 = 6.4 MB 请求体，弱网反复失败 |
| 5 | `renderProducts`（3486）+ `getVisibleProducts`（3452） | `grid.innerHTML = list.map(...)` 全量 | 无分页无虚拟滚动，1000 张卡片 DOM 即明显卡顿 |
| 6 | `putKv` 降级分支（2049） | IDB 不可用 → 写 `compbench_idb_fallback_products` | 3.4 KB×n，约 1200-1500 条超 5 MB，`setItem` 失败被 `catch` 吞掉（**静默丢数据**） |
| 7 | `purgeBloatedLocalStorage`（2285） | 删除所有 `compbench_` 开头、不在 `LS_TINY_KEYS`（2261）白名单的键 | **把降级键 `compbench_idb_fallback_products` 一并删除**——降级模式每次启动自毁。这是现有缺陷，不是未来问题 |
| 8 | `addExportHistory`（5789） | `unshift` 后从不裁剪 | 无上限增长，与 settings 抢 5 MB |
| 9 | `getStorageSize`（2385） | 只累加 localStorage | 设置页显示的占用不含 IDB，用户误判库大小 |

第 7 条的时序（`bootProductsStore:2323`）：读降级键 → 内存合并 → `putKv` 写回 → `purgeBloatedLocalStorage()` 删键。因此 IDB 不可用的环境（Safari 隐私模式、部分 WebView）刷新一次就丢一次数据。

### 14.4 分档扩展方案

**档 1（1000-3000 条，约半天，先做）**

1. 1000 硬墙改为可配置阈值（默认 5000），到阈值只警告不拒收。
2. SKU 索引：维护 `Map<skuKey, product>`，`findProductBySku` 降为 O(1)，`mergeFileCatalog` 从 O(n²) 降为 O(n)。
3. `renderProducts` 分页（每页 60-100 条），先不做虚拟滚动。
4. `purgeBloatedLocalStorage` 跳过 `compbench_idb_fallback_` 前缀，修掉降级自毁。

**档 2（3000-20000 条，需改存储结构）**

1. IDB 拆表：`products` 从"整数组 value"改为按 `id` 一行一条（`keyPath: 'id'`），并建 `by_sku` / `by_brand` / `by_updatedAt` 索引；DB 版本 2 → 3，在 `onupgradeneeded` 写迁移。
2. 列表走索引 + 游标分页，不再把全库读进内存数组。
3. 同步改增量：`dirty` 集合 + `updatedAt` 游标，`PUT` 改 `PATCH`。
4. 图片加 `loading="lazy"`，避免一次性 484 个请求（现在 397 条 404 噪音也来自这里）。

**档 3（>20000 条，本地库不再是全量库）**

1. 前端只保留工作集：当前项目 + 对比集 + 最近访问（数百条）。
2. 全量库放服务端（SQLite/Postgres）或多维表格，前端按查询分页拉。
3. 此时 §15 的 B 方案（Bitable 当共享库）才有真实价值；D+A 阶段用不上。

### 14.5 备份与恢复现状

已有整库 JSON 备份：`exportAllData`（3208）/ `importAllData`（3229），覆盖 `settings / templates / products / projects / exportHistory / compareState / ontologyExtras`。

**缺口**：图片不在备份内。`saveProducts`（2829）会把 `blob:` 图片置空，`exportAllData` 直接导内存对象，手传图片恢复后全部丢失。要补的话需把 IDB `files` 里的 Blob 打包成 zip 一起导出（可后置）。

### 14.6 升级判据

| 指标 | 阈值 | 必须做的动作 |
|---|---|---|
| 产品条数 | > 1000 | 档 1（去上限） |
| 启动合并耗时 | > 1 s | 档 1（SKU 索引） |
| 单条均值 | > 6 KB | 先查 `raw_params` 是否重复存了归一值（违反 ADR-05 的信号） |
| 产品条数 | > 3000 | 档 2（IDB 拆表 + 增量同步） |
| 产品条数 | > 20000 或需多人并发写 | 档 3（工作集 + 服务端全量） |
| 设置页 IDB 占用 | > 200 MB | 档 2（图片按需加载 + 配额治理） |

## 15. 飞书接入：范围裁决（D + A）

> 裁决日期：2026-11-29。需求方明确"只做 D 加 A"，B（多维表格当共享库）与 C（飞书扫码登录）本轮不做。

### 15.1 四层方案与裁决

| # | 场景 | 内容 | 工期 | 本轮 |
|---|---|---|---|---|
| A | 群机器人通知 | 导出完成 / 同步失败 / 新竞品入库 → 飞书群卡片 | 0.5 天 | ✅ 做 |
| D | 飞书工作台 H5 | 页面挂成自建应用，工作台点开即用 | 0.5-1 天 | ✅ 做 |
| B | 多维表格当共享库 | `fetchSharedCatalog` / `putSharedCatalog` 换 Bitable 读写 | 1.5-2 天 | ❌ 不做 |
| C | 飞书扫码登录 | 用 `user_id` 映射 role，替掉前端校验 | 1-1.5 天 | ❌ 不做 |

不选 B/C 的理由：B 会让共享库强依赖在线与飞书版本（单表行数上限），与"本地优先"冲突，且当前 484 条没有同步痛点；C 需要 OAuth 回调域名与管理员配合，而现有 `AUTH_ENABLED` 前端校验已能满足单团队使用。

**Revisit 触发点**：R3（团队共享）从"一份库"变成"多人同时写"，或产品数超过 3000 条需要在线全量检索时，再评估 B。

### 15.2 硬约束：必须有代理

飞书开放平台用 `app_id` + `app_secret` 换 `tenant_access_token`，token 是应用级凭证。静态页放 secret 等于公开，且浏览器直连 `open.feishu.cn` 会被跨域拦截。因此：

> 前端只跟代理说话，代理持有 secret 并调用飞书。代理与 §11.3 的抓取服务可以合成同一个进程。

仓库当前**没有**后端源码（8787 是仓外服务），所以代理无论如何要补，不是为飞书新增的架构成本。

### 15.3 D 方案：飞书工作台 H5

**需要的外部条件**：可公网访问的 HTTPS 域名（GitHub Pages 域名在国内不稳，私有仓库 Pages 还会 404）、飞书自建应用、工作台应用配置（可信域名 / 桌面端与移动端主页）。

**代码改动**：无必需改动。可选加一个能力位——`checkBackend`（972）读 `/api/health` 返回的 `feishu: true`，用于在设置页显示"运行于飞书"状态。

**验收清单（必须在真机做，不能靠推断）**

1. 飞书 iOS / Android 客户端打开 → 编辑一个产品 → 杀掉 App 重开 → 数据仍在（验证 WebView 的 IDB 是否持久）。
2. 若第 1 条不持久：页面应立即走降级路径，且**降级不自毁**（依赖 §14.3 第 7 条修复）。
3. 清缓存后数据丢失 → 用 `exportAllData` 备份 → `importAllData` 恢复成功。
4. 导出 Excel/PPTX 在飞书 WebView 内可下载，或至少能给出可操作的提示（内嵌浏览器下载策略不一）。
5. 返回键、外链跳转（官网地址）不把用户困在空白页。

**风险**：飞书 WebView 若禁用或清理 IDB，本机库等于易失；因此 **D 上线前必须先完成档 1 的第 4 条修复**（降级键不自毁），并建议同时补图片备份。

### 15.4 A 方案：群机器人通知

**触发点（3 个，全部是已有函数，不新增流程）**

| 事件 | 挂载点 | 消息内容 |
|---|---|---|
| 导出完成 | `addExportHistory`（5789）之后 | 项目名 / 格式 / 产品数 / 操作人 / 时间 |
| 共享库同步失败 | `syncSharedCatalog`（2798）的 `catch` | 失败原因 + 本机已保存提示 |
| 新竞品入库（可选） | `upsertProduct` 返回 `merged:false` 且 `type==='competitor'` 时聚合 | 一批入库汇总，禁止逐条发 |

**消息形态**：飞书「消息卡片」+ 一个跳转按钮（返回 H5 页面）。不做双向交互（不接事件回调），避免引入公网回调与验签。

**配置与存放**

- `appSettings` 增加 `feishuWebhook`（默认空），设置页在 `settingsSharedUrl`（884）旁加一个输入框，`saveSettings`（3166）读写。
- webhook 建议只存"代理地址"而不是完整 webhook URL（完整 URL 泄露即可被任意人发消息）；由代理持有真实 webhook。
- 发送函数 `notifyFeishu(type, payload)`：`POST {API_BASE}/feishu/notify`，`api()`（954）可复用，但失败必须**只 warn 不阻塞主流程**——通知失败不能让导出失败。

**验收**

1. 关闭通知开关 → 导出不报错、不发消息。
2. 开启 → 导出后 3 s 内群内收到卡片，字段与导出内容一致。
3. 代理不可达 → 导出照常成功，console 一条 warn。
4. 连续导出 5 次 → 5 条消息，不合并、不丢。

### 15.5 与现有接口的关系

| 现有 | D/A 是否改 |
|---|---|
| `API_BASE`（934）/`api()`（954） | 不改，代理沿用 |
| `checkBackend`（972） | 可选加 `feishu` 能力位 |
| `saveSettings`（3166）/`appSettings`（2257） | 加 `feishuWebhook` 一个字段 |
| `addExportHistory`（5789） | 追加一行 `notifyFeishu('export', …)` |
| `syncSharedCatalog`（2798）catch | 追加一行 `notifyFeishu('sync_failed', …)` |
| 存储层（§14） | A 不改；D 依赖档 1 的降级修复 |

### 15.6 明确不做

- 不在前端存 `app_secret`，不直连 `open.feishu.cn`。
- 不做飞书事件回调 / 双向机器人（需要公网回调与验签，收益不成比例）。
- 不把多维表格当参数 schema 真源（真源仍是 `field-schema.json`）。
- 不用 Bitable 的"从其它数据源同步"表（API 只能读，不能增删改）。

## 附录 A：关键函数索引

| 模块 | 函数（行号） |
|---|---|
| M0 | `finishBoot:1065`、`startFreeMode:1057`、Init 块 `:9581-9630` |
| M1 | `api:952`、`checkBackend:970`、`apiSyncProducts:1096`、`loadProductsFromBackend:1020` |
| M2 | `escapeHtml:1178`、`escapeHtmlAttr:1127` |
| M3 | `fetchViaLocal:1309`、`fetchPageHtml:1327`、`probeLocalFetch:1290`、`corsFetch:1353`；服务端 `compbench_fetch.py`（待入库：`/health`、`/fetch`、`/extract`） |
| M4 | `parsePrice:1377`、`parsePixel:1383`、`getProductAxisValue:1394`、`toMeters:1640` |
| M5 | `canonicalFieldName:1422`、`getParam:1425`、`valueFitsField:1572`、`splitSmartBlob:1763`、`normalizeProductParams:1830`、`composeCapabilityRollups:1912`、`upsertProduct:1975` |
| M6 | `openFileDb:2006`、`putKv:2045`、`persistProducts:2313`、`purgeBloatedLocalStorage:2277` |
| M8 | `migrateLegacyTemplates:5833`、`mergeFileCatalog:5976`、`syncSharedCatalog:6153` |
| M9 | `switchPage:6480`、`showToast:6499`、`showConfirm:6638` |
| M10 | `saveFields:6668`、`renderTemplateList:6766` |
| M11 | `renderProducts:6840`、`ingestUploadedDatasheet:7012`、`extractPdfDocument:7104`、`extractPptDocument:7192`、`parseDatasheetText:7620`、`saveProductEdit:7966` |
| M12 | `bindCompareHeaderDrag:8084`、`renderCompareTable:8381`、`editCell:8431` |
| M13 | `collectAiContext:8240`、`buildLocalSummary:8270`、`runAiAnalysis:8341` |
| M14 | `renderSandbox:8600`、`renderSandboxQuadrant:8660`、`bindQuadrantPointerDrag:8769` |
| M15 | `exportExcel:8939`、`exportPPTX:8999`、`exportPDF:9049`、`captureElement:8978` |
| M16 | `scoreMatch:9235`、`scrapeOfficialCompetitors:9253`、`runDiscovery:9293` |
| M17 | `saveCurrentAsProject:9516`、`loadProject:9531`、`renderDashboard:9455` |

## 附录 B：数字复核方法

```bash
cd AI-Compench-main

# 文件规模（目录重组后：代码在 src/，数据在 data/）
wc -l src/compbench.html                                  # 9672
grep -c "^function \|^async function " src/compbench.html # 355

# 结构边界
grep -n "^// =====" src/compbench.html        # 20 个分段注释
grep -n "^const DEFAULT_" src/compbench.html  # 内置数据起点（2386 / 2814）

# 数据规模
grep -c '"id":' data/products.json            # 399
grep -o '"brand": "[^"]*"' <(sed -n '2814,5812p' src/compbench.html) | sort | uniq -c
grep -c '"id": "tpl-' src/compbench.html      # 15

# 路径约定复核（代码只通过 DATA_BASE 访问数据）
grep -n "DATA_BASE = " src/compbench.html     # '../data/'
ls data/products.json data/ontology.json

# 抓取服务是否已入库（§11.3 落地后应存在并可用）
ls compbench_fetch.py requirements.txt
curl -s http://127.0.0.1:8766/health      # {"ok":true,"browser":true,"browserEngine":"scrapling/playwright"}
```
