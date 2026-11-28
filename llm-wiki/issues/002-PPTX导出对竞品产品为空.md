# PPTX 导出对竞品产品为空

- 日期：2026-11-28
- 状态：已修复（取值一致性）；字段覆盖缺口见"遗留"
- 相关代码：`compbench.html:9057`、`:1425`、`:8941`

## 现象

同一组产品，用 Excel 导出有参数，用 PPTX 导出表格里大片空白；自有产品（imou 那 86 条）正常。

## 根因

取值方式不一致，且底层存在**双轨键空间**：

```javascript
// Excel（:8941）—— 走别名桥接，两种键都能取到
const v = getParam(p, field);

// PPTX（:9023）—— 直接按字段名取，只认完全相同的键
const v = p.params[field] || '';
```

而模板字段名是英文（`Resolution`、`Night Vision`），竞品产品的 `params` 键是中文（`像素`、`夜视类型`）。直接取值必然取空。

`getParam:1425` 的三级回退（规范名 → 原键 → 遍历别名）正是为了跨轨取值，PPTX 绕过了它。

## 结论

```javascript
// compbench.html:9023 附近
const v = getParam(p, field);   // 与 Excel 保持一致
```

一条改动即可。改完 Excel 与 PPTX 对同一组产品的字段值应逐格相同 —— 这就是验收标准。

## 依据

- `getParam:1425`：
  ```javascript
  const canon = canonicalFieldName(field);
  const direct = p.params[canon];           // ① 规范名
  if (...) return direct;
  if (p.params[field] != null) ...          // ② 原键
  for (const k of Object.keys(p.params))    // ③ 遍历别名
    if (canonicalFieldName(k) === canon) ...
  ```
- 双轨事实：`DEFAULT_PRODUCTS`（`:2814`，86 条，英文键，`type: own`）vs `products.json`（399 条，中文键，`type: competitor`）。

## 影响与待办

- 同类隐患：全文件有 27 处 `.params[` 直接取值，其中跨轨使用的都可能踩这个坑。改造时应统一收口到 `getParam`（或升级后的 `paramValue`）。
- 关联：`issues/001` 修完、产品库真正有 399 条竞品之后，这个 bug 才会显现 —— 排查时别先去查 PptxGenJS。
- 归属路线：`docs/CompBench-架构拆解与设计方案.md` §12 阶段 0（与 P0 一起，共约 1 小时）。

## 修复记录（2026-11-28）

改动只有一行（`:9057`）：

```javascript
// 修改前
const rows = compareFields.map(field => [field, ...compareProducts.map(p => (p.params && p.params[field]) || '')]);
// 修改后
const rows = compareFields.map(field => [field, ...compareProducts.map(p => getParam(p, field) || '')]);
```

**验证（IDE 内置浏览器，产品库已加载 399 条竞品）**

| 字段 | `p.params[field]` 直取 | `getParam(p, field)` |
|---|---|---|
| `Resolution`（C216） | `''` 空 | `2304 × 1296 px` ✅ |
| `Night Vision` | `''` | `''` ⚠️ 仍为空 |

**遗留（重要，别误判为没修好）**：`Night Vision` 仍取不到，原因不是取值方式，而是**别名覆盖不全** —— 本体里"夜视类型"的别名是 `night vision type` / `night mode`，不含裸 `Night Vision`；而 `nightvision` 恰好是 rollup 键，被设计为不参与对齐。这是双轨键空间的固有缺口，属于阶段 1（`field-schema.json` 收口 + 补别名）的范畴。

结论：**PPTX 与 Excel 现在行为一致**（同样的字段两边都空或都有值），"两处结果不同"的问题已消除；"模板英文名 → 本体中文名"的覆盖度仍需阶段 1 解决。
