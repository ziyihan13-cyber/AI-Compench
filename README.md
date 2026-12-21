# IMOU-Compass · 产品参数对比与竞品洞察

面向摄像机/智能家居品类的竞品参数工作台：把各家官网与规格书里千奇百怪的参数，归一到同一套中文规范名下，再做横向对比、二维沙盘和 PPT/PDF/Excel 导出。

单文件 SPA、零构建、本地优先，打开即用。

## 功能

| 模块 | 能做什么 |
|---|---|
| 仪表盘 | 模板/产品/品牌/项目统计，最近项目，快捷入口 |
| 参数模板 | 15 个品类模板（Cube Camera、PT Camera、Doorbell…），决定"对比看哪些字段" |
| 产品库 | 产品增删改查、图片、按品牌/品类筛选，支持 8 种方式导入规格 |
| 参数对齐 | 列出官网原名对不上本体的键，逐个"并入 / 新建 / 忽略"，是参数质量的兜底 |
| 参数对比 | 可拖列、单元格即点即改、单位换算、优劣势摘要、AI 分析 |
| 产品沙盘 | 把对比结果投影成二维矩阵：网格模式 + 四象限模式（中位数切分） |
| 导出中心 | Excel / PPTX / PDF / 图片，含导出历史 |
| 竞品发现 | 从 datasheet 或一句描述出发，提关键词 → 抓官网 → 打分排序 → 加入对比 |

**导入**：`.xlsx/.xls`、`.csv/.txt`、`.pdf`、`.pptx/.ppt`、`.html`、规格文本粘贴、官网 URL 抓取
**导出**：Excel、PPTX、PDF（截图式）、PNG

## 快速开始

推荐直接启动一体化 Node 服务：它同时提供静态页面、SQLite 数据库和 AI 代理。

```powershell
npm install
$env:DEEPSEEK_API_KEY="sk-你的key"   # 不配也能用，AI 分析会自动降级为本地摘要
node server/server.js
# 打开 http://127.0.0.1:8787/
```

数据库文件：`data/compbench.db`（SQLite）。首次启动会从 `data/products.json`、`data/projects.json`、`data/templates.js` 迁移并去重。

### 主要 API

| 端点 | 用途 |
|---|---|
| `GET /api/health` | 探活、数据库状态、模型与数据量 |
| `GET/PUT /api/products` | 产品库全量读写 |
| `GET/PUT /api/projects` | 项目全量读写 |
| `GET/PUT /api/templates` | 参数模板全量读写 |
| `GET/PUT /api/settings` | 系统设置读写 |
| `GET /api/model` | 查询 DeepSeek 账号可见模型 |
| `POST /api/analyze` | AI 分析代理（**API Key 只放后端**） |

### 自验清单

1. 打开 `http://127.0.0.1:8787/`，确认标题为 **IMOU-Compass**，仪表盘显示「从项目继续」。
2. `GET /api/health` 应返回 `ok:true`、`database:"sqlite"`。
3. 「项目」页应看到 15 个项目；点「打开」只弹详情，不会自动导入。
4. 在详情弹窗点「导入到参数对比」或「导入到产品沙盘」，确认跳转并加载产品。
5. 「参数对比」中展开空参数、编辑单元格并刷新，确认值保留。
6. 「产品库」搜索 `Cue`，确认过滤生效。
7. 「竞品发现」输入官网链接或昵称，确认能抓取并填入产品。
8. 「卖点分析」选择范围并抓取，确认热度排行和功能侧重可用。
9. 配置 Key 后打开 AI 分析，结果开头应显示 `【AI 模型 · deepseek-flash】` 或 `deepseek-v4-pro`。
10. 导出 Excel / PPTX / PDF / 图片，确认文件可生成。

`data/images/` 为本地图片资源，若仓库未包含，可保留本地目录或自行放入同名文件。

## 目录结构

```
.
├── index.html              入口，跳转到 src/compbench.html
├── src/                    代码
│   ├── compbench.html      应用主体（单文件 SPA，约 6300 行）
│   ├── ontology.js         本体引擎：别名归一、噪声过滤、模糊推荐
│   ├── jszip.js            第三方：解压 pptx
│   └── pptxgen.js          第三方：导出 pptx
├── data/                   数据（与代码分离，便于独立演进）
│   ├── products.json       竞品库（当前 399 条）
│   ├── own_products.json   自有产品库（86 条，含 1 条 demo）
│   ├── templates.js        参数模板（15 个，同步 script 加载）
│   ├── ontology.json       参数本体（13 大类 / 80 参数 / 377 别名）
│   └── shared_products.json 共享库交换文件
├── tools/                  一次性脚本（内嵌数据导出等）
├── docs/                   设计与进度文档
├── llm-wiki/               开发知识库（决策、实现、问题）
├── .github/workflows/      GitHub Pages 部署
└── package.json            仅声明可选的 playwright 依赖
```

**路径约定**：页面在 `src/` 下，数据在根 `data/`。代码里只有一个入口常量 `DATA_BASE = '../data/'`（`src/compbench.html` 约 2518 行），要挪数据目录只改这一处；产品图片按 `data/images/xxx.jpg` 存，展示时自动补上 `DATA_BASE`。

