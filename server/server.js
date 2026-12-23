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
  if (deduped.length !== dbProducts.length || missing.length) {
    setKV('products', deduped);
    console.log('Reconciled products: ' + dbProducts.length + ' -> ' + deduped.length + ' (added ' + missing.length + ')');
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
  const explicit = new Set([MODEL, 'deepseek-v4-flash', PRO_MODEL]);
  if (explicit.has(requested) && requested !== MODEL) return { model: requested, by: 'manual' };
  const q = String(body.question || '');
  const ctx = body.context || {};
  const bigContext = (ctx.products || []).length >= 8 || (ctx.fields || []).length >= 20;
  const deepQuestion = DEEP_ANALYSIS_RE.test(q) || q.length > 60;
  if (bigContext || deepQuestion) return { model: PRO_MODEL, by: bigContext ? 'large-context' : 'deep-question' };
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
    const prompt = [
      '你是 CompBench 的产品参数分析助手。只基于给定数据回答，不要编造未收录的规格。',
      '问题：' + (body.question || '请分析这些产品'),
      '对比数据：' + JSON.stringify(body.context || {})
    ].join('\n');
    try {
      const r = await fetch(BASE + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY },
        body: JSON.stringify({ model: route.model, messages: [{ role: 'user', content: prompt }], temperature: 0.2, stream: false })
      });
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
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 20000);
      const r = await fetch(url, {
        signal: ctrl.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9,zh-CN;q=0.8'
        },
        redirect: 'follow'
      });
      clearTimeout(timer);
      const html = await r.text();
      if (!r.ok) return json(res, 502, { ok: false, error: 'HTTP ' + r.status });
      return json(res, 200, { ok: true, html, url: r.url || url });
    } catch (e) {
      return json(res, 502, { ok: false, error: String(e.message || e) });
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
