// 一次性工具：把 src/compbench.html 里内嵌的 DEFAULT_PRODUCTS / DEFAULT_TEMPLATES 导出为数据文件。
// 用法：node tools/export-embedded.mjs
// 说明：跑完后 HTML 里的两段字面量会被清空，此脚本再跑会报 "not found"，属于预期。
import fs from 'node:fs';

const html = fs.readFileSync('src/compbench.html', 'utf8');

function sliceLiteral(name) {
  const start = html.indexOf(`const ${name} = [`);
  if (start < 0) throw new Error(`${name} not found（可能已外置）`);
  const end = html.indexOf('\n];', start);
  if (end < 0) throw new Error(`${name} 结束位置未找到`);
  return JSON.parse(html.slice(html.indexOf('[', start), end + 2));
}

const own = sliceLiteral('DEFAULT_PRODUCTS');
const tpl = sliceLiteral('DEFAULT_TEMPLATES');

fs.writeFileSync('data/own_products.json', JSON.stringify({ products: own }, null, 2) + '\n');
fs.writeFileSync('data/templates.js', 'window.__TEMPLATES__ = ' + JSON.stringify(tpl, null, 2) + ';\n');

console.log('own_products:', own.length, '| templates:', tpl.length);
