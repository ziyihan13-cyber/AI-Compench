# 内置自有产品有 44 条型号为 "Unknown"

- 日期：2026-11-28
- 状态：待修（P2，数据质量）
- 相关代码：`compbench.html:2814-5812`（`DEFAULT_PRODUCTS`）、`:1942`（`skuKey`）、`:7832`（`isWeakModel`）、`:1975`（`upsertProduct`）

## 现象

仪表盘显示自有产品 85 条，但产品库里能看到大量同名的 "imou Unknown" 卡片。新建对比时选错产品的概率很高。

## 根因

`DEFAULT_PRODUCTS` 共 86 条，其中 **44 条的 `model` 字段是字符串 `"Unknown"`**（大写 U，不是空值）。于是：

```javascript
skuKey('imou', 'Unknown')   // → 'imou||unknown'   ← 44 条全部相同
```

而 `isWeakModel`（`:7832`）的判定是：

```javascript
return !m || m === '未知型号' || m === '产品' || /\.(html?|php|aspx)$/i.test(m);
```

**不认英文 `Unknown`**，所以这 44 条不会被当作"型号缺失"处理，而是以合法 SKU 的身份进入去重逻辑。

## 影响

| 场景 | 后果 |
|---|---|
| 再次导入其中任一产品 | `findProductBySku` 永远命中第一条，合并到错误产品（字段被污染） |
| 共享库同步 | `shouldShareProduct`（`:6085`）把 44 条视为同一个 SKU，去重后只推 1 条 |
| UI | 44 个同名卡片，无法区分 |

当前之所以"看起来没炸"，是因为这些内置产品在加载时直接进数组、没走 `upsertProduct`；一旦触发导入或共享同步就会暴露。

## 结论与修法

两步，缺一不可：

1. **数据侧**：给这 44 条补真实型号（可从 `raw_params` 里的型号字段、或 `id` 后缀反推），补不出来就置为空并标记"待补全"，而不是留 `"Unknown"`。
2. **代码侧**：`isWeakModel` 增加 `"unknown"` 判定（大小写不敏感），让弱型号统一走"从 id/文件名推断"的兜底路径。

```javascript
function isWeakModel(m) {
  m = String(m || '').trim();
  return !m || /^(unknown|未知型号|产品|n\/?a)$/i.test(m) || /\.(html?|php|aspx)$/i.test(m);
}
```

## 依据

```javascript
// 浏览器实测（IDE 内置浏览器）
DEFAULT_PRODUCTS.length                                  // 86
new Set(DEFAULT_PRODUCTS.map(p => skuKey(p.brand, p.model))).size   // 43
// 重复键统计
[{ key: 'imou||unknown', n: 44, samples: ['Unknown','Unknown','Unknown'] }]
```

## 影响与待办

- 与 `design/001-本体与参数对齐.md` 的"完整性标记"相关：弱型号应该计入"待补全"，而不是静默存活。
- 优先级低于阶段 1 的 schema 收口，但**必须在接入共享库/批量导入前修**，否则会污染数据。
- 建议动作：先只改 `isWeakModel`（1 行，止血），数据补全放到阶段 1 一起做。
