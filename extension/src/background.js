importScripts('shared.js');
const QY = globalThis.QY;
const CACHE_LIMIT = 4000;
const PERSIST_CACHE_KEY = '_qyPersistCacheV2';
const PERSIST_CACHE_LIMIT = 500;
const PERSIST_DEBOUNCE_MS = 3000;
const GOOGLE_CONCURRENCY = 6;
const cache = new Map();
const persistCache = new Map();
let persistLoaded = false;
let persistTimer = null;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let googleCooldownUntil = 0;
let googleBackoffMs = 0;
const SCENE_PROMPTS = {
general: '你是一名专业翻译。请准确、自然、流畅地翻译，忠实保留原意与语气。',
academic: '你是一名学术论文与科技文献专业翻译。用词严谨规范，严格保留公式、代码、引用编号与专业缩写原样，不随意意译或省略限定条件。',
tech: '你是一名资深软件工程与技术文档翻译。保留 API 名称、类名、命令、标识符与代码占位符原样，术语符合中文技术社区习惯。',
product: '你是一名科技产品官网与品牌文案翻译。译文简洁有力、自然地道，符合中文产品发布与 UI 交互表达，保留品牌名与核心特性专有名词，避免生硬直译。',
esports: '你是一名体育与电竞比赛赛事专业翻译。译文贴合中文赛事解说与战报表达习惯，准确使用赛制、战绩比分、战术术语及战队/选手规范译名。',
social: '你是一名社交媒体与专栏文章翻译。准确传达作者观点、情绪节奏与网感表达，语言自然鲜活，避免公文腔与生硬机翻。',
dialogue: '你是一名社区评论与对话交流翻译。还原真实讨论、吐槽、反问与回复的口语语气，简练自然，贴合论坛与即时交流语境。',
live: '你是一名视频与直播实时字幕翻译。译文简明自然、贴合口语表达，保留专有名词与文化梗的准确含义。'
};
const diagnostics = {
google: { requests: 0, retries: 0, fallback: 0, rateLimited: 0, errors: 0, totalMs: 0, maxMs: 0 },
llm: { requests: 0, batches: 0, items: 0, systemChars: 0, inputChars: 0, errors: 0, glossaryRetries: 0, lastBaseUrl: '', lastModel: '', lastScene: '' },
vision: { requests: 0, errors: 0, lastModel: '' },
asr: { requests: 0, errors: 0, filteredHallucinations: 0 }
};
function resetDiagnostics() {
diagnostics.google = { requests: 0, retries: 0, fallback: 0, rateLimited: 0, errors: 0, totalMs: 0, maxMs: 0 };
diagnostics.llm = { requests: 0, batches: 0, items: 0, systemChars: 0, inputChars: 0, errors: 0, glossaryRetries: 0, lastBaseUrl: '', lastModel: '', lastScene: '' };
diagnostics.vision = { requests: 0, errors: 0, lastModel: '' };
diagnostics.asr = { requests: 0, errors: 0, filteredHallucinations: 0 };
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
function ensurePersistLoaded() {
if (persistLoaded) return Promise.resolve();
return new Promise((resolve) => {
try {
chrome.storage.local.get(PERSIST_CACHE_KEY, (items) => {
persistLoaded = true;
const list = items && Array.isArray(items[PERSIST_CACHE_KEY]) ? items[PERSIST_CACHE_KEY] : [];
for (const entry of list) {
if (Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'string') {
persistCache.set(entry[0], entry[1]);
}
}
resolve();
});
} catch (e) {
persistLoaded = true;
resolve();
}
});
}
function schedulePersistFlush() {
if (persistTimer) return;
persistTimer = setTimeout(() => {
persistTimer = null;
try {
const entries = Array.from(persistCache.entries()).slice(-PERSIST_CACHE_LIMIT);
chrome.storage.local.set({ [PERSIST_CACHE_KEY]: entries });
} catch (e) {
}
}, PERSIST_DEBOUNCE_MS);
}
function quickHash(str) {
const s = String(str || '');
let h = 2166136261;
for (let i = 0; i < s.length; i += 1) {
h ^= s.charCodeAt(i);
h = Math.imul(h, 16777619);
}
return (h >>> 0).toString(36);
}
function contextFingerprint(pageContext) {
if (!pageContext || typeof pageContext !== 'object') return '';
const title = QY.normalizeSpace(pageContext.title || '').slice(0, 120);
const heading = QY.normalizeSpace(pageContext.heading || '').slice(0, 120);
if (!title && !heading) return '';
return quickHash(title + '\u0002' + heading);
}
function buildCacheKey(settings, glossarySig, contextSig, text) {
const engine = settings.engine || 'google';
const baseUrl = engine === 'llm' ? String(settings.llmBaseUrl || '').trim().replace(/\/+$/, '') : (engine === 'deepl' ? (settings.deeplPlan || 'free') : '');
const modelId = engine === 'llm' ? String(settings.llmModel || '').trim() : '';
const tl = settings.targetLang === 'zh-TW' ? 'zh-TW' : 'zh-CN';
const scene = engine === 'llm' ? (settings.scene || 'general') : '';
return [engine, baseUrl, modelId, tl, scene, glossarySig || '', contextSig || '', text].join('\u0001');
}
function cacheGet(key) {
if (cache.has(key)) {
const value = cache.get(key);
cache.delete(key);
cache.set(key, value);
return value;
}
if (persistCache.has(key)) {
const value = persistCache.get(key);
persistCache.delete(key);
persistCache.set(key, value);
cache.set(key, value);
return value;
}
return '';
}
function cacheSet(key, value, rawText) {
if (!value) return;
if (cache.has(key)) cache.delete(key);
cache.set(key, value);
if (cache.size > CACHE_LIMIT) {
const oldest = cache.keys().next().value;
cache.delete(oldest);
}
if (String(rawText || '').length <= 400) {
if (persistCache.has(key)) persistCache.delete(key);
persistCache.set(key, value);
while (persistCache.size > PERSIST_CACHE_LIMIT) {
const oldest = persistCache.keys().next().value;
persistCache.delete(oldest);
}
schedulePersistFlush();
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
function buildTermRegex(term) {
const escaped = QY.escapeRegExp(term);
const left = /^[A-Za-z0-9]/.test(term) ? '\\b' : '';
const right = /[A-Za-z0-9]$/.test(term) ? '\\b' : '';
return new RegExp(left + escaped + right, 'gi');
}
function matchGlossaryPairs(text, pairs) {
if (!text || !pairs.length) return [];
const matched = [];
for (const pair of pairs) {
try {
if (buildTermRegex(pair.from).test(text)) matched.push(pair);
} catch (e) {
}
}
return matched;
}
function protectGlossary(text, pairs) {
if (!text || !pairs.length) return { masked: text, tokens: [] };
const sorted = pairs.slice().sort((a, b) => b.from.length - a.from.length);
const tokens = [];
let masked = text;
for (const pair of sorted) {
try {
const re = buildTermRegex(pair.from);
if (!re.test(masked)) continue;
re.lastIndex = 0;
masked = masked.replace(re, () => {
const idx = tokens.length;
tokens.push(pair.to);
return '[[QYT' + idx + ']]';
});
} catch (e) {
}
}
return { masked, tokens };
}
function restoreGlossary(text, tokens) {
if (!tokens || !tokens.length) return text;
let out = String(text || '');
tokens.forEach((to, i) => {
const re = new RegExp('\\[\\[\\s*QYT' + i + '\\s*\\]\\]', 'gi');
out = out.replace(re, () => to);
});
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
function resolveTargetLang(code) {
const v = String(code || 'zh-CN');
if (v === 'zh-TW' || v === 'en' || v === 'ja' || v === 'ko') return v;
return 'zh-CN';
}
function deeplTargetLang(code) {
const v = resolveTargetLang(code);
if (v === 'zh-TW') return 'ZH-HANT';
if (v === 'en') return 'EN-US';
if (v === 'ja') return 'JA';
if (v === 'ko') return 'KO';
return 'ZH-HANS';
}
function llmTargetLangName(code) {
const v = resolveTargetLang(code);
if (v === 'zh-TW') return '繁体中文（繁體中文）';
if (v === 'en') return '自然地道的英文（English）';
if (v === 'ja') return '自然地道的日文（日本語）';
if (v === 'ko') return '自然地道的韩文（한국어）';
return '简体中文';
}
async function translateGoogle(texts, settings, pairs) {
const tl = resolveTargetLang(settings.targetLang);
const results = new Array(texts.length).fill('');
await runPool(texts.map((_, i) => i), GOOGLE_CONCURRENCY, async (index) => {
const source = texts[index];
const prot = protectGlossary(source, pairs);
const raw = await translateSingleGoogle(prot.masked.replace(/\s*\n\s*/g, ' ').trim(), tl);
results[index] = QY.normalizeSpace(restoreGlossary(raw, prot.tokens));
});
return results;
}
async function translateDeepL(texts, settings, pairs) {
const key = String(settings.deeplApiKey || '').trim();
if (!key) throw new EngineError(0, '请先在设置中填写 DeepL API Key');
const host = settings.deeplPlan === 'pro' ? 'https://api.deepl.com' : 'https://api-free.deepl.com';
const target = deeplTargetLang(settings.targetLang);
const protectedList = texts.map((t) => protectGlossary(t, pairs));
const results = new Array(texts.length).fill('');
const groups = makeBatches(protectedList.map((p) => p.masked), 12000, 20);
await runPool(groups, 2, async (group) => {
const body = new URLSearchParams();
group.forEach((index) => body.append('text', protectedList[index].masked));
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
const raw = (translations[k] && translations[k].text) || '';
results[index] = QY.normalizeSpace(restoreGlossary(raw, protectedList[index].tokens));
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
function parseJsonObject(content) {
let text = String(content || '').trim();
text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
const start = text.indexOf('{');
const end = text.lastIndexOf('}');
if (start < 0 || end <= start) return null;
try {
const parsed = JSON.parse(text.slice(start, end + 1));
return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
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
function buildLlmSystemPrompt(settings, batchPairs, pageContext) {
const langName = llmTargetLangName(settings.targetLang);
const sceneBase = SCENE_PROMPTS[settings.scene] || SCENE_PROMPTS.general;
let prompt = sceneBase + '用户输入是 JSON 数组，每项形如 {"id":0,"text":"..."}。把每项的 text 翻译成' + langName + '。要求：逐项翻译；只输出 JSON 数组，每项形如 {"id":0,"text":"译文"}；id 必须与输入一一对应，顺序不限，不得重复、缺失或新增；严格保留占位符（如 [[QY0]]、[[QYT0]]）、代码、公式、URL、邮箱原样；不要输出解释或代码块标记。';
if (pageContext && typeof pageContext === 'object') {
const title = QY.normalizeSpace(pageContext.title || '').slice(0, 120);
const heading = QY.normalizeSpace(pageContext.heading || '').slice(0, 120);
if (title || heading) {
prompt += '页面上下文（仅作语境参考，勿直接输出）：' + (title ? '标题=' + title : '') + (title && heading ? '；' : '') + (heading ? '章节=' + heading : '') + '。';
}
}
if (batchPairs && batchPairs.length) {
const list = batchPairs.slice(0, 30).map((p) => p.from + '=>' + p.to).join('；');
prompt += '术语表强约束（命中时译文必须严格采用指定译法）：' + list + '。';
}
return prompt;
}
async function callLlmChat(settings, system, userContent) {
const baseUrl = String(settings.llmBaseUrl || '').trim().replace(/\/+$/, '');
const apiKey = String(settings.llmApiKey || '').trim();
const model = String(settings.llmModel || '').trim();
if (!baseUrl) throw new EngineError(0, '请先在设置中填写 AI 接口地址');
if (!model) throw new EngineError(0, '请先在设置中填写模型名称');
const headers = { 'Content-Type': 'application/json' };
if (apiKey) headers['Authorization'] = 'Bearer ' + apiKey;
diagnostics.llm.requests += 1;
diagnostics.llm.systemChars += system.length;
diagnostics.llm.inputChars += userContent.length;
diagnostics.llm.lastBaseUrl = baseUrl;
diagnostics.llm.lastModel = model;
diagnostics.llm.lastScene = settings.scene || 'general';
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
{ role: 'user', content: userContent }
]
})
}, 45000);
} catch (e) {
diagnostics.llm.errors += 1;
throw new EngineError(0, 'AI 接口网络请求失败，请检查接口地址与网络');
}
if (!res.ok) {
diagnostics.llm.errors += 1;
if (res.status === 403 && /^https?:\/\/(127\.0\.0\.1|localhost):11434\b/i.test(baseUrl)) {
throw new EngineError(403, '本地 Ollama 拒绝跨域（403），请设置环境变量 OLLAMA_ORIGINS=chrome-extension://* 并重启 Ollama');
}
throw httpError('AI 模型', res.status);
}
let data;
try {
data = await res.json();
} catch (e) {
diagnostics.llm.errors += 1;
throw new EngineError(0, 'AI 接口返回了无法解析的数据');
}
return data && data.choices && data.choices[0] && data.choices[0].message ? String(data.choices[0].message.content || '') : '';
}
function missingGlossaryTerms(translated, itemPairs) {
if (!itemPairs || !itemPairs.length) return [];
const lower = String(translated || '').toLowerCase();
return itemPairs.filter((p) => !lower.includes(p.toLowerCase ? p.to.toLowerCase() : String(p.to || '').toLowerCase()));
}
async function translateLlm(texts, settings, pairs, pageContext) {
const results = new Array(texts.length).fill('');
const groups = makeBatches(texts, 1800, 12);
diagnostics.llm.batches += groups.length;
await runPool(groups, 2, async (group) => {
const seenFrom = new Set();
const batchPairs = [];
group.forEach((idx) => {
matchGlossaryPairs(texts[idx], pairs).forEach((p) => {
const k = p.from.toLowerCase();
if (!seenFrom.has(k)) {
seenFrom.add(k);
batchPairs.push(p);
}
});
});
const system = buildLlmSystemPrompt(settings, batchPairs, pageContext);
const input = group.map((index, id) => ({ id, text: texts[index] }));
const inputJson = JSON.stringify(input);
diagnostics.llm.items += group.length;
const content = await callLlmChat(settings, system, inputJson);
const parsed = parseLlmItems(content, group.length);
if (!parsed) {
diagnostics.llm.errors += 1;
throw new EngineError(0, 'AI 模型返回格式不符合数组要求，请更换模型或重试');
}
for (let k = 0; k < group.length; k += 1) {
const idx = group[k];
let out = QY.normalizeSpace(parsed[k]);
const itemPairs = matchGlossaryPairs(texts[idx], pairs);
const missed = missingGlossaryTerms(out, itemPairs);
if (missed.length) {
diagnostics.llm.glossaryRetries += 1;
try {
const retrySys = buildLlmSystemPrompt(settings, missed, pageContext) + '上次译文遗漏了术语约束，请修正并确保译文中包含全部指定译词。';
const retryContent = await callLlmChat(settings, retrySys, JSON.stringify([{ id: 0, text: texts[idx] }]));
const retryParsed = parseLlmItems(retryContent, 1);
if (retryParsed && retryParsed[0]) out = QY.normalizeSpace(retryParsed[0]);
} catch (e) {
}
}
results[idx] = out;
}
});
return results;
}
async function translateTexts(rawTexts, settings, pageContext) {
await ensurePersistLoaded();
const texts = (Array.isArray(rawTexts) ? rawTexts : []).map((t) => QY.normalizeSpace(t));
if (!texts.length) return { rawResults: [], results: [], engine: settings.engine || 'google' };
const pairs = QY.parseGlossary(settings.glossary || '');
const ctxSig = settings.engine === 'llm' ? contextFingerprint(pageContext) : '';
const rawResults = new Array(texts.length).fill('');
const pendingIdx = [];
const pendingKeys = [];
texts.forEach((text, idx) => {
const matched = matchGlossaryPairs(text, pairs);
const gSig = matched.length ? quickHash(matched.map((p) => p.from + '=' + p.to).join('|')) : '';
const key = buildCacheKey(settings, gSig, ctxSig, text);
const hit = cacheGet(key);
if (hit) {
rawResults[idx] = hit;
} else {
pendingIdx.push(idx);
pendingKeys.push(key);
}
});
if (pendingIdx.length) {
const pendingTexts = pendingIdx.map((idx) => texts[idx]);
let fetched;
if (settings.engine === 'deepl') {
fetched = await translateDeepL(pendingTexts, settings, pairs);
} else if (settings.engine === 'llm') {
fetched = await translateLlm(pendingTexts, settings, pairs, pageContext);
} else {
fetched = await translateGoogle(pendingTexts, settings, pairs);
}
pendingIdx.forEach((origIdx, k) => {
const val = QY.normalizeSpace(fetched[k] || '');
rawResults[origIdx] = val;
if (val) cacheSet(pendingKeys[k], val, texts[origIdx]);
});
}
const results = rawResults.map((r) => QY.applySensitiveFilter(r, settings));
return { rawResults, results, engine: settings.engine || 'google' };
}
async function handleTranslateMessage(msg) {
const stored = await QY.getSettings();
const override = msg.settingsOverride && typeof msg.settingsOverride === 'object' ? msg.settingsOverride : null;
const settings = QY.resolveEffectiveSettings(stored, msg.scene, override);
if (msg.targetLang) settings.targetLang = msg.targetLang;
try {
const out = await translateTexts(msg.texts, settings, msg.pageContext);
const resp = { ok: true, results: out.results, engine: out.engine };
if (msg.includeRaw) resp.rawResults = out.rawResults;
return resp;
} catch (err) {
return { ok: false, error: (err && err.message) || '翻译失败，请稍后重试', code: (err && err.status) || 0 };
}
}
async function handleSelectionMessage(msg) {
const stored = await QY.getSettings();
const override = msg.settingsOverride && typeof msg.settingsOverride === 'object' ? msg.settingsOverride : null;
const settings = QY.resolveEffectiveSettings(stored, msg.scene, override);
const text = QY.normalizeSpace(msg.text || '');
if (!text) return { ok: false, error: '未选中有效文本' };
const context = settings.selectionContext !== false ? QY.normalizeSpace(msg.context || '').slice(0, 400) : '';
const pairs = QY.parseGlossary(settings.glossary || '');
const matched = matchGlossaryPairs(text, pairs);
try {
if (settings.engine === 'llm' && (context || text.length <= 120)) {
await ensurePersistLoaded();
const langName = settings.targetLang === 'zh-TW' ? '繁体中文（繁體中文）' : '简体中文';
const sceneBase = SCENE_PROMPTS[settings.scene] || SCENE_PROMPTS.general;
let sys = sceneBase + '请结合上下文把用户选中的文本翻译成' + langName + '。尽量只输出 JSON 对象：{"translation":"精准译文","detail":"若为单词或专业术语，用1句话给出词性/语境释义，否则留空字符串"}。不要输出代码块标记。';
if (matched.length) {
sys += '术语表强约束：' + matched.map((p) => p.from + '=>' + p.to).join('；') + '。';
}
const userPayload = context && context !== text ? ('选中文本：' + text + '\n所在上下文：' + context) : ('选中文本：' + text);
const content = await callLlmChat(settings, sys, userPayload);
const obj = parseJsonObject(content);
let rawTrans = '';
let rawDetail = '';
if (obj && typeof obj.translation === 'string' && obj.translation.trim()) {
rawTrans = QY.normalizeSpace(obj.translation);
rawDetail = typeof obj.detail === 'string' ? QY.normalizeSpace(obj.detail) : '';
} else {
rawTrans = QY.normalizeSpace(content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, ''));
}
if (!rawTrans) throw new EngineError(0, 'AI 模型未返回有效译文');
return {
ok: true,
translation: QY.applySensitiveFilter(rawTrans, settings),
detail: QY.applySensitiveFilter(rawDetail, settings),
matchedTerms: matched,
engine: 'llm'
};
}
const out = await translateTexts([text], settings, msg.pageContext);
return {
ok: true,
translation: (out.results && out.results[0]) || '',
detail: '',
matchedTerms: matched,
engine: out.engine
};
} catch (err) {
return { ok: false, error: (err && err.message) || '翻译失败，请稍后重试', code: (err && err.status) || 0 };
}
}
async function handleGlossaryAdd(msg) {
const from = QY.normalizeSpace(msg.from || '');
const to = QY.normalizeSpace(msg.to || '');
if (!from || !to) return { ok: false, error: '原文与译文不能为空' };
if (from === to) return { ok: false, error: '原文与译文相同，无需添加' };
const stored = await QY.getSettings();
const lines = String(stored.glossary || '').split(/\r?\n/);
const fromLower = from.toLowerCase();
let conflictIdx = -1;
let existingTo = '';
for (let i = 0; i < lines.length; i += 1) {
const trimmed = lines[i].trim();
if (!trimmed || trimmed.startsWith('#')) continue;
const m = trimmed.match(/^(.+?)\s*(?:=>|=|→)\s*(.+)$/);
if (!m) continue;
const f = QY.normalizeSpace(m[1]);
const t = QY.normalizeSpace(m[2]);
if (f.toLowerCase() === fromLower) {
if (t === to) return { ok: true, status: 'exists', existingTo: t };
conflictIdx = i;
existingTo = t;
break;
}
}
if (conflictIdx >= 0 && !msg.force) {
return { ok: true, status: 'conflict', existingTo };
}
if (conflictIdx >= 0) {
lines[conflictIdx] = from + '=' + to;
} else {
const nonEmpty = lines.filter((l, idx) => idx < lines.length - 1 || l.trim() !== '');
nonEmpty.push(from + '=' + to);
lines.length = 0;
nonEmpty.forEach((l) => lines.push(l));
}
await QY.saveSettings({ glossary: lines.join('\n').trim() });
return { ok: true, status: conflictIdx >= 0 ? 'updated' : 'added' };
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
function checkDeterministicFidelity(source, translated, matchedTerms) {
const src = String(source || '');
const dst = String(translated || '');
const missingNumbers = [];
const numRe = /\b\d+(?:[.,]\d+)?%?\b/g;
const seenNum = new Set();
let m;
while ((m = numRe.exec(src)) !== null) {
const token = m[0];
if (seenNum.has(token)) continue;
seenNum.add(token);
if (!dst.includes(token)) missingNumbers.push(token);
}
const missingCitations = [];
const citeRe = /(?:\[\d+(?:\s*[,–-]\s*\d+)*\]|\b(?:Fig|Figure|Eq|Equation|Table|Sec|Section)\.?\s*\(?\d+\)?)/g;
const seenCite = new Set();
while ((m = citeRe.exec(src)) !== null) {
const token = m[0];
if (seenCite.has(token)) continue;
seenCite.add(token);
if (!dst.includes(token)) missingCitations.push(token);
}
const missingTerms = missingGlossaryTerms(dst, matchedTerms).map((p) => p.from + '→' + p.to);
return { missingNumbers, missingCitations, missingTerms };
}
async function handleRefineMessage(msg) {
const stored = await QY.getSettings();
const override = msg.settingsOverride && typeof msg.settingsOverride === 'object' ? msg.settingsOverride : null;
const settings = QY.resolveEffectiveSettings(stored, msg.scene, override);
const text = QY.normalizeSpace(msg.text || '');
if (!text) return { ok: false, error: '请输入需要翻译的内容' };
const pairs = QY.parseGlossary(settings.glossary || '');
const matched = matchGlossaryPairs(text, pairs);
try {
const out = await translateTexts([text], settings, msg.pageContext);
const initialRaw = (out.rawResults && out.rawResults[0]) || '';
let finalRaw = initialRaw;
let checks = checkDeterministicFidelity(text, initialRaw, matched);
let refined = false;
if (msg.refine && settings.engine === 'llm' && initialRaw) {
const langName = settings.targetLang === 'zh-TW' ? '繁体中文（繁體中文）' : '简体中文';
const issues = [];
if (checks.missingNumbers.length) issues.push('遗漏数字：' + checks.missingNumbers.join(', '));
if (checks.missingCitations.length) issues.push('遗漏引用：' + checks.missingCitations.join(', '));
if (checks.missingTerms.length) issues.push('遗漏术语：' + checks.missingTerms.join('；'));
const sys = (SCENE_PROMPTS[settings.scene] || SCENE_PROMPTS.general) + '请复核并润色以下' + langName + '初译，确保忠实原文、不漏译、数字/引用/术语 100% 准确。只输出最终译文纯文本，不要输出解释。';
const user = '原文：\n' + text + '\n\n初译：\n' + initialRaw + (issues.length ? '\n\n代码校验发现的问题：\n' + issues.join('\n') : '');
const reviewed = QY.normalizeSpace(await callLlmChat(settings, sys, user));
if (reviewed) {
finalRaw = reviewed;
refined = true;
checks = checkDeterministicFidelity(text, finalRaw, matched);
}
}
return {
ok: true,
translation: QY.applySensitiveFilter(finalRaw, settings),
initial: QY.applySensitiveFilter(initialRaw, settings),
checks,
refined,
engine: out.engine
};
} catch (err) {
return { ok: false, error: (err && err.message) || '精翻失败，请稍后重试', code: (err && err.status) || 0 };
}
}
let lastCaptureTs = 0;
function sanitizeVisionBbox(bbox) {
if (!Array.isArray(bbox) || bbox.length !== 4) return null;
const nums = bbox.map((v) => Math.round(Number(v)));
if (nums.some((n) => !Number.isFinite(n))) return null;
const x1 = Math.max(0, Math.min(1000, nums[0]));
const y1 = Math.max(0, Math.min(1000, nums[1]));
const x2 = Math.max(0, Math.min(1000, nums[2]));
const y2 = Math.max(0, Math.min(1000, nums[3]));
if (x2 <= x1 + 5 || y2 <= y1 + 5) return null;
const area = ((x2 - x1) * (y2 - y1)) / 1000000;
if (area < 0.001 || area > 0.95) return null;
return [x1, y1, x2, y2];
}
async function fetchImageAsDataUrl(url) {
if (String(url || '').startsWith('data:image/')) return url;
const res = await fetchWithTimeout(url, {}, 20000);
if (!res.ok) throw httpError('图片拉取', res.status);
const blob = await res.blob();
const buf = await blob.arrayBuffer();
const bytes = new Uint8Array(buf);
let binary = '';
const chunk = 0x8000;
for (let i = 0; i < bytes.length; i += chunk) {
binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
}
const mime = blob.type && blob.type.startsWith('image/') ? blob.type : 'image/png';
return 'data:' + mime + ';base64,' + btoa(binary);
}
async function handleVisionTranslate(msg) {
const stored = await QY.getSettings();
const override = msg.settingsOverride && typeof msg.settingsOverride === 'object' ? msg.settingsOverride : null;
const settings = QY.resolveEffectiveSettings(stored, msg.scene, override);
const rawVisionUrl = String(settings.visionBaseUrl || '').trim();
const rawVisionModel = String(settings.visionModel || '').trim();
const fallbackLocalOcr = !rawVisionModel;
const baseUrl = String(rawVisionUrl || (fallbackLocalOcr ? 'http://127.0.0.1:11434/v1' : settings.llmBaseUrl) || '').trim().replace(/\/+$/, '');
const apiKey = String(settings.visionApiKey || (fallbackLocalOcr ? '' : settings.llmApiKey) || '').trim();
const model = String(rawVisionModel || 'richardyoung/xiaomi-ocr-0').trim();
if (!baseUrl || !model) {
return { ok: false, error: '请先在设置页配置「图片视觉翻译」模型（支持 OpenAI 兼容视觉接口或本地 Ollama 视觉模型）', needConfig: true };
}
let dataUrl = msg.dataUrl || '';
if (!dataUrl && msg.srcUrl) {
try {
dataUrl = await fetchImageAsDataUrl(msg.srcUrl);
} catch (e) {
return { ok: false, error: '无法获取目标图片（可能需要授予该站点访问权限或改用框选截图）' };
}
}
if (!dataUrl) return { ok: false, error: '未提供有效图片数据' };
const ocrOnly = fallbackLocalOcr ? true : !!settings.visionOcrTwoStep;
const langName = llmTargetLangName(settings.targetLang);
const pairs = QY.parseGlossary(settings.glossary || '');
let sys = ocrOnly
? 'Extract all visible text from the image accurately, preserving natural paragraph line breaks. Output plain text only, without explanations or markdown fences.'
: (SCENE_PROMPTS[settings.scene] || SCENE_PROMPTS.general) + '请识别图片中的文字并翻译成' + langName + '。只输出 JSON 对象：{"summary":"整图核心内容简述（可选）","blocks":[{"src":"原文","dst":"译文","bbox":[x1,y1,x2,y2]}]}。其中 bbox 为 0 到 1000 的归一化整数坐标 [左上x,左上y,右下x,右下y]（若无法确定位置可省略 bbox）。不要输出代码块标记。';
if (!ocrOnly && pairs.length) {
sys += '术语表约束：' + pairs.slice(0, 25).map((p) => p.from + '=>' + p.to).join('；') + '。';
}
const headers = { 'Content-Type': 'application/json' };
if (apiKey) headers['Authorization'] = 'Bearer ' + apiKey;
diagnostics.vision.requests += 1;
diagnostics.vision.lastModel = model;
let res;
try {
res = await fetchWithTimeout(baseUrl + '/chat/completions', {
method: 'POST',
headers,
body: JSON.stringify({
model,
temperature: 0,
messages: [
{ role: 'system', content: sys },
{
role: 'user',
content: [
{ type: 'text', text: ocrOnly ? 'Extract all text in this image.' : '请识别并翻译图片中的全部文字。' },
{ type: 'image_url', image_url: { url: dataUrl } }
]
}
]
})
}, 60000);
} catch (e) {
diagnostics.vision.errors += 1;
if (/^https?:\/\/(127\.0\.0\.1|localhost):11434\b/i.test(baseUrl)) {
return { ok: false, error: '未连接到本地 Ollama（127.0.0.1:11434），请先双击运行 local-ai/一键启动轻译本地AI.bat' };
}
return { ok: false, error: '视觉模型请求失败，请检查接口地址与网络' };
}
if (!res.ok) {
diagnostics.vision.errors += 1;
if (res.status === 403 && /^https?:\/\/(127\.0\.0\.1|localhost):11434\b/i.test(baseUrl)) {
return { ok: false, error: '本地 Ollama 拒绝跨域（403），请设置环境变量 OLLAMA_ORIGINS=chrome-extension://* 并重启 Ollama' };
}
return { ok: false, error: httpError('视觉模型', res.status).message };
}
let data;
try {
data = await res.json();
} catch (e) {
diagnostics.vision.errors += 1;
return { ok: false, error: '视觉模型返回了无法解析的数据' };
}
const content = data && data.choices && data.choices[0] && data.choices[0].message ? String(data.choices[0].message.content || '') : '';
if (ocrOnly) {
const cleaned = content.replace(/^```[\w-]*\s*/i, '').replace(/\s*```$/i, '').trim();
const lines = cleaned.split(/\r?\n+/).map((s) => QY.normalizeSpace(s)).filter((s) => s && /\p{L}/u.test(s)).slice(0, 60);
if (!lines.length) return { ok: false, error: '未在图片中识别到可翻译的文字' };
try {
const tr = await translateTexts(lines, settings, null);
const blocks = lines.map((src, i) => ({
src,
dst: QY.applySensitiveFilter(QY.normalizeSpace((tr.results && tr.results[i]) || ''), settings),
bbox: null
})).filter((b) => b.src || b.dst);
return { ok: true, summary: '', blocks, model, overlayExperimental: false };
} catch (err) {
return { ok: false, error: (err && err.message) || 'OCR 文本翻译失败' };
}
}
const obj = parseJsonObject(content);
let summary = '';
let blocks = [];
if (obj && Array.isArray(obj.blocks)) {
summary = QY.applySensitiveFilter(QY.normalizeSpace(obj.summary || ''), settings);
blocks = obj.blocks.map((b) => {
if (!b || typeof b !== 'object') return null;
const src = QY.normalizeSpace(b.src || '');
const dst = QY.applySensitiveFilter(QY.normalizeSpace(b.dst || ''), settings);
if (!src && !dst) return null;
return { src, dst, bbox: sanitizeVisionBbox(b.bbox) };
}).filter(Boolean);
} else {
const fallback = QY.applySensitiveFilter(QY.normalizeSpace(content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '')), settings);
if (fallback) blocks = [{ src: '', dst: fallback, bbox: null }];
}
if (!blocks.length && !summary) return { ok: false, error: '未在图片中识别到可翻译的文字' };
return { ok: true, summary, blocks, model, overlayExperimental: !!settings.visionOverlayExperimental };
}
async function captureVisibleThrottled(windowId) {
const now = Date.now();
const wait = 550 - (now - lastCaptureTs);
if (wait > 0) await sleep(wait);
lastCaptureTs = Date.now();
return new Promise((resolve, reject) => {
chrome.tabs.captureVisibleTab(windowId, { format: 'png' }, (dataUrl) => {
const err = chrome.runtime.lastError;
if (err || !dataUrl) reject(new Error((err && err.message) || '截屏失败'));
else resolve(dataUrl);
});
});
}
async function injectCropModule(tabId, actionPayload) {
try {
await chrome.scripting.executeScript({ target: { tabId }, files: ['src/shared.js', 'src/crop.js'] });
await sleep(50);
if (actionPayload) await sendTabMessage(tabId, actionPayload);
} catch (e) {
}
}
function setupContextMenus() {
try {
chrome.contextMenus.removeAll(() => {
chrome.contextMenus.create({ id: 'qy-translate-image', title: '轻译：翻译此图片', contexts: ['image'] });
chrome.contextMenus.create({ id: 'qy-crop-translate', title: '轻译：框选截图翻译', contexts: ['page', 'image', 'selection'] });
});
} catch (e) {
}
}
chrome.runtime.onInstalled.addListener(setupContextMenus);
chrome.runtime.onStartup.addListener(setupContextMenus);
if (chrome.contextMenus && chrome.contextMenus.onClicked) {
chrome.contextMenus.onClicked.addListener((info, tab) => {
if (!tab || !tab.id) return;
if (info.menuItemId === 'qy-crop-translate') {
injectCropModule(tab.id, { type: 'QY_CROP_START' });
} else if (info.menuItemId === 'qy-translate-image' && info.srcUrl) {
injectCropModule(tab.id, { type: 'QY_IMAGE_SRC_TRANSLATE', srcUrl: info.srcUrl });
}
});
}
const ASR_HALLUCINATION_RE = /^(thank you( for watching| very much)?|thanks for watching|please subscribe|subtitles? by .*|amara\.org|谢谢观看|感谢观看|请不吝点赞.*|字幕制作.*|\.+|\s*)$/i;
const liveHistoryByTab = new Map();
async function injectSubtitleModules(tabId) {
try {
await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', files: ['src/subtitle-main.js'] });
await chrome.scripting.executeScript({ target: { tabId }, files: ['src/shared.js', 'src/subtitle.js'] });
await sleep(60);
return await sendTabMessage(tabId, { type: 'QY_SUB_ACTIVATE' });
} catch (e) {
return { ok: false, error: '当前页面不支持注入字幕模块' };
}
}
async function ensureOffscreenDoc() {
if (!chrome.offscreen || !chrome.offscreen.createDocument) {
throw new EngineError(0, '当前浏览器版本不支持离屏音频采集');
}
if (chrome.runtime.getContexts) {
const existing = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
if (existing && existing.length) return;
}
await chrome.offscreen.createDocument({
url: 'src/offscreen.html',
reasons: ['USER_MEDIA'],
justification: 'Capture tab audio with AudioWorklet for live bilingual subtitles'
});
}
async function handleLiveSubStart(tabId) {
const stored = await QY.getSettings();
const asrBase = String(stored.asrBaseUrl || 'http://127.0.0.1:8080/v1').trim().replace(/\/+$/, '');
if (!asrBase) {
return { ok: false, error: '请先在设置页填写「音视频生肉同传（ASR）」接口地址（如 OpenAI Whisper 或本地 faster-whisper）' };
}
const hasPerm = await new Promise((r) => chrome.permissions.contains({ permissions: ['tabCapture', 'offscreen'] }, r));
if (!hasPerm) {
const granted = await new Promise((r) => chrome.permissions.request({ permissions: ['tabCapture', 'offscreen'] }, r));
if (!granted) return { ok: false, error: '未授予标签页音频采集权限，已取消生肉同传' };
}
if (!chrome.tabCapture || !chrome.tabCapture.getMediaStreamId) {
return { ok: false, error: '当前浏览器不支持 tabCapture.getMediaStreamId' };
}
try {
await ensureOffscreenDoc();
const streamId = await new Promise((resolve, reject) => {
chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (id) => {
const err = chrome.runtime.lastError;
if (err || !id) reject(new Error((err && err.message) || '获取音频流 ID 失败'));
else resolve(id);
});
});
liveHistoryByTab.set(tabId, []);
const res = await new Promise((resolve) => {
chrome.runtime.sendMessage({ type: 'QY_OFFSCREEN_START', streamId, tabId }, (r) => resolve(r || { ok: false }));
});
return res && res.ok ? { ok: true } : { ok: false, error: (res && res.error) || '离屏音频采集启动失败' };
} catch (err) {
return { ok: false, error: (err && err.message) || '生肉同传启动失败' };
}
}
async function handleLiveSubStop(tabId) {
if (tabId) liveHistoryByTab.delete(tabId);
try {
chrome.runtime.sendMessage({ type: 'QY_OFFSCREEN_STOP' });
} catch (e) {
}
return { ok: true };
}
function isAsrHallucination(text) {
const s = QY.normalizeSpace(text || '');
if (!s || s.length < 2) return true;
return ASR_HALLUCINATION_RE.test(s);
}
async function handleAsrChunk(msg) {
const stored = await QY.getSettings();
const override = msg.settingsOverride && typeof msg.settingsOverride === 'object' ? msg.settingsOverride : null;
const settings = QY.resolveEffectiveSettings(stored, 'live', override);
const asrBase = String(settings.asrBaseUrl || 'http://127.0.0.1:8080/v1').trim().replace(/\/+$/, '');
const asrModel = String(settings.asrModel || 'whisper-1').trim();
const asrKey = String(settings.asrApiKey || settings.llmApiKey || '').trim();
if (!asrBase) return { ok: false, error: '未配置 ASR 接口地址' };
let bytes;
try {
const bin = atob(String(msg.wavBase64 || ''));
bytes = new Uint8Array(bin.length);
for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
} catch (e) {
return { ok: false, error: '无效音频分片' };
}
const form = new FormData();
form.append('file', new Blob([bytes], { type: 'audio/wav' }), 'chunk.wav');
form.append('model', asrModel);
const headers = {};
if (asrKey) headers['Authorization'] = 'Bearer ' + asrKey;
diagnostics.asr.requests += 1;
let res;
try {
res = await fetchWithTimeout(asrBase + '/audio/transcriptions', { method: 'POST', headers, body: form }, 25000);
} catch (e) {
diagnostics.asr.errors += 1;
if (/^https?:\/\/(127\.0\.0\.1|localhost):8080\b/i.test(asrBase)) {
return { ok: false, error: '未连接到本地音频服务（127.0.0.1:8080），请先双击运行 local-ai/一键启动轻译本地AI.bat' };
}
return { ok: false, error: 'ASR 网络请求失败' };
}
if (!res.ok) {
diagnostics.asr.errors += 1;
return { ok: false, error: httpError('ASR 语音识别', res.status).message };
}
let text = '';
try {
const data = await res.json();
text = QY.normalizeSpace((data && data.text) || '');
} catch (e) {
diagnostics.asr.errors += 1;
return { ok: false, error: 'ASR 返回格式异常' };
}
if (isAsrHallucination(text)) {
diagnostics.asr.filteredHallucinations += 1;
return { ok: true, filtered: true, src: text, dst: '' };
}
const tabId = msg.tabId || 0;
const hist = liveHistoryByTab.get(tabId) || [];
const prevCtx = hist.length ? { title: '直播实时同传', heading: '前文参考（勿重复翻译）：' + hist.slice(-4).join(' / ') } : { title: '直播实时同传', heading: '' };
const out = await translateTexts([text], settings, prevCtx);
const dst = (out.results && out.results[0]) || '';
hist.push(text);
if (hist.length > 4) hist.shift();
liveHistoryByTab.set(tabId, hist);
if (tabId && dst) {
sendTabMessage(tabId, { type: 'QY_LIVE_SUB_LINE', src: text, dst }).catch(() => {});
}
return { ok: true, filtered: false, src: text, dst };
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
if (!msg || !msg.type) return false;
if (msg.type === 'QY_TRANSLATE') {
handleTranslateMessage(msg).then(sendResponse).catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
return true;
}
if (msg.type === 'QY_TRANSLATE_SELECTION') {
handleSelectionMessage(msg).then(sendResponse).catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
return true;
}
if (msg.type === 'QY_REFINE_TRANSLATE') {
handleRefineMessage(msg).then(sendResponse).catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
return true;
}
if (msg.type === 'QY_TRANSLATE_IMAGE') {
handleVisionTranslate(msg).then(sendResponse).catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
return true;
}
if (msg.type === 'QY_CAPTURE_TAB') {
const winId = sender && sender.tab ? sender.tab.windowId : undefined;
captureVisibleThrottled(winId).then((dataUrl) => sendResponse({ ok: true, dataUrl })).catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
return true;
}
if (msg.type === 'QY_START_CROP') {
const tabId = msg.tabId || (sender && sender.tab && sender.tab.id);
if (tabId) injectCropModule(tabId, { type: 'QY_CROP_START' }).then(() => sendResponse({ ok: true }));
else sendResponse({ ok: false });
return true;
}
if (msg.type === 'QY_SUBTITLE_TOGGLE') {
const tabId = msg.tabId || (sender && sender.tab && sender.tab.id);
if (tabId) injectSubtitleModules(tabId).then(sendResponse);
else sendResponse({ ok: false });
return true;
}
if (msg.type === 'QY_LIVE_SUB_START') {
const tabId = msg.tabId || (sender && sender.tab && sender.tab.id);
if (tabId) handleLiveSubStart(tabId).then(sendResponse);
else sendResponse({ ok: false, error: '未找到目标标签页' });
return true;
}
if (msg.type === 'QY_LIVE_SUB_STOP') {
const tabId = msg.tabId || (sender && sender.tab && sender.tab.id);
handleLiveSubStop(tabId).then(sendResponse);
return true;
}
if (msg.type === 'QY_ASR_CHUNK') {
handleAsrChunk(msg).then(sendResponse).catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
return true;
}
if (msg.type === 'QY_GLOSSARY_ADD') {
handleGlossaryAdd(msg).then(sendResponse).catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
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
cooldownMs: Math.max(0, googleCooldownUntil - Date.now()),
cacheSize: cache.size,
persistCacheSize: persistCache.size
});
return false;
}
return false;
});
chrome.commands.onCommand.addListener(async (command, tab) => {
let target = tab;
if (!target) {
const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
target = tabs[0];
}
if (!target || !target.id) return;
if (command === 'open-sidepanel') {
try {
if (chrome.sidePanel && chrome.sidePanel.open) {
await chrome.sidePanel.open({ tabId: target.id });
}
} catch (e) {
}
return;
}
if (command === 'crop-translate') {
await injectCropModule(target.id, { type: 'QY_CROP_START' });
return;
}
if (command !== 'toggle-page-translate') return;
try {
await ensureAndSend(target.id, { type: 'QY_TOGGLE' });
} catch (e) {
}
});
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
if (changeInfo.status === 'loading') setBadge(tabId, '');
});
chrome.runtime.onInstalled.addListener(() => {
QY.getSettings().then((s) => {
const patch = {};
if (!String(s.visionBaseUrl || '').trim()) patch.visionBaseUrl = 'http://127.0.0.1:11434/v1';
if (!String(s.visionModel || '').trim()) {
patch.visionModel = 'richardyoung/xiaomi-ocr-0';
patch.visionOcrTwoStep = true;
}
if (!String(s.asrBaseUrl || '').trim()) patch.asrBaseUrl = 'http://127.0.0.1:8080/v1';
if (Object.keys(patch).length) QY.saveSettings(patch);
});
});
