importScripts('shared.js');
const QY = globalThis.QY;
const CACHE_LIMIT = 4000;
const GOOGLE_CONCURRENCY = 6;
const cache = new Map();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let googleCooldownUntil = 0;
let googleBackoffMs = 0;
const diagnostics = {
google: { requests: 0, retries: 0, fallback: 0, rateLimited: 0, errors: 0, totalMs: 0, maxMs: 0 },
llm: { requests: 0, batches: 0, items: 0, systemChars: 0, inputChars: 0, errors: 0 }
};
function resetDiagnostics() {
diagnostics.google = { requests: 0, retries: 0, fallback: 0, rateLimited: 0, errors: 0, totalMs: 0, maxMs: 0 };
diagnostics.llm = { requests: 0, batches: 0, items: 0, systemChars: 0, inputChars: 0, errors: 0 };
}
function recordGoogleTime(ms) {
diagnostics.google.totalMs += ms;
if (ms > diagnostics.google.maxMs) diagnostics.google.maxMs = ms;
}
async function waitGoogleCooldown() {
const left = googleCooldownUntil - Date.now();
if (left > 0) await sleep(left);
}
function noteGoogleRateLimit() {
diagnostics.google.rateLimited += 1;
googleBackoffMs = googleBackoffMs ? Math.min(6000, googleBackoffMs * 2) : 900;
googleCooldownUntil = Math.max(googleCooldownUntil, Date.now() + googleBackoffMs);
}
function noteGoogleSuccess() {
if (Date.now() >= googleCooldownUntil) googleBackoffMs = 0;
}
class EngineError extends Error {
constructor(status, message) {
super(message);
this.status = status || 0;
}
}
function cacheKey(engine, targetLang, glossary, text) {
return [engine, targetLang, glossary || '', text].join('\u0001');
}
function cacheGet(key) {
if (!cache.has(key)) return '';
const value = cache.get(key);
cache.delete(key);
cache.set(key, value);
return value;
}
function cacheSet(key, value) {
if (cache.has(key)) cache.delete(key);
cache.set(key, value);
if (cache.size > CACHE_LIMIT) {
const oldest = cache.keys().next().value;
cache.delete(oldest);
}
}
function httpError(service, status) {
if (status === 429) return new EngineError(status, service + ' 请求过于频繁，请稍后再试（429）');
if (status === 401 || status === 403) return new EngineError(status, service + ' 鉴权失败或无权访问（' + status + '）');
if (status === 456) return new EngineError(status, service + ' 当月额度已用完（456）');
if (status >= 500) return new EngineError(status, service + ' 暂时不可用（' + status + '）');
return new EngineError(status, service + ' 返回错误（' + status + '）');
}
async function fetchWithTimeout(url, options, timeout) {
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), timeout || 15000);
try {
return await fetch(url, Object.assign({ credentials: 'omit', cache: 'no-store' }, options || {}, { signal: controller.signal }));
} finally {
clearTimeout(timer);
}
}
function parseGlossary(raw) {
const pairs = [];
String(raw || '').split(/\r?\n/).forEach((line) => {
const trimmed = line.trim();
if (!trimmed || trimmed.startsWith('#')) return;
const m = trimmed.match(/^(.+?)\s*(?:=>|=|→)\s*(.+)$/);
if (!m) return;
const from = m[1].trim();
const to = m[2].trim();
if (from && to && from !== to) pairs.push({ from, to });
});
return pairs;
}
function applyGlossary(text, pairs) {
if (!pairs.length) return text;
let out = text;
for (const pair of pairs) {
const escaped = pair.from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const left = /^[A-Za-z0-9]/.test(pair.from) ? '\\b' : '';
const right = /[A-Za-z0-9]$/.test(pair.from) ? '\\b' : '';
if (!left && !right) continue;
try {
out = out.replace(new RegExp(left + escaped + right, 'gi'), pair.to);
} catch (e) {
}
}
return out;
}
function makeBatches(texts, maxChars, maxItems) {
const batches = [];
let current = [];
let currentLen = 0;
for (let i = 0; i < texts.length; i += 1) {
const len = texts[i].length + 1;
if (current.length && (currentLen + len > maxChars || current.length >= maxItems)) {
batches.push(current);
current = [];
currentLen = 0;
}
current.push(i);
currentLen += len;
}
if (current.length) batches.push(current);
return batches;
}
async function runPool(items, limit, worker) {
let next = 0;
const runners = [];
const count = Math.min(limit, items.length);
for (let i = 0; i < count; i += 1) {
runners.push((async () => {
while (next < items.length) {
const index = next;
next += 1;
await worker(items[index], index);
}
})());
}
await Promise.all(runners);
}
async function googleAt(text, tl) {
const url = 'https://translate.googleapis.com/translate_a/single?client=at&sl=auto&tl=' + encodeURIComponent(tl) + '&dt=t&q=' + encodeURIComponent(text);
let res;
try {
res = await fetchWithTimeout(url, {}, 15000);
} catch (e) {
throw new EngineError(0, 'Google 翻译网络请求失败，请检查网络后重试');
}
if (!res.ok) throw httpError('Google 翻译', res.status);
let data;
try {
data = await res.json();
} catch (e) {
throw new EngineError(0, 'Google 翻译返回了无法解析的数据');
}
const segments = Array.isArray(data) && Array.isArray(data[0]) ? data[0] : [];
return segments.map((seg) => (seg && seg[0]) || '').join('');
}
async function clients5At(text, tl) {
const url = 'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=' + encodeURIComponent(tl) + '&q=' + encodeURIComponent(text);
let res;
try {
res = await fetchWithTimeout(url, {}, 15000);
} catch (e) {
throw new EngineError(0, 'Google 翻译备用通道网络请求失败');
}
if (!res.ok) throw httpError('Google 翻译', res.status);
let data;
try {
data = await res.json();
} catch (e) {
throw new EngineError(0, 'Google 翻译备用通道返回异常数据');
}
const first = Array.isArray(data) ? data[0] : null;
if (typeof first === 'string') return first;
if (Array.isArray(first)) {
if (first.length && Array.isArray(first[0])) return first.map((item) => (item && item[0]) || '').join('');
return String(first[0] || '');
}
return '';
}
async function translateSingleGoogle(text, tl) {
let lastError = null;
for (let attempt = 0; attempt < 2; attempt += 1) {
await waitGoogleCooldown();
const started = Date.now();
diagnostics.google.requests += 1;
try {
const out = await clients5At(text, tl);
recordGoogleTime(Date.now() - started);
const one = QY.normalizeSpace(out);
if (one) {
noteGoogleSuccess();
return one;
}
lastError = new EngineError(0, 'Google 翻译返回空结果');
} catch (e) {
recordGoogleTime(Date.now() - started);
lastError = e;
if (e && e.status === 429) noteGoogleRateLimit();
}
if (attempt === 0) {
diagnostics.google.retries += 1;
await sleep(220);
}
}
await waitGoogleCooldown();
const fallbackStart = Date.now();
diagnostics.google.requests += 1;
diagnostics.google.fallback += 1;
try {
const out = await googleAt(text, tl);
recordGoogleTime(Date.now() - fallbackStart);
const one = QY.normalizeSpace(out);
if (one) {
noteGoogleSuccess();
return one;
}
lastError = new EngineError(0, 'Google 备用接口返回空结果');
} catch (e) {
recordGoogleTime(Date.now() - fallbackStart);
if (e && e.status === 429) noteGoogleRateLimit();
lastError = e;
}
diagnostics.google.errors += 1;
throw lastError || new EngineError(0, 'Google 翻译没有返回结果');
}
async function translateGoogle(texts, targetLang, glossaryText) {
const tl = targetLang === 'zh-TW' ? 'zh-TW' : 'zh-CN';
const results = new Array(texts.length).fill('');
const pending = [];
texts.forEach((text, index) => {
const key = cacheKey('google', tl, glossaryText, text);
const hit = cacheGet(key);
if (hit) results[index] = hit;
else pending.push(index);
});
if (!pending.length) return results;
await runPool(pending, GOOGLE_CONCURRENCY, async (index) => {
const source = texts[index];
const value = await translateSingleGoogle(source.replace(/\s*\n\s*/g, ' ').trim(), tl);
results[index] = value;
cacheSet(cacheKey('google', tl, glossaryText, source), value);
});
return results;
}
async function translateDeepL(texts, targetLang, settings) {
const key = String(settings.deeplApiKey || '').trim();
if (!key) throw new EngineError(0, '请先在设置中填写 DeepL API Key');
const host = settings.deeplPlan === 'pro' ? 'https://api.deepl.com' : 'https://api-free.deepl.com';
const target = targetLang === 'zh-TW' ? 'ZH-HANT' : 'ZH-HANS';
const results = new Array(texts.length).fill('');
const groups = makeBatches(texts, 12000, 20);
await runPool(groups, 2, async (group) => {
const body = new URLSearchParams();
group.forEach((index) => body.append('text', texts[index]));
body.append('target_lang', target);
let res;
try {
res = await fetchWithTimeout(host + '/v2/translate', {
method: 'POST',
headers: {
'Authorization': 'DeepL-Auth-Key ' + key,
'Content-Type': 'application/x-www-form-urlencoded'
},
body: body.toString()
}, 25000);
} catch (e) {
throw new EngineError(0, 'DeepL 网络请求失败，请检查网络后重试');
}
if (!res.ok) throw httpError('DeepL', res.status);
const data = await res.json();
const translations = Array.isArray(data.translations) ? data.translations : [];
group.forEach((index, k) => {
results[index] = QY.normalizeSpace((translations[k] && translations[k].text) || '');
});
});
return results;
}
function parseJsonArray(content) {
let text = String(content || '').trim();
text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
const start = text.indexOf('[');
const end = text.lastIndexOf(']');
if (start < 0 || end <= start) return null;
try {
const parsed = JSON.parse(text.slice(start, end + 1));
return Array.isArray(parsed) ? parsed : null;
} catch (e) {
return null;
}
}
function parseLlmItems(content, count) {
const parsed = parseJsonArray(content);
if (!parsed || parsed.length !== count) return null;
const out = new Array(count).fill('');
const seen = new Set();
for (const item of parsed) {
if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
const id = Number(item.id);
const text = typeof item.text === 'string' ? item.text : '';
if (!Number.isInteger(id) || id < 0 || id >= count || seen.has(id) || !text.trim()) return null;
seen.add(id);
out[id] = text;
}
return seen.size === count ? out : null;
}
async function translateLlm(texts, targetLang, settings) {
const baseUrl = String(settings.llmBaseUrl || '').trim().replace(/\/+$/, '');
const apiKey = String(settings.llmApiKey || '').trim();
const model = String(settings.llmModel || '').trim();
if (!baseUrl) throw new EngineError(0, '请先在设置中填写 AI 接口地址');
if (!model) throw new EngineError(0, '请先在设置中填写模型名称');
const langName = targetLang === 'zh-TW' ? '繁体中文（繁體中文）' : '简体中文';
const system = '你是一名专业翻译。用户输入是 JSON 数组，每项形如 {"id":0,"text":"..."}。把每项的 text 准确、自然地翻译成' + langName + '。要求：逐项翻译；只输出 JSON 数组，每项形如 {"id":0,"text":"译文"}；id 必须与输入一一对应，顺序不限，不得重复、缺失或新增；保留占位符（如 [[QY0]]）、代码、URL、邮箱原样；不要输出解释或代码块标记。';
const results = new Array(texts.length).fill('');
const groups = makeBatches(texts, 1800, 12);
diagnostics.llm.batches += groups.length;
await runPool(groups, 2, async (group) => {
const input = group.map((index, id) => ({ id, text: texts[index] }));
const inputJson = JSON.stringify(input);
const headers = { 'Content-Type': 'application/json' };
if (apiKey) headers['Authorization'] = 'Bearer ' + apiKey;
diagnostics.llm.requests += 1;
diagnostics.llm.items += group.length;
diagnostics.llm.systemChars += system.length;
diagnostics.llm.inputChars += inputJson.length;
let res;
try {
res = await fetchWithTimeout(baseUrl + '/chat/completions', {
method: 'POST',
headers,
body: JSON.stringify({
model,
temperature: 0,
messages: [
{ role: 'system', content: system },
{ role: 'user', content: inputJson }
]
})
}, 45000);
} catch (e) {
diagnostics.llm.errors += 1;
throw new EngineError(0, 'AI 接口网络请求失败，请检查接口地址与网络');
}
if (!res.ok) {
diagnostics.llm.errors += 1;
throw httpError('AI 模型', res.status);
}
let data;
try {
data = await res.json();
} catch (e) {
diagnostics.llm.errors += 1;
throw new EngineError(0, 'AI 接口返回了无法解析的数据');
}
const content = data && data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content : '';
const parsed = parseLlmItems(content, group.length);
if (!parsed) {
diagnostics.llm.errors += 1;
throw new EngineError(0, 'AI 模型返回格式不符合数组要求，请更换模型或重试');
}
group.forEach((index, k) => {
results[index] = QY.normalizeSpace(parsed[k]);
});
});
return results;
}
async function translateTexts(rawTexts, settings) {
const texts = (Array.isArray(rawTexts) ? rawTexts : []).map((t) => QY.normalizeSpace(t));
if (!texts.length) return { results: [], engine: settings.engine || 'google' };
const glossaryText = settings.engine === 'google' ? String(settings.glossary || '') : '';
const pairs = settings.engine === 'google' ? parseGlossary(glossaryText) : [];
const prepared = texts.map((text) => (pairs.length ? applyGlossary(text, pairs) : text));
let results;
if (settings.engine === 'deepl') {
results = await translateDeepL(prepared, settings.targetLang, settings);
} else if (settings.engine === 'llm') {
results = await translateLlm(prepared, settings.targetLang, settings);
} else {
results = await translateGoogle(prepared, settings.targetLang, glossaryText);
}
return { results, engine: settings.engine || 'google' };
}
async function handleTranslateMessage(msg) {
const stored = await QY.getSettings();
const override = msg.settingsOverride && typeof msg.settingsOverride === 'object' ? msg.settingsOverride : null;
const settings = override ? Object.assign({}, stored, override) : stored;
if (msg.targetLang) settings.targetLang = msg.targetLang;
try {
const out = await translateTexts(msg.texts, settings);
return { ok: true, results: out.results, engine: out.engine };
} catch (err) {
return { ok: false, error: (err && err.message) || '翻译失败，请稍后重试', code: (err && err.status) || 0 };
}
}
function setBadge(tabId, text) {
if (!tabId) return;
try {
chrome.action.setBadgeText({ tabId, text: text || '' });
if (text) {
chrome.action.setBadgeBackgroundColor({ tabId, color: '#18181b' });
if (chrome.action.setBadgeTextColor) chrome.action.setBadgeTextColor({ tabId, color: '#ffffff' });
}
} catch (e) {
}
}
function sendTabMessage(tabId, message) {
return new Promise((resolve, reject) => {
chrome.tabs.sendMessage(tabId, message, (resp) => {
const err = chrome.runtime.lastError;
if (err) reject(new Error(err.message));
else resolve(resp);
});
});
}
async function ensureAndSend(tabId, message) {
try {
return await sendTabMessage(tabId, message);
} catch (e) {
await chrome.scripting.executeScript({ target: { tabId }, files: ['src/shared.js', 'src/content.js'] });
await sleep(80);
return await sendTabMessage(tabId, message);
}
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
if (!msg || !msg.type) return false;
if (msg.type === 'QY_TRANSLATE') {
handleTranslateMessage(msg).then(sendResponse).catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
return true;
}
if (msg.type === 'QY_BADGE') {
if (sender && sender.tab && sender.tab.id) setBadge(sender.tab.id, msg.text || '');
return false;
}
if (msg.type === 'QY_DIAGNOSTICS') {
if (msg.reset) resetDiagnostics();
sendResponse({
ok: true,
diagnostics: JSON.parse(JSON.stringify(diagnostics)),
cooldownMs: Math.max(0, googleCooldownUntil - Date.now())
});
return false;
}
return false;
});
chrome.commands.onCommand.addListener(async (command, tab) => {
if (command !== 'toggle-page-translate') return;
let target = tab;
if (!target) {
const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
target = tabs[0];
}
if (!target || !target.id) return;
try {
await ensureAndSend(target.id, { type: 'QY_TOGGLE' });
} catch (e) {
}
});
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
if (changeInfo.status === 'loading') setBadge(tabId, '');
});
