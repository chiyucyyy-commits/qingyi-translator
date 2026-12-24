const $ = (id) => document.getElementById(id);
let settings = null;
let autoSites = [];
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
function collectDraft() {
return {
targetLang: getSeg('targetLang') === 'zh-TW' ? 'zh-TW' : 'zh-CN',
mode: getSeg('mode') === 'only' ? 'only' : 'bilingual',
autoTranslateAll: getSwitch('autoTranslateAll'),
engine: currentEngine(),
deeplApiKey: $('deeplApiKey').value.trim(),
deeplPlan: $('deeplPlan').value === 'pro' ? 'pro' : 'free',
llmBaseUrl: $('llmBaseUrl').value.trim(),
llmModel: $('llmModel').value.trim(),
llmApiKey: $('llmApiKey').value.trim(),
glossary: $('glossary').value,
transColor: QY.normalizeColor($('transColor').value) || '#000000'
};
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
if (draft.engine === 'llm' && draft.llmBaseUrl) {
const origin = originPattern(draft.llmBaseUrl);
if (origin) {
try {
await chrome.permissions.request({ origins: [origin] });
} catch (e) {
}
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
setSwitch('autoTranslateAll', !!settings.autoTranslateAll);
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
renderSites();
bind();
}
document.addEventListener('DOMContentLoaded', init);
