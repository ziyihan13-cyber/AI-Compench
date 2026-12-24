const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Database = require('better-sqlite3');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 8787);
const KEY = process.env.DEEPSEEK_API_KEY || '';
const BASE = 'https://api.deepseek.com';
const MODEL = 'deepseek-flash';
const PRO_MODEL = 'deepseek-v4-pro';
const DEEP_ANALYSIS_RE = /深度|详细|为什么|原因|策略|定位|卖点排序|宣传侧重|报告|综述|全面|对比分析|选购建议|权衡|取舍|路线|规划/i;

const DB_PATH = path.join(ROOT, 'data', 'compbench.db');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)');

function getKV(key, fallback) {
  const row = db.prepare('SELECT value FROM kv WHERE key = ?').get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch (e) { return fallback; }
}
function setKV(key, value) {
  db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); } catch (e) { return fallback; }
}
function readTemplates() {
  try {
    const code = fs.readFileSync(path.join(ROOT, 'data', 'templates.js'), 'utf8')
      .replace(/^\s*window\.__TEMPLATES__\s*=/, 'module.exports =');
    const sandbox = { module: { exports: [] } };
    vm.runInNewContext(code, sandbox);
    return Array.isArray(sandbox.module.exports) ? sandbox.module.exports : [];
  } catch (e) { return []; }
}

function productKeys(p) {
  const keys = [];
  if (p && p.id) keys.push('id:' + p.id);
  keys.push('sku:' + String((p && p.brand) || '').toLowerCase() + '||' + String((p && p.model) || '').toLowerCase());
  return keys;
}
function reconcileProducts() {
  const fileProducts = (readJson('data/products.json', { products: [] }).products || []);
  const dbProducts = getKV('products', []);
  const seen = new Set();
  const deduped = [];
  dbProducts.forEach(p => {
    const keys = productKeys(p);
    if (keys.some(k => seen.has(k))) return;
    keys.forEach(k => seen.add(k));
    deduped.push(p);
  });
  const missing = fileProducts.filter(p => !productKeys(p).some(k => seen.has(k)));
  if (missing.length) deduped.push(...missing);
  // 补齐 data/products.json 中的图片，避免旧 DB 缓存覆盖新增图片
  const fileBySku = new Map();
  fileProducts.forEach(p => {
    const k = String((p && p.brand) || '').toLowerCase() + '||' + String((p && p.model) || '').toLowerCase();
    if (k && p.image) fileBySku.set(k, p.image);
  });
  let imageFilled = 0;
  deduped.forEach(p => {
    if (p.imageStorage || String(p.image || '').trim()) return;
    const k = String((p && p.brand) || '').toLowerCase() + '||' + String((p && p.model) || '').toLowerCase();
    const img = fileBySku.get(k);
    if (img) { p.image = img; imageFilled++; }
  });
  if (deduped.length !== dbProducts.length || missing.length || imageFilled) {
    setKV('products', deduped);
    console.log('Reconciled products: ' + dbProducts.length + ' -> ' + deduped.length + ' (added ' + missing.length + ', images ' + imageFilled + ')');
  }
}

function migrateIfEmpty() {
  const products = getKV('products', null);
  if (!Array.isArray(products) || !products.length) {
    const src = readJson('data/products.json', { products: [] });
    setKV('products', src.products || []);
  }
  const templates = getKV('templates', null);
  if (!Array.isArray(templates) || !templates.length) setKV('templates', readTemplates());
  const projects = getKV('projects', null);
  if (!Array.isArray(projects) || !projects.length) {
    const defs = readJson('data/projects.json', { projects: [] }).projects || [];
    const allProducts = getKV('products', []);
    const allTemplates = getKV('templates', []);
    setKV('projects', defs.map(def => {
      const cat = String(def.category || def.name || '').trim();
      const tpl = allTemplates.find(t => String(t.category || '').trim() === cat) || allTemplates[0];
      const members = allProducts.filter(p => String(p.category || '').trim() === cat);
      return {
        id: def.id,
        name: def.name || cat,
        template: tpl ? tpl.name : (def.template || cat),
        category: cat,
        desc: def.desc || '',
        compareFields: tpl && Array.isArray(tpl.fields) ? tpl.fields.slice() : [],
        compareProducts: members.map(p => ({ id: p.id, brand: p.brand || '', model: p.model || '', type: p.type || 'competitor', tag: p.tag || 'competitor' })),
        ownProductId: null,
        updatedAt: '长期项目'
      };
    }));
  }
  if (!getKV('settings', null)) {
    setKV('settings', { aiEndpoint: '', aiModel: MODEL, enableSharedCatalog: false });
  }
}
migrateIfEmpty();
reconcileProducts();

