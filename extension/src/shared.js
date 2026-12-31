(function () {
const DEFAULTS = {
targetLang: 'zh-CN',
mode: 'bilingual',
engine: 'google',
autoTranslateAll: false,
autoSites: [],
excludedSites: [],
hoverTranslateKey: 'ctrl',
inputTranslateTrigger: 'triple-space',
inputTargetLang: 'en',
glossary: '',
transColor: '#000000',
transFontScale: 1,
deeplApiKey: '',
deeplPlan: 'free',
llmBaseUrl: 'https://api.deepseek.com/v1',
llmApiKey: '',
llmModel: 'deepseek-chat',
scene: 'auto',
sceneEngines: {},
selectionTrigger: 'auto',
selectionContext: true,
sensitiveFilterEnabled: false,
sensitiveWords: [],
sensitiveMask: '***',
refineMode: false,
visionBaseUrl: 'http://127.0.0.1:11434/v1',
visionApiKey: '',
visionModel: 'richardyoung/xiaomi-ocr-0',
visionOcrTwoStep: true,
visionOverlayExperimental: false,
visionPrivacyNoticed: false,
asrBaseUrl: 'http://127.0.0.1:8080/v1',
asrApiKey: '',
asrModel: 'whisper-1'
};
const SCENES = ['auto', 'general', 'academic', 'tech', 'product', 'esports', 'social', 'dialogue', 'live'];
const CONCRETE_SCENES = ['general', 'academic', 'tech', 'product', 'esports', 'social', 'dialogue', 'live'];
const SCENE_LABELS = {
auto: '自动检测',
general: '通用网页',
academic: '学术论文',
tech: '技术文档',
product: '产品官网',
esports: '比赛赛事',
social: '社媒文章',
dialogue: '评论对话',
live: '直播视频'
};
const LANGUAGE_NAMES = {
en: '英文',
ja: '日文',
ko: '韩文',
fr: '法文',
de: '德文',
es: '西班牙文',
pt: '葡萄牙文',
it: '意大利文',
ru: '俄文',
ar: '阿拉伯文',
vi: '越南文',
th: '泰文',
id: '印尼文',
nl: '荷兰文',
pl: '波兰文',
tr: '土耳其文',
uk: '乌克兰文',
cs: '捷克文',
sv: '瑞典文',
da: '丹麦文',
fi: '芬兰文',
no: '挪威文',
he: '希伯来文',
hi: '印地文',
zh: '中文',
'zh-CN': '中文',
'zh-TW': '繁体中文'
};
function getSettings() {
return new Promise(function (resolve) {
chrome.storage.local.get(DEFAULTS, function (items) {
resolve(Object.assign({}, DEFAULTS, items || {}));
});
});
}
function saveSettings(patch) {
return new Promise(function (resolve) {
chrome.storage.local.set(patch, function () {
resolve();
});
});
}
function isMostlyChinese(text) {
if (!text) return false;
const han = (text.match(/[\u3400-\u9FFF]/g) || []).length;
const kana = (text.match(/[\u3040-\u30FF]/g) || []).length;
const hangul = (text.match(/[\uAC00-\uD7AF]/g) || []).length;
const letters = (text.match(/\p{L}/gu) || []).length;
if (!letters) return false;
if (kana > 0 || hangul > 0) return false;
return han / letters >= 0.45;
}
function normalizeSpace(text) {
return String(text || '').replace(/\s+/g, ' ').trim();
}
function normalizeColor(value) {
const raw = String(value || '').trim();
if (/^#[0-9a-f]{3}$/i.test(raw)) return ('#' + raw[1] + raw[1] + raw[2] + raw[2] + raw[3] + raw[3]).toLowerCase();
if (/^#[0-9a-f]{6}$/i.test(raw)) return raw.toLowerCase();
return '';
}
function escapeRegExp(str) {
return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function parseGlossary(raw) {
const pairs = [];
String(raw || '').split(/\r?\n/).forEach((line) => {
const trimmed = line.trim();
if (!trimmed || trimmed.startsWith('#')) return;
const m = trimmed.match(/^(.+?)\s*(?:=>|=|→)\s*(.+)$/);
if (!m) return;
const from = normalizeSpace(m[1]);
const to = normalizeSpace(m[2]);
if (from && to && from !== to) pairs.push({ from, to });
});
return pairs;
}
function normalizeSensitiveWords(words) {
const seen = new Set();
const out = [];
const list = Array.isArray(words) ? words : String(words || '').split(/\r?\n/);
for (const item of list) {
const w = String(item || '').trim();
if (!w) continue;
const key = w.toLowerCase();
if (seen.has(key)) continue;
seen.add(key);
out.push(w);
}
return out;
}
function applySensitiveFilter(text, settings) {
const src = String(text || '');
if (!src || !settings || !settings.sensitiveFilterEnabled) return src;
const words = normalizeSensitiveWords(settings.sensitiveWords);
if (!words.length) return src;
const mask = typeof settings.sensitiveMask === 'string' && settings.sensitiveMask ? settings.sensitiveMask : '***';
const sorted = words.slice().sort((a, b) => b.length - a.length);
let out = src;
for (const word of sorted) {
const escaped = escapeRegExp(word);
const asciiWord = /^[A-Za-z0-9]+$/.test(word);
const pattern = asciiWord ? '\\b' + escaped + '\\b' : escaped;
try {
out = out.replace(new RegExp(pattern, 'gi'), mask);
} catch (e) {
}
}
return out;
}
function normalizeFontScale(value) {
const n = Number(value);
if (!Number.isFinite(n)) return 1;
if (n <= 1.02) return 1;
if (n <= 1.15) return 1.1;
return 1.2;
}
function resolveEffectiveSettings(stored, scene, override) {
const base = Object.assign({}, DEFAULTS, stored || {});
const ov = override && typeof override === 'object' ? override : null;
let rawScene = (ov && ov.scene) || '';
if (!rawScene || rawScene === 'auto') {
if (base.scene && base.scene !== 'auto') rawScene = base.scene;
else if (scene && scene !== 'auto') rawScene = scene;
else rawScene = 'general';
}
const effectiveScene = CONCRETE_SCENES.includes(rawScene) ? rawScene : 'general';
const sceneMap = (ov && ov.sceneEngines && typeof ov.sceneEngines === 'object') ? ov.sceneEngines : base.sceneEngines;
const binding = sceneMap && typeof sceneMap === 'object' ? sceneMap[effectiveScene] : null;
const merged = Object.assign({}, base);
if (binding && typeof binding === 'object' && binding.engine) {
merged.engine = binding.engine;
if (binding.llmBaseUrl) merged.llmBaseUrl = binding.llmBaseUrl;
if (binding.llmModel) merged.llmModel = binding.llmModel;
if (typeof binding.llmApiKey === 'string' && binding.llmApiKey) merged.llmApiKey = binding.llmApiKey;
if (binding.deeplApiKey) merged.deeplApiKey = binding.deeplApiKey;
if (binding.deeplPlan) merged.deeplPlan = binding.deeplPlan;
}
if (ov) {
for (const key of Object.keys(ov)) {
if (ov[key] !== undefined) merged[key] = ov[key];
}
}
merged.scene = effectiveScene;
return merged;
}
function languageLabel(code) {
if (!code) return '未知语言';
const key = String(code);
if (LANGUAGE_NAMES[key]) return LANGUAGE_NAMES[key];
const base = key.split('-')[0];
return LANGUAGE_NAMES[base] || key.toUpperCase();
}
function engineLabel(settings) {
if (settings.engine === 'deepl') return 'DeepL';
if (settings.engine === 'llm') return 'AI 模型';
return 'Google 翻译';
}
function sceneLabel(scene) {
return SCENE_LABELS[scene] || SCENE_LABELS.general;
}
globalThis.QY = {
DEFAULTS: DEFAULTS,
SCENES: SCENES,
CONCRETE_SCENES: CONCRETE_SCENES,
SCENE_LABELS: SCENE_LABELS,
LANGUAGE_NAMES: LANGUAGE_NAMES,
getSettings: getSettings,
saveSettings: saveSettings,
isMostlyChinese: isMostlyChinese,
normalizeSpace: normalizeSpace,
normalizeColor: normalizeColor,
normalizeFontScale: normalizeFontScale,
escapeRegExp: escapeRegExp,
parseGlossary: parseGlossary,
normalizeSensitiveWords: normalizeSensitiveWords,
applySensitiveFilter: applySensitiveFilter,
resolveEffectiveSettings: resolveEffectiveSettings,
languageLabel: languageLabel,
engineLabel: engineLabel,
sceneLabel: sceneLabel
};
})();
