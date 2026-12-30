const $ = (id) => document.getElementById(id);
let settings = null;
let autoSites = [];
let sensitiveWords = [];
let sceneEngines = {};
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
$('selectionContext').addEventListener('click', () => {
setSwitch('selectionContext', !getSwitch('selectionContext'));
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
setSwitch('selectionContext', settings.selectionContext !== false);
setSwitch('autoTranslateAll', !!settings.autoTranslateAll);
setSwitch('sensitiveFilterEnabled', !!settings.sensitiveFilterEnabled);
$('sensitiveMask').value = settings.sensitiveMask || '***';
$('visionBaseUrl').value = settings.visionBaseUrl || '';
$('visionModel').value = settings.visionModel || '';
$('visionApiKey').value = settings.visionApiKey || '';
setSwitch('visionOverlayExperimental', !!settings.visionOverlayExperimental);
$('asrBaseUrl').value = settings.asrBaseUrl || '';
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
syncEngineFields();
syncBindInputs();
renderSites();
renderSensitiveWords();
bind();
}
document.addEventListener('DOMContentLoaded', init);
