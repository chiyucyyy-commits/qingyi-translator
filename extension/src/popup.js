const $ = (id) => document.getElementById(id);
let tab = null;
let pageState = null;
let settings = null;
let supported = false;
let pollTimer = null;
let lastError = '';
function sendTab(tabId, message) {
return new Promise((resolve) => {
chrome.tabs.sendMessage(tabId, message, (resp) => {
if (chrome.runtime.lastError) resolve(null);
else resolve(resp);
});
});
}
function isSupported(url) {
if (!url) return false;
if (/^(chrome|edge|about|devtools|view-source|chrome-extension|moz-extension):/i.test(url)) return false;
if (/^https?:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore|microsoftedge\.microsoft\.com\/addons)/i.test(url)) return false;
return /^https?:\/\//i.test(url);
}
async function ensureContent() {
let resp = await sendTab(tab.id, { type: 'QY_GET_STATE' });
if (resp && resp.ok) return resp.state;
try {
await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/shared.js', 'src/content.js'] });
} catch (e) {
return null;
}
await new Promise((resolve) => setTimeout(resolve, 120));
resp = await sendTab(tab.id, { type: 'QY_GET_STATE' });
return resp && resp.ok ? resp.state : null;
}
function pageHost() {
if (!tab || !tab.url) return '';
try {
const u = new URL(tab.url);
return /^https?:$/.test(u.protocol) ? u.hostname : '';
} catch (e) {
return '';
}
}
function render() {
if (!settings) return;
const detectedScene = (pageState && pageState.pageInfo && pageState.pageInfo.detectedScene) || 'general';
const eff = QY.resolveEffectiveSettings(settings, detectedScene);
$('engineName').textContent = QY.engineLabel(eff);
if ($('sceneSelect')) {
const rawScene = QY.SCENES.includes(settings.scene) ? settings.scene : 'auto';
$('sceneSelect').value = rawScene;
const autoOpt = $('sceneSelect').querySelector('option[value="auto"]');
if (autoOpt) autoOpt.textContent = pageState ? '自动检测 · ' + QY.sceneLabel(detectedScene) : '自动检测';
}
if ($('sensitiveToggle')) $('sensitiveToggle').setAttribute('aria-checked', settings.sensitiveFilterEnabled ? 'true' : 'false');
const host = pageHost();
const mode = pageState ? pageState.mode : settings.mode;
document.querySelectorAll('.seg-btn').forEach((btn) => {
btn.classList.toggle('active', btn.dataset.mode === mode);
btn.disabled = !pageState;
});
$('autoRow').classList.toggle('hidden', !host);
const autoOn = !!host && Array.isArray(settings.autoSites) && settings.autoSites.includes(host);
$('autoSite').setAttribute('aria-checked', autoOn ? 'true' : 'false');
if ($('excludeRow')) {
$('excludeRow').classList.toggle('hidden', !host);
const exOn = !!host && Array.isArray(settings.excludedSites) && settings.excludedSites.includes(host);
$('excludeSite').setAttribute('aria-checked', exOn ? 'true' : 'false');
}
const dot = $('statusDot');
const text = $('statusText');
const action = $('mainAction');
const err = $('errorBox');
dot.className = 'dot';
err.hidden = true;
err.textContent = '';
if (!supported || !pageState) {
text.textContent = lastError || '此页面不支持翻译';
action.textContent = '翻译此页';
action.disabled = true;
action.dataset.action = 'none';
return;
}
const info = pageState.pageInfo || {};
const p = pageState.progress || { done: 0, total: 0, failed: 0 };
if (pageState.error) {
err.hidden = false;
err.textContent = pageState.error;
}
if (pageState.translating) {
dot.className = 'dot busy';
text.textContent = '正在翻译 ' + p.done + ' / ' + p.total;
action.textContent = '停止并还原';
action.disabled = false;
action.dataset.action = 'restore';
return;
}
if (pageState.translated) {
dot.className = 'dot done';
const pending = pageState.pendingCount || 0;
text.textContent = pending > 0 ? '已翻译 ' + p.done + ' / ' + p.total + ' 段' : '已翻译 ' + p.done + ' 段';
action.textContent = '还原原文';
action.disabled = false;
action.dataset.action = 'restore';
return;
}
if (info.isChinese) {
dot.className = 'dot';
text.textContent = '页面已是中文';
action.textContent = '无需翻译';
action.disabled = true;
action.dataset.action = 'none';
return;
}
if (pageState.error) {
dot.className = 'dot error';
text.textContent = '翻译失败';
action.textContent = '重试翻译';
action.disabled = false;
action.dataset.action = 'translate';
return;
}
dot.className = 'dot';
text.textContent = '检测到 ' + (info.name || '外文');
action.textContent = '翻译此页';
action.disabled = false;
action.dataset.action = 'translate';
}
function renderUnsupported(message) {
lastError = message || '';
supported = false;
pageState = null;
if (pollTimer) {
clearInterval(pollTimer);
pollTimer = null;
}
$('engineName').textContent = settings ? QY.engineLabel(settings) : 'Google 翻译';
document.querySelectorAll('.seg-btn').forEach((btn) => {
btn.classList.remove('active');
btn.disabled = true;
});
$('autoRow').classList.add('hidden');
if ($('excludeRow')) $('excludeRow').classList.add('hidden');
$('statusDot').className = 'dot';
$('statusText').textContent = message || '此页面不支持翻译';
$('mainAction').textContent = '翻译此页';
$('mainAction').disabled = true;
$('mainAction').dataset.action = 'none';
$('errorBox').hidden = true;
}
async function refresh() {
if (!tab || !supported) return;
const resp = await sendTab(tab.id, { type: 'QY_GET_STATE' });
if (resp && resp.ok) {
pageState = resp.state;
render();
}
}
async function onMainAction() {
const action = $('mainAction').dataset.action;
if (!tab || !supported || !action || action === 'none') return;
$('mainAction').disabled = true;
if (action === 'restore') await sendTab(tab.id, { type: 'QY_RESTORE' });
else await sendTab(tab.id, { type: 'QY_TRANSLATE_PAGE' });
setTimeout(refresh, 100);
}
async function onModeClick(btn) {
if (!pageState || btn.disabled) return;
const mode = btn.dataset.mode === 'only' ? 'only' : 'bilingual';
pageState.mode = mode;
settings.mode = mode;
chrome.storage.local.set({ mode });
render();
await sendTab(tab.id, { type: 'QY_SET_MODE', mode });
}
async function onAutoSite() {
if (!pageState) return;
const host = pageHost();
if (!host) return;
const list = Array.isArray(settings.autoSites) ? settings.autoSites.slice() : [];
const excluded = Array.isArray(settings.excludedSites) ? settings.excludedSites.slice() : [];
const index = list.indexOf(host);
let enabled = false;
if (index >= 0) list.splice(index, 1);
else {
list.push(host);
enabled = true;
const exIdx = excluded.indexOf(host);
if (exIdx >= 0) excluded.splice(exIdx, 1);
}
settings.autoSites = list;
settings.excludedSites = excluded;
chrome.storage.local.set({ autoSites: list, excludedSites: excluded });
render();
const info = pageState.pageInfo || {};
if (enabled && !pageState.translated && !pageState.translating && !info.isChinese) {
await sendTab(tab.id, { type: 'QY_TRANSLATE_PAGE' });
setTimeout(refresh, 120);
}
}
async function onExcludeSite() {
if (!pageState) return;
const host = pageHost();
if (!host) return;
const excluded = Array.isArray(settings.excludedSites) ? settings.excludedSites.slice() : [];
const autoList = Array.isArray(settings.autoSites) ? settings.autoSites.slice() : [];
const idx = excluded.indexOf(host);
if (idx >= 0) excluded.splice(idx, 1);
else {
excluded.push(host);
const aIdx = autoList.indexOf(host);
if (aIdx >= 0) autoList.splice(aIdx, 1);
}
settings.excludedSites = excluded;
settings.autoSites = autoList;
chrome.storage.local.set({ excludedSites: excluded, autoSites: autoList });
render();
}
function bind() {
$('mainAction').addEventListener('click', onMainAction);
document.querySelectorAll('.seg-btn').forEach((btn) => {
btn.addEventListener('click', () => onModeClick(btn));
});
$('autoSite').addEventListener('click', onAutoSite);
if ($('excludeSite')) $('excludeSite').addEventListener('click', onExcludeSite);
if ($('sceneSelect')) {
$('sceneSelect').addEventListener('change', () => {
const val = $('sceneSelect').value;
if (!QY.SCENES.includes(val)) return;
settings.scene = val;
chrome.storage.local.set({ scene: val });
render();
});
}
if ($('sensitiveToggle')) {
$('sensitiveToggle').addEventListener('click', () => {
const next = !settings.sensitiveFilterEnabled;
settings.sensitiveFilterEnabled = next;
chrome.storage.local.set({ sensitiveFilterEnabled: next });
render();
});
}
const openOptions = () => {
chrome.runtime.openOptionsPage();
window.close();
};
$('openOptions').addEventListener('click', openOptions);
$('engineBtn').addEventListener('click', openOptions);
if ($('openSidePanel')) {
$('openSidePanel').addEventListener('click', async () => {
if (tab && tab.id && chrome.sidePanel && chrome.sidePanel.open) {
try {
await chrome.sidePanel.open({ tabId: tab.id });
} catch (e) {
}
}
window.close();
});
}
if ($('startCropBtn')) {
$('startCropBtn').addEventListener('click', async () => {
if (tab && tab.id) {
chrome.runtime.sendMessage({ type: 'QY_START_CROP', tabId: tab.id });
}
window.close();
});
}
if ($('toggleSubtitleBtn')) {
$('toggleSubtitleBtn').addEventListener('click', async () => {
if (tab && tab.id) {
chrome.runtime.sendMessage({ type: 'QY_SUBTITLE_TOGGLE', tabId: tab.id });
}
window.close();
});
}
}
async function init() {
bind();
settings = await QY.getSettings();
const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
tab = tabs[0];
if (!tab || !isSupported(tab.url)) {
renderUnsupported();
return;
}
pageState = await ensureContent();
if (!pageState) {
renderUnsupported('无法连接页面，请刷新后重试');
return;
}
supported = true;
render();
pollTimer = setInterval(refresh, 400);
}
window.addEventListener('pagehide', () => {
if (pollTimer) clearInterval(pollTimer);
});
document.addEventListener('DOMContentLoaded', init);
