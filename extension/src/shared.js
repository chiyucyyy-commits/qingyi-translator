(function () {
const DEFAULTS = {
targetLang: 'zh-CN',
mode: 'bilingual',
engine: 'google',
autoTranslateAll: false,
autoSites: [],
glossary: '',
transColor: '#000000',
deeplApiKey: '',
deeplPlan: 'free',
llmBaseUrl: 'https://api.deepseek.com/v1',
llmApiKey: '',
llmModel: 'deepseek-chat'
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
globalThis.QY = {
DEFAULTS: DEFAULTS,
LANGUAGE_NAMES: LANGUAGE_NAMES,
getSettings: getSettings,
saveSettings: saveSettings,
isMostlyChinese: isMostlyChinese,
normalizeSpace: normalizeSpace,
normalizeColor: normalizeColor,
languageLabel: languageLabel,
engineLabel: engineLabel
};
})();
