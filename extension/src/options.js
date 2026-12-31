const $ = (id) => document.getElementById(id);
let settings = null;
let bindDone = false;
let autoSites = [];
let excludedSites = [];
let sensitiveWords = [];
let sceneEngines = {};
const LLM_PRESETS = {
'ollama-qwen3': { baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen3:4b', clearKey: true },
deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash' },
siliconflow: { baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-7B-Instruct' },
openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: 'google/gemini-2.5-flash' }
};
const VISION_PRESETS = {
'ollama-xiaomi-ocr': { baseUrl: 'http://127.0.0.1:11434/v1', model: 'richardyoung/xiaomi-ocr-0', clearKey: true, ocrTwoStep: true },
'ollama-glm-ocr': { baseUrl: 'http://127.0.0.1:11434/v1', model: 'glm-ocr', clearKey: true, ocrTwoStep: true },
'ollama-qwen3vl2b': { baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen3-vl:2b', clearKey: true, ocrTwoStep: false },
'ollama-qwen3vl': { baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen3-vl:4b', clearKey: true, ocrTwoStep: false },
'ollama-qwen25vl': { baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5vl:3b', clearKey: true, ocrTwoStep: false },
'ollama-minicpmv': { baseUrl: 'http://127.0.0.1:11434/v1', model: 'minicpm-v:8b', clearKey: true, ocrTwoStep: false },
'openai-4omini': { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', ocrTwoStep: false },
'gemini-flash': { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash', ocrTwoStep: false }
};
const ASR_PRESETS = {
'local-whisper': { baseUrl: 'http://127.0.0.1:8080/v1', model: 'whisper-1', clearKey: true },
'openai-whisper': { baseUrl: 'https://api.openai.com/v1', model: 'whisper-1' }
};
function setSeg(id, value) {
document.querySelectorAll('#' + id + ' input').forEach((input) => {
input.checked = input.value === value;
});
}
function getSeg(id) {
const el = document.querySelector('#' + id + ' input:checked');
return el ? el.value : '';
}
function setSwitch(id, on) {
$(id).setAttribute('aria-checked', on ? 'true' : 'false');
}
function getSwitch(id) {
return $(id).getAttribute('aria-checked') === 'true';
}
function currentEngine() {
const el = document.querySelector('input[name="engine"]:checked');
return el ? el.value : 'google';
}
function syncEngineFields() {
const engine = currentEngine();
document.querySelectorAll('.engine-fields').forEach((block) => {
block.hidden = block.dataset.engine !== engine;
});
}
function originPattern(url) {
try {
const parsed = new URL(String(url || '').trim());
if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
return parsed.origin + '/*';
} catch (e) {
return '';
}
}
function syncBindInputs() {
const sc = $('bindSceneSelect').value;
const b = (sceneEngines && sceneEngines[sc]) || {};
$('bindEngine').value = b.engine || '';
$('bindBaseUrl').value = b.llmBaseUrl || '';
$('bindModel').value = b.llmModel || '';
$('bindApiKey').value = b.llmApiKey || '';
const isLlm = $('bindEngine').value === 'llm';
$('bindBaseUrl').hidden = !isLlm;
$('bindModel').hidden = !isLlm;
$('bindApiKey').hidden = !isLlm;
}
function saveCurrentBindToMap() {
const sc = $('bindSceneSelect').value;
const eng = $('bindEngine').value;
if (!eng) {
delete sceneEngines[sc];
return;
}
const item = { engine: eng };
if (eng === 'llm') {
const url = $('bindBaseUrl').value.trim();
const model = $('bindModel').value.trim();
const key = $('bindApiKey').value.trim();
if (url) item.llmBaseUrl = url;
if (model) item.llmModel = model;
if (key) item.llmApiKey = key;
}
sceneEngines[sc] = item;
}
function collectDraft() {
saveCurrentBindToMap();
return {
targetLang: getSeg('targetLang') === 'zh-TW' ? 'zh-TW' : 'zh-CN',
mode: getSeg('mode') === 'only' ? 'only' : 'bilingual',
scene: QY.SCENES.includes($('scene').value) ? $('scene').value : 'auto',
selectionTrigger: ['auto', 'modifier', 'icon', 'off'].includes(getSeg('selectionTrigger')) ? getSeg('selectionTrigger') : 'auto',
hoverTranslateKey: ['ctrl', 'alt', 'shift', 'off'].includes(getSeg('hoverTranslateKey')) ? getSeg('hoverTranslateKey') : 'ctrl',
inputTranslateTrigger: getSwitch('inputTranslateTrigger') ? 'triple-space' : 'off',
inputTargetLang: ['en', 'ja', 'ko', 'zh-CN'].includes($('inputTargetLang').value) ? $('inputTargetLang').value : 'en',
selectionContext: getSwitch('selectionContext'),
autoTranslateAll: getSwitch('autoTranslateAll'),
engine: currentEngine(),
deeplApiKey: $('deeplApiKey').value.trim(),
deeplPlan: $('deeplPlan').value === 'pro' ? 'pro' : 'free',
llmBaseUrl: $('llmBaseUrl').value.trim(),
llmModel: $('llmModel').value.trim(),
llmApiKey: $('llmApiKey').value.trim(),
sceneEngines: Object.assign({}, sceneEngines),
glossary: $('glossary').value,
sensitiveFilterEnabled: getSwitch('sensitiveFilterEnabled'),
sensitiveWords: sensitiveWords.slice(),
sensitiveMask: $('sensitiveMask').value.trim() || '***',
transColor: QY.normalizeColor($('transColor').value) || '#000000',
transFontScale: QY.normalizeFontScale(getSeg('transFontScale')),
visionBaseUrl: $('visionBaseUrl').value.trim(),
visionModel: $('visionModel').value.trim(),
visionApiKey: $('visionApiKey').value.trim(),
visionOcrTwoStep: getSwitch('visionOcrTwoStep'),
visionOverlayExperimental: getSwitch('visionOverlayExperimental'),
asrBaseUrl: $('asrBaseUrl').value.trim(),
asrModel: $('asrModel').value.trim() || 'whisper-1',
asrApiKey: $('asrApiKey').value.trim()
};
}
function renderSensitiveWords() {
const list = $('sensitiveWordList');
list.innerHTML = '';
if (!sensitiveWords.length) {
const empty = document.createElement('div');
empty.className = 'site-empty';
empty.textContent = '暂无屏蔽词。在上方输入后点击「添加」即可生效';
list.appendChild(empty);
return;
}
sensitiveWords.forEach((word) => {
const chip = document.createElement('div');
chip.className = 'site-chip';
const label = document.createElement('span');
label.textContent = word;
const btn = document.createElement('button');
btn.type = 'button';
btn.setAttribute('aria-label', '删除屏蔽词 ' + word);
btn.textContent = '×';
btn.addEventListener('click', () => {
sensitiveWords = sensitiveWords.filter((w) => w !== word);
chrome.storage.local.set({ sensitiveWords: sensitiveWords.slice() });
if (settings) settings.sensitiveWords = sensitiveWords.slice();
renderSensitiveWords();
flashStatus('已删除屏蔽词');
});
chip.appendChild(label);
chip.appendChild(btn);
list.appendChild(chip);
});
}
function addSensitiveWordFromInput() {
const raw = $('sensitiveWordInput').value.trim();
if (!raw) return;
const incoming = raw.split(/[\r\n,，]+/).map((s) => s.trim()).filter(Boolean);
if (!incoming.length) return;
sensitiveWords = QY.normalizeSensitiveWords(sensitiveWords.concat(incoming));
$('sensitiveWordInput').value = '';
chrome.storage.local.set({ sensitiveWords: sensitiveWords.slice() });
if (settings) settings.sensitiveWords = sensitiveWords.slice();
renderSensitiveWords();
flashStatus('已添加屏蔽词');
}
function renderSites() {
const list = $('siteList');
list.innerHTML = '';
if (!autoSites.length) {
const empty = document.createElement('div');
empty.className = 'site-empty';
empty.textContent = '暂无。可在扩展弹窗里打开「此网站自动翻译」';
list.appendChild(empty);
return;
}
autoSites.forEach((host) => {
const chip = document.createElement('div');
chip.className = 'site-chip';
const label = document.createElement('span');
label.textContent = host;
const btn = document.createElement('button');
btn.type = 'button';
btn.setAttribute('aria-label', '移除 ' + host);
btn.textContent = '×';
btn.addEventListener('click', () => {
autoSites = autoSites.filter((item) => item !== host);
chrome.storage.local.set({ autoSites: autoSites.slice() });
if (settings) settings.autoSites = autoSites.slice();
renderSites();
flashStatus('已保存');
});
chip.appendChild(label);
chip.appendChild(btn);
list.appendChild(chip);
});
}
function renderExcludedSites() {
const list = $('excludedSiteList');
if (!list) return;
list.innerHTML = '';
if (!excludedSites.length) {
const empty = document.createElement('div');
empty.className = 'site-empty';
empty.textContent = '暂无。可在扩展弹窗里打开「此网站永不自动翻译」';
list.appendChild(empty);
return;
}
excludedSites.forEach((host) => {
const chip = document.createElement('div');
chip.className = 'site-chip';
const label = document.createElement('span');
label.textContent = host;
const btn = document.createElement('button');
btn.type = 'button';
btn.setAttribute('aria-label', '移除黑名单 ' + host);
btn.textContent = '×';
btn.addEventListener('click', () => {
excludedSites = excludedSites.filter((item) => item !== host);
chrome.storage.local.set({ excludedSites: excludedSites.slice() });
if (settings) settings.excludedSites = excludedSites.slice();
renderExcludedSites();
flashStatus('已保存');
});
chip.appendChild(label);
chip.appendChild(btn);
list.appendChild(chip);
});
}
function sanitizeConfigForExport(data, includeKeys) {
const copy = JSON.parse(JSON.stringify(data));
if (!includeKeys) {
copy.deeplApiKey = '';
copy.llmApiKey = '';
copy.visionApiKey = '';
copy.asrApiKey = '';
if (copy.sceneEngines && typeof copy.sceneEngines === 'object') {
Object.keys(copy.sceneEngines).forEach((k) => {
if (copy.sceneEngines[k] && typeof copy.sceneEngines[k] === 'object') {
copy.sceneEngines[k].llmApiKey = '';
copy.sceneEngines[k].deeplApiKey = '';
}
});
}
}
return { _format: 'qingyi-config', _version: 2, settings: copy };
}
let statusTimer = null;
function flashStatus(text) {
$('saveStatus').textContent = text;
if (statusTimer) clearTimeout(statusTimer);
statusTimer = setTimeout(() => {
$('saveStatus').textContent = '';
}, 1800);
}
async function onSave() {
const draft = collectDraft();
const rawColor = $('transColor').value.trim();
if (rawColor && !QY.normalizeColor(rawColor)) {
flashStatus('颜色格式应为 #RRGGBB');
return;
}
const originsToReq = new Set();
if (draft.engine === 'llm' && draft.llmBaseUrl) {
const origin = originPattern(draft.llmBaseUrl);
if (origin) originsToReq.add(origin);
}
if (draft.visionBaseUrl) {
const origin = originPattern(draft.visionBaseUrl);
if (origin) originsToReq.add(origin);
}
if (draft.asrBaseUrl) {
const origin = originPattern(draft.asrBaseUrl);
if (origin) originsToReq.add(origin);
}
Object.values(draft.sceneEngines || {}).forEach((b) => {
if (b && b.engine === 'llm' && b.llmBaseUrl) {
const origin = originPattern(b.llmBaseUrl);
if (origin) originsToReq.add(origin);
}
});
if (originsToReq.size) {
try {
await chrome.permissions.request({ origins: Array.from(originsToReq) });
} catch (e) {
}
}
draft.autoSites = autoSites.slice();
draft.excludedSites = excludedSites.slice();
$('saveBtn').disabled = true;
try {
await QY.saveSettings(draft);
settings = Object.assign({}, settings, draft);
flashStatus('已保存');
} catch (e) {
flashStatus('保存失败，请重试');
}
$('saveBtn').disabled = false;
}
function sendRuntimeMessage(message) {
return new Promise((resolve) => {
chrome.runtime.sendMessage(message, (resp) => {
if (chrome.runtime.lastError) resolve({ ok: false, error: '无法连接扩展后台，请刷新后重试' });
else resolve(resp || { ok: false, error: '没有返回结果' });
});
});
}
async function onTest() {
const draft = collectDraft();
$('testBtn').disabled = true;
$('testResult').className = 'test-result';
$('testResult').textContent = '翻译中…';
const resp = await sendRuntimeMessage({
type: 'QY_TRANSLATE',
texts: ['Modern web applications must stay responsive even when the network is slow.'],
settingsOverride: draft
});
$('testBtn').disabled = false;
if (resp && resp.ok && resp.results && resp.results[0]) {
$('testResult').className = 'test-result';
$('testResult').textContent = resp.results[0];
} else {
$('testResult').className = 'test-result error';
$('testResult').textContent = (resp && resp.error) || '测试失败，请检查配置';
}
}
function bind() {
document.querySelectorAll('input[name="engine"]').forEach((radio) => {
radio.addEventListener('change', syncEngineFields);
});
$('autoTranslateAll').addEventListener('click', () => {
setSwitch('autoTranslateAll', !getSwitch('autoTranslateAll'));
});
$('inputTranslateTrigger').addEventListener('click', () => {
setSwitch('inputTranslateTrigger', !getSwitch('inputTranslateTrigger'));
});
$('llmPreset').addEventListener('change', () => {
const p = LLM_PRESETS[$('llmPreset').value];
if (!p) return;
$('llmBaseUrl').value = p.baseUrl;
$('llmModel').value = p.model;
if (p.clearKey) $('llmApiKey').value = '';
flashStatus('已填入预设，请点保存');
});
$('visionPreset').addEventListener('change', () => {
const p = VISION_PRESETS[$('visionPreset').value];
if (!p) return;
$('visionBaseUrl').value = p.baseUrl;
$('visionModel').value = p.model;
if (p.clearKey) $('visionApiKey').value = '';
if (typeof p.ocrTwoStep === 'boolean') setSwitch('visionOcrTwoStep', p.ocrTwoStep);
flashStatus('已填入视觉预设，请点保存');
});
$('asrPreset').addEventListener('change', () => {
const p = ASR_PRESETS[$('asrPreset').value];
if (!p) return;
$('asrBaseUrl').value = p.baseUrl;
$('asrModel').value = p.model;
if (p.clearKey) $('asrApiKey').value = '';
flashStatus('已填入 ASR 预设，请点保存');
});
$('configExportBtn').addEventListener('click', () => {
const draft = collectDraft();
draft.autoSites = autoSites.slice();
draft.excludedSites = excludedSites.slice();
const includeKeys = !!($('exportIncludeKeys') && $('exportIncludeKeys').checked);
const payload = sanitizeConfigForExport(draft, includeKeys);
const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
a.href = url;
a.download = 'qingyi-config.json';
a.click();
setTimeout(() => URL.revokeObjectURL(url), 1000);
flashStatus(includeKeys ? '已导出配置（含 Key）' : '已导出脱敏配置');
});
$('configImportBtn').addEventListener('click', () => $('configFile').click());
$('configFile').addEventListener('change', () => {
const file = $('configFile').files && $('configFile').files[0];
if (!file) return;
const reader = new FileReader();
reader.onload = async () => {
try {
const parsed = JSON.parse(String(reader.result || ''));
const incoming = (parsed && parsed._format === 'qingyi-config' && parsed.settings && typeof parsed.settings === 'object') ? parsed.settings : parsed;
if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) throw new Error('bad');
const allowed = {};
Object.keys(QY.DEFAULTS).forEach((k) => {
if (incoming[k] === undefined) return;
if ((k === 'deeplApiKey' || k === 'llmApiKey' || k === 'visionApiKey' || k === 'asrApiKey') && !incoming[k] && settings && settings[k]) return;
allowed[k] = incoming[k];
});
await QY.saveSettings(allowed);
await init();
flashStatus('配置已导入并生效');
} catch (e) {
flashStatus('导入失败：JSON 格式无效');
}
};
reader.readAsText(file);
$('configFile').value = '';
});
$('selectionContext').addEventListener('click', () => {
setSwitch('selectionContext', !getSwitch('selectionContext'));
});
$('visionOcrTwoStep').addEventListener('click', () => {
setSwitch('visionOcrTwoStep', !getSwitch('visionOcrTwoStep'));
});
$('visionOverlayExperimental').addEventListener('click', () => {
setSwitch('visionOverlayExperimental', !getSwitch('visionOverlayExperimental'));
});
$('sensitiveFilterEnabled').addEventListener('click', () => {
const next = !getSwitch('sensitiveFilterEnabled');
setSwitch('sensitiveFilterEnabled', next);
chrome.storage.local.set({ sensitiveFilterEnabled: next });
if (settings) settings.sensitiveFilterEnabled = next;
});
$('sensitiveAddBtn').addEventListener('click', addSensitiveWordFromInput);
$('sensitiveWordInput').addEventListener('keydown', (e) => {
if (e.key === 'Enter') {
e.preventDefault();
addSensitiveWordFromInput();
}
});
$('sensitiveClearBtn').addEventListener('click', () => {
sensitiveWords = [];
chrome.storage.local.set({ sensitiveWords: [] });
if (settings) settings.sensitiveWords = [];
renderSensitiveWords();
flashStatus('已清空屏蔽词');
});
$('bindSceneSelect').addEventListener('change', () => {
syncBindInputs();
});
$('bindEngine').addEventListener('change', () => {
const isLlm = $('bindEngine').value === 'llm';
$('bindBaseUrl').hidden = !isLlm;
$('bindModel').hidden = !isLlm;
$('bindApiKey').hidden = !isLlm;
saveCurrentBindToMap();
});
['bindBaseUrl', 'bindModel', 'bindApiKey'].forEach((id) => {
$(id).addEventListener('input', saveCurrentBindToMap);
});
$('glossaryImportBtn').addEventListener('click', () => $('glossaryFile').click());
$('glossaryFile').addEventListener('change', () => {
const file = $('glossaryFile').files && $('glossaryFile').files[0];
if (!file) return;
const reader = new FileReader();
reader.onload = () => {
const cur = $('glossary').value.trim();
const text = String(reader.result || '').trim();
$('glossary').value = cur ? cur + '\n' + text : text;
flashStatus('已导入术语表，请点保存');
};
reader.readAsText(file);
$('glossaryFile').value = '';
});
$('glossaryExportBtn').addEventListener('click', () => {
const blob = new Blob([$('glossary').value || ''], { type: 'text/plain;charset=utf-8' });
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
a.href = url;
a.download = 'qingyi-glossary.txt';
a.click();
setTimeout(() => URL.revokeObjectURL(url), 1000);
});
$('saveBtn').addEventListener('click', onSave);
$('testBtn').addEventListener('click', onTest);
$('transColorPicker').addEventListener('input', () => {
$('transColor').value = $('transColorPicker').value;
});
$('transColor').addEventListener('input', () => {
const color = QY.normalizeColor($('transColor').value);
if (color) $('transColorPicker').value = color;
});
$('transColorAuto').addEventListener('click', () => {
$('transColor').value = '#000000';
$('transColorPicker').value = '#000000';
});
}
async function init() {
settings = await QY.getSettings();
setSeg('targetLang', settings.targetLang === 'zh-TW' ? 'zh-TW' : 'zh-CN');
setSeg('mode', settings.mode === 'only' ? 'only' : 'bilingual');
$('scene').value = QY.SCENES.includes(settings.scene) ? settings.scene : 'auto';
setSeg('transFontScale', String(QY.normalizeFontScale(settings.transFontScale)));
setSeg('selectionTrigger', ['auto', 'modifier', 'icon', 'off'].includes(settings.selectionTrigger) ? settings.selectionTrigger : 'auto');
setSeg('hoverTranslateKey', ['ctrl', 'alt', 'shift', 'off'].includes(settings.hoverTranslateKey) ? settings.hoverTranslateKey : 'ctrl');
setSwitch('inputTranslateTrigger', settings.inputTranslateTrigger !== 'off');
$('inputTargetLang').value = ['en', 'ja', 'ko', 'zh-CN'].includes(settings.inputTargetLang) ? settings.inputTargetLang : 'en';
setSwitch('selectionContext', settings.selectionContext !== false);
setSwitch('autoTranslateAll', !!settings.autoTranslateAll);
setSwitch('sensitiveFilterEnabled', !!settings.sensitiveFilterEnabled);
$('sensitiveMask').value = settings.sensitiveMask || '***';
$('visionBaseUrl').value = settings.visionBaseUrl || 'http://127.0.0.1:11434/v1';
$('visionModel').value = settings.visionModel || 'richardyoung/xiaomi-ocr-0';
$('visionApiKey').value = settings.visionApiKey || '';
setSwitch('visionOcrTwoStep', settings.visionModel ? !!settings.visionOcrTwoStep : true);
setSwitch('visionOverlayExperimental', !!settings.visionOverlayExperimental);
$('asrBaseUrl').value = settings.asrBaseUrl || 'http://127.0.0.1:8080/v1';
$('asrModel').value = settings.asrModel || 'whisper-1';
$('asrApiKey').value = settings.asrApiKey || '';
sensitiveWords = QY.normalizeSensitiveWords(settings.sensitiveWords || []);
sceneEngines = settings.sceneEngines && typeof settings.sceneEngines === 'object' ? Object.assign({}, settings.sceneEngines) : {};
const engine = settings.engine === 'deepl' || settings.engine === 'llm' ? settings.engine : 'google';
document.querySelectorAll('input[name="engine"]').forEach((radio) => {
radio.checked = radio.value === engine;
});
$('deeplApiKey').value = settings.deeplApiKey || '';
$('deeplPlan').value = settings.deeplPlan === 'pro' ? 'pro' : 'free';
$('llmBaseUrl').value = settings.llmBaseUrl || '';
$('llmModel').value = settings.llmModel || '';
$('llmApiKey').value = settings.llmApiKey || '';
$('glossary').value = settings.glossary || '';
const transColor = QY.normalizeColor(settings.transColor) || '#000000';
$('transColor').value = transColor;
$('transColorPicker').value = transColor;
autoSites = Array.isArray(settings.autoSites) ? settings.autoSites.slice() : [];
excludedSites = Array.isArray(settings.excludedSites) ? settings.excludedSites.slice() : [];
syncEngineFields();
syncBindInputs();
renderSites();
renderExcludedSites();
renderSensitiveWords();
if (!bindDone) {
bindDone = true;
bind();
}
}
document.addEventListener('DOMContentLoaded', init);