function json(res, code, body) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS'
  });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  try { return JSON.parse(raw || '{}'); } catch (e) { return {}; }
}

function routeModel(requested, body) {
  // 默认走快速模型 deepseek-flash；仅当用户显式选择 Pro 模型时才用 deepseek-v4-pro。
  // deepseek-v4-pro 是推理模型，在完整对比表上耗时常超过 60 秒，不适合自动路由。
  const explicit = new Set([MODEL, 'deepseek-v4-flash', PRO_MODEL]);
  if (explicit.has(requested) && requested !== MODEL) return { model: requested, by: 'manual' };
  return { model: MODEL, by: 'default' };
}

async function listModels() {
  const r = await fetch(BASE + '/models', { headers: { Authorization: 'Bearer ' + KEY } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d.error && d.error.message) || ('DeepSeek /models HTTP ' + r.status));
  return (d.data || []).map(m => ({ id: m.id, name: m.name || m.id, context: m.context_window || null, input: m.input_modalities || [] }));
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.pdf': 'application/pdf', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8'
};

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  // 保持页面在 /src/ 下，这样 HTML 里的相对脚本路径才能正确解析。
  if (rel === '/' || rel === '') {
    res.writeHead(302, { Location: '/src/compbench.html', 'Cache-Control': 'no-cache' });
    return res.end();
  }
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end('Forbidden'); }
  let target = file;
  try {
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) throw new Error('not found');
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(target).pipe(res);
  } catch (e) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  }
}

// 智能抓取网页：国内电商（京东）自动尝试移动版，提高详情页成功率
async function fetchHtmlSmart(url) {
  const variants = [url];
  if (/item\.jd\.com\/(\d+)\.html/i.test(url)) {
    const id = url.match(/item\.jd\.com\/(\d+)\.html/i)[1];
    variants.push('https://item.m.jd.com/product/' + id + '.html');
  }
  let lastErr = '';
  for (const u of variants) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const r = await fetch(u, {
        signal: ctrl.signal,
        headers: {
          'User-Agent': /jd\.com/i.test(u)
            ? 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36'
            : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en-US;q=0.8,en;q=0.7',
          'Referer': /jd\.com/i.test(u) ? 'https://www.jd.com/' : undefined
        },
        redirect: 'follow'
      });
      const html = await r.text();
      if (!r.ok) { lastErr = 'HTTP ' + r.status; continue; }
      if (html.length < 500) { lastErr = '页面内容过短'; continue; }
      return { html, url: r.url || u };
    } catch (e) { lastErr = String(e.message || e); }
    finally { clearTimeout(timer); }
  }
  throw new Error(lastErr || '抓取失败');
}