**为什么模板是 `.js` 而其他是 `.json`**：模板在首屏同步渲染时就要用（`migrateLegacyTemplates` 是同步执行的），用 `<script>` 同步加载才不会闪空列表；产品库有异步补齐通道，所以用 `fetch`。

## 数据模型

三层结构：

| 层 | 位置 | 说明 |
|---|---|---|
| 本体 | `data/ontology.json` | 参数定义：`id / name / aliases / unit / dataType / category`，另有 `role: "rollup"` 的汇总项（AI检测、夜视）**只做展示汇总，不参与对齐** |
| 产品 | `data/products.json`（竞品）+ `data/own_products.json`（自有）+ IndexedDB | 每条同时保存 `params`（已归一的中文键）与 `raw_params`（官网原始键值） |
| 用户扩展 | IndexedDB `ontology_extras` | 页面上新增的别名/参数，不污染本体文件 |

**两条必须知道的约定**：

1. `raw_params` 存原始键值、永不做归一。这样对齐规则改了可以整库重跑（"参数对齐 → 重跑映射"），原文不会丢。
2. 参数读取一律走 `getParam()`，不要直接 `p.params[字段]`。项目里同时存在两套键：内置自有产品用英文键（模板轨），导入的竞品用中文键（本体轨），只有 `getParam()` 会做别名桥接。

## 存储

| 位置 | 内容 |
|---|---|
| IndexedDB `compbench_files` | `kv`（products / projects / ontology_extras）、`files`（图片与 datasheet Blob） |
| localStorage | 设置、模板、对比与沙盘状态、导出历史、迁移版本号 |
| 降级 | IDB 打开超时 2.5s 即切 localStorage，键前缀 `compbench_idb_fallback_` |

## 部署

`.github/workflows/static.yml`：push 到 `main` 即上传整个仓库到 GitHub Pages（无构建步骤）。

注意两点：
- Pages 需要仓库为公开，或在付费计划下开启；私有仓库的免费 Pages 会 404。
- 站点入口是根目录 `index.html`，它跳转到 `src/compbench.html`。

## 已知限制

| 问题 | 现状 |
|---|---|
| 产品图片全部缺失 | `data/images/` 目录从未提交，399 条产品走占位图（console 会有 397 条 404，页面不破图，属预期） |
| 44 条自有产品型号为 `Unknown` | 代码侧已加守卫（不再共用 `imou\|\|unknown` 合并），数据补全待人工确认，见 `docs/Agent开发实施规划.md` §4.4 |
| 模板英文字段覆盖不全 | `Night Vision` 等模板字段在竞品上取不到值（本体别名缺失），Excel 与 PPTX 表现一致 |
| PDF 导出无文字层 | 截图塞进 jsPDF，不可检索、不可复制 |
| 导出历史 | 文件大小是固定值，"下载"按钮仅提示，未真正重出文件 |
| 依赖 CDN | html2canvas / xlsx / jsPDF / pdf.js 走 CDN，内网环境导出不可用 |
| 无自动化测试 | 回归依赖手工清单（见 `docs/项目开发进度记录.md` 的验收用例） |
| 产品库软上限 5000 条 | 超过只提示不拒收（`PRODUCT_SOFT_CAP`）；列表按 60 条/页分页（`PRODUCT_PAGE_SIZE`），5000 条以上建议先做档 2 存储拆表 |
| 浏览器存储降级 | IndexedDB 不可用时写 `localStorage` 的 `compbench_idb_fallback_*`；这些键不会被清理逻辑删除，写入失败会 toast 提示 |

## 文档

| 文档 | 内容 |
|---|---|
| [`docs/CompBench-架构拆解与设计方案.md`](docs/CompBench-架构拆解与设计方案.md) | 行号地图、M0-M17 模块拆解、数据模型、问题清单、改造方案与演进路线 |
| [`docs/项目开发进度记录.md`](docs/项目开发进度记录.md) | 当前状态、任务看板（T-xx）、决策记录（ADR）、风险清单 |
| [`docs/Agent开发实施规划.md`](docs/Agent开发实施规划.md) | 可执行的开发实施规划：W0-W8 波次、任务卡（锚点/步骤/验收/回滚）、验收手册 |
| [`llm-wiki/README.md`](llm-wiki/README.md) | 知识库索引：为什么不这么做、踩过什么坑 |

## 开发约定

- **改动前先看 `docs/` 的模块地图**，`compbench.html` 是单文件，函数按功能区排布，源码自带 `// ===== Products =====` 之类的分段注释。
- **新增数据文件放 `data/`**，代码只通过 `DATA_BASE` 访问。
- **加参数改 `data/ontology.json`**（当前还需同步 `valueFitsField` 的门禁正则，统一到 `field-schema.json` 是待办事项）。
- **不要引入构建工具**：项目最大优势是"零构建、打开即用"。
- 文档里的行号会随重构漂移，定位以"函数名 + 行号"为准。