// 提取页面中的产品图与卖点配图（带图注）
function extractPageImages(html, baseUrl) {
  const abs = u => {
    if (!u) return '';
    u = String(u).trim().replace(/^https?:/, 'https:');
    if (u.startsWith('//')) u = 'https:' + u;
    try { return new URL(u, baseUrl).href; } catch (e) { return ''; }
  };
  const out = [], seen = new Set();
  const push = (src, caption) => {
    const u = abs(src);
    if (!u || seen.has(u) || /logo|icon|banner|avatar|badge|pixel|1x1|blank\.gif|placeholder/i.test(u)) return;
    seen.add(u);
    out.push({ src: u, caption: String(caption || '').replace(/\s+/g, ' ').trim().slice(0, 80) });
  };
  const metas = [
    /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i,
    /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i,
    /"image"\s*:\s*"(https?:[^"']+\.(?:jpg|jpeg|png|webp)[^"']*)"/i
  ];
  metas.forEach(p => { const m = html.match(p); if (m) push(m[1], ''); });
  const imgRe = /<img\b([^>]+)>/gi;
  let m;
  while ((m = imgRe.exec(html)) && out.length < 10) {
    const attrs = m[1];
    const src = (attrs.match(/\b(?:src|data-src|data-lazy-img|data-original)=["']([^"']+)["']/i) || [])[1];
    const alt = (attrs.match(/\balt=["']([^"']*)["']/i) || [])[1] || '';
    const title = (attrs.match(/\btitle=["']([^"']*)["']/i) || [])[1] || '';
    if (src && /\.(?:jpg|jpeg|png|webp)/i.test(src) || /data:image\/(?:jpeg|png|webp)/i.test(String(src || ''))) {
      push(src, alt || title);
    }
  }
  return out;
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return json(res, 204, {});

  const url = new URL(req.url, 'http://127.0.0.1');
  const p = url.pathname;

  if (p === '/api/health') {
    return json(res, 200, {
      ok: true, authEnabled: false, provider: 'deepseek', database: 'sqlite',
      keyConfigured: !!KEY, model: MODEL, models: { flash: MODEL, pro: PRO_MODEL }, autoRouting: true,
      counts: {
        products: getKV('products', []).length,
        projects: getKV('projects', []).length,
        templates: getKV('templates', []).length
      }
    });
  }

  if (p === '/api/model') {
    if (!KEY) return json(res, 500, { ok: false, error: 'DEEPSEEK_API_KEY 未配置' });
    try {
      return json(res, 200, { ok: true, requested: MODEL, models: await listModels() });
    } catch (e) { return json(res, 502, { ok: false, error: String(e.message || e) }); }
  }

  const collections = {
    products: 'products', projects: 'projects', templates: 'templates', settings: 'settings'
  };
  for (const [route, key] of Object.entries(collections)) {
    if (p === '/api/' + route) {
      if (req.method === 'GET') {
        const value = key === 'settings' ? getKV(key, {}) : getKV(key, []);
        return json(res, 200, { ok: true, [key]: value });
      }
      if (req.method === 'PUT') {
        const body = await readBody(req);
        const value = body[key];
        if (value == null) return json(res, 400, { ok: false, error: 'missing ' + key });
        setKV(key, value);
        return json(res, 200, { ok: true, count: Array.isArray(value) ? value.length : 1 });
      }
      if (req.method === 'DELETE' && key === 'projects') {
        const id = url.searchParams.get('id');
        const list = getKV('projects', []).filter(x => x.id !== id);
        setKV('projects', list);
        return json(res, 200, { ok: true, count: list.length });
      }
    }
  }

  if (p === '/api/analyze' && req.method === 'POST') {
    const body = await readBody(req);
    if (!KEY) return json(res, 500, { ok: false, error: 'DEEPSEEK_API_KEY 未配置' });
    const allowed = new Set([MODEL, 'deepseek-v4-flash', PRO_MODEL]);
    const requested = allowed.has(body.model) ? body.model : MODEL;
    const route = routeModel(requested, body);
    const framework = body.framework === 'report' ? [
      '【输出框架 · 竞品对比决策报告（参考 competitor-analysis + competitive-battlecard + value-proposition）】',
      '严格按以下 5 个部分输出，每部分必须有明确结论，不要堆砌原始参数表，不要输出寒暄：',
      '1. **一句话结论**：直接回答「选哪款 / 谁更强 / 最大差异是什么」，不超过 60 字。',
      '2. **核心差异 TOP3**：按对购买决策的影响排序，每条写「差异点｜本品 vs 竞品｜用户价值」，最多 3 条。',
      '3. **场景推荐**：按使用场景（家庭室内 / 户外庭院 / 门口安防 / 夜间监控等）给出推荐型号与一句理由，用表格。',
      '4. **竞品打法与价值主张**：本品（IMOU）的 2 个优势、竞品的 2 个强项、1 个可主打的差异化卖点（JTBD：谁 / 什么场景 / 替代了什么）。',
      '5. **数据缺口与下一步**：列出影响结论的关键缺失字段（不超过 3 个）与建议动作。',
      '规则：只基于给定数据；缺失字段写「未收录」，绝不编造；总字数控制在 500 字内，重点加粗。'
    ].join('\n') : [
      '【输出框架 · 结构化产品洞察（参考 competitor-analysis + value-proposition）】',
      '按以下结构输出，突出结论与优先级，不要平铺参数：',
      '**一句话结论**：先给最关键的判断（≤60字）。',
      '**关键差异（TOP3）**：按决策影响排序，每条写明差异与用户价值。',
      '**场景建议**：按使用场景给推荐与理由。',
      '**取舍提醒**：列出主要风险或数据缺口。',
      '规则：只基于给定数据，不编造未收录规格，缺失写「未收录」，控制在 450 字内。'
    ].join('\n');
    const prompt = [
      '你是 IMOU-Compass 的产品竞争分析助手（资深产品经理视角）。只基于给定数据回答，不要编造未收录的规格。',
      framework,
      '用户问题：' + (body.question || '请分析这些产品'),
      '对比数据：' + JSON.stringify(body.context || {})
    ].join('\n');
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 105000);
      let r;
      try {
        r = await fetch(BASE + '/chat/completions', {
          method: 'POST',
          signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY },
          body: JSON.stringify({ model: route.model, messages: [{ role: 'user', content: prompt }], temperature: 0.2, stream: false })
        });
      } finally { clearTimeout(timer); }
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return json(res, 502, { ok: false, error: (d.error && d.error.message) || ('DeepSeek HTTP ' + r.status) });
      const text = d.choices && d.choices[0] && d.choices[0].message ? d.choices[0].message.content : '';
      return json(res, 200, {
        ok: true, text, model: d.model || route.model, requested, routedBy: route.by,
        mode: 'model', usage: d.usage || null
      });
    } catch (e) {
      return json(res, 502, { ok: false, error: String(e.message || e) });
    }
  }

  if (p === '/api/scrape' && req.method === 'POST') {
    const body = await readBody(req);
    const url = String((body && body.url) || '');
    if (!/^https?:\/\//i.test(url)) return json(res, 400, { ok: false, error: 'invalid url' });
    try {
      const got = await fetchHtmlSmart(url);
      return json(res, 200, { ok: true, html: got.html, url: got.url });
    } catch (e) {
      return json(res, 502, { ok: false, error: String(e.message || e) });
    }
  }

  // 把 HTML 转成可读文本，供 AI 提取规格 / 卖点
  function htmlToText(html) {
    return String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ').trim();
  }
  function parseJsonLoose(text) {
    const s = String(text || '').replace(/```(?:json)?/gi, '').trim();
    const m = s.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try { return JSON.parse(m[0]); } catch (e) { return null; }
  }

  // 统一的 AI 抓取：URL / 规格文本 -> 结构化品牌/型号/品类/参数/卖点
  if (p === '/api/ai-scrape' && req.method === 'POST') {
    const body = await readBody(req);
    const url = String((body && body.url) || '').trim();
    const rawText = String((body && body.text) || '').trim();
    const mode = body && body.mode === 'marketing' ? 'marketing' : 'specs';
    if (!/^https?:\/\//i.test(url) && !rawText) return json(res, 400, { ok: false, error: '请提供有效的 URL 或规格文本' });

    let pageText = rawText, pageTitle = '', pageImage = '', pageImages = [], fetchOk = !url, fetchError = '';
    if (url && /^https?:\/\//i.test(url)) {
      try {
        const got = await fetchHtmlSmart(url);
        const html = got.html;
        fetchOk = true;
        const tm = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        pageTitle = tm ? htmlToText(tm[1]).slice(0, 160) : '';
        pageImages = extractPageImages(html, got.url);
        pageImage = pageImages.length ? pageImages[0].src : '';
        pageText = [rawText, pageTitle, htmlToText(html)].filter(Boolean).join(' | ');
      } catch (e) {
        fetchError = String(e.message || e);
        pageText = [rawText, pageTitle].filter(Boolean).join(' | ');
      }
    }
    if (!KEY) return json(res, 500, { ok: false, error: 'DEEPSEEK_API_KEY 未配置', fetchOk, fetchError });

    const clipped = pageText.slice(0, 12000);
    const prompt = mode === 'marketing' ? [
      '你是资深产品营销与竞争分析专家（参考 competitor-analysis + value-proposition + positioning-ideas 框架）。',
      '只依据给定宣传页文本分析，不要编造未出现的信息；只输出一个 JSON 对象，不要任何解释文字。',
      'JSON 字段：brand, model, category, title, params（对象）, sellingPoints（字符串数组，每条为宣传话术，≤60字）,',
      'scenarios（数组，每项 {scene:使用场景, claim:官方话术, evidence:对应功能或参数}）,',
      'features（数组，每项 {name:功能名, claim:宣传描述, benefit:用户价值}）,',
      'positioning（字符串，一句话概括官方定位与目标人群）,',
      'tone（字符串，宣传语气/关键词，如 4K/全彩/免布线/AI）,',
      'imageCaptions（数组，与卖点对应的图片说明文字，来自页面图片 alt/标题）',
      '来源网址：' + (url || '（无）'),
      '宣传页文本：' + (clipped || '（无正文）')
    ].filter(Boolean).join('\n') : [
      '你是产品规格提取助手。只依据给定网页文本提取，不要编造未出现的规格。',
      '只输出一个 JSON 对象，不要任何解释文字，字段：brand, model, category, params, sellingPoints, title。',
      'params 的键为中文参数名，值为规格文本；sellingPoints 为字符串数组。',
      url ? '来源网址：' + url : '',
      '网页/规格文本：' + (clipped || '（无正文，仅根据网址与标题推断品牌型号，params 可为空对象）')
    ].filter(Boolean).join('\n');
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 50000);
      let r;
      try {
        r = await fetch(BASE + '/chat/completions', {
          method: 'POST', signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY },
          body: JSON.stringify({ model: MODEL, messages: [{ role: 'user', content: prompt }], temperature: 0.1, stream: false })
        });
      } finally { clearTimeout(timer); }
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return json(res, 502, { ok: false, error: (d.error && d.error.message) || ('DeepSeek HTTP ' + r.status), fetchOk, fetchError });
      const text = d.choices && d.choices[0] && d.choices[0].message ? d.choices[0].message.content : '';
      const obj = parseJsonLoose(text) || {};
      const params = {};
      if (obj.params && typeof obj.params === 'object') {
        Object.entries(obj.params).forEach(([k, v]) => {
          const val = String(v == null ? '' : v).trim();
          if (k && val && val !== '-') params[String(k).trim()] = val;
        });
      }
      return json(res, 200, {
        ok: true, fetchOk, fetchError, model: d.model || MODEL, mode: 'model',
        data: {
          brand: String(obj.brand || '').trim(),
          model: String(obj.model || '').trim(),
          category: String(obj.category || '').trim(),
          params,
          sellingPoints: Array.isArray(obj.sellingPoints) ? obj.sellingPoints.map(x => String(x || '').trim()).filter(Boolean).slice(0, 20) : [],
          title: String(obj.title || pageTitle || '').trim(),
          image: pageImage,
          images: pageImages,
          scenarios: Array.isArray(obj.scenarios) ? obj.scenarios.slice(0, 10) : [],
          features: Array.isArray(obj.features) ? obj.features.slice(0, 15) : [],
          positioning: String(obj.positioning || '').trim(),
          tone: String(obj.tone || '').trim(),
          imageCaptions: Array.isArray(obj.imageCaptions) ? obj.imageCaptions.slice(0, 10) : [],
          url,
          textLength: clipped.length
        }
      });
    } catch (e) {
      return json(res, 502, { ok: false, error: String(e.message || e), fetchOk, fetchError });
    }
  }

  if (p.startsWith('/api/')) return json(res, 404, { ok: false, error: 'not found' });
  return serveStatic(req, res, p);
});

server.listen(PORT, '0.0.0.0', async () => {
  console.log('IMOU-Compass site + API on http://0.0.0.0:' + PORT);
  console.log('SQLite: ' + DB_PATH);
  console.log('Default model: ' + MODEL + ' | Pro: ' + PRO_MODEL + ' | 按需自动路由: 开启');
  console.log('Data counts: ' + JSON.stringify({
    products: getKV('products', []).length,
    projects: getKV('projects', []).length,
    templates: getKV('templates', []).length
  }));
  if (!KEY) {
    console.log('DEEPSEEK_API_KEY 未配置，AI 分析将不可用（页面仍可正常使用）。');
    return;
  }
  try {
    const models = await listModels();
    console.log('Key 可用，当前账号可见模型：' + models.map(m => m.id).join(', '));
    const hit = models.find(m => m.id === MODEL);
    console.log(hit ? ('已确认可调用：' + hit.id + ' / ' + hit.name) : ('警告：未看到 ' + MODEL + '，请检查账号或模型名'));
  } catch (e) {
    console.log('模型列表校验失败：' + (e.message || e));
  }
});
