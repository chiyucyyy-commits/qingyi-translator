const $ = (id) => document.getElementById(id);
let settings = null;
let currentTabId = null;
let currentTabUrl = '';
let currentTitle = '';
let detectedScene = 'general';
let pageItems = [];
let loadSession = 0;
let lastClipText = '';
let lastWorkResult = null;
let readingScale = 1;
let syncingScroll = false;

function sendTab(tabId, message) {
return new Promise((resolve) => {
chrome.tabs.sendMessage(tabId, message, (resp) => {
if (chrome.runtime.lastError) resolve(null);
else resolve(resp);
});
});
}
function sendRuntime(message) {
return new Promise((resolve) => {
chrome.runtime.sendMessage(message, (resp) => {
if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
else resolve(resp || { ok: false, error: '无响应' });
});
});
}
function isPdfUrl(url) {
const u = String(url || '').toLowerCase();
return u.endsWith('.pdf') || u.includes('.pdf?') || u.includes('.pdf#') || u.startsWith('chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai');
}
function isSupportedUrl(url) {
return /^https?:\/\//i.test(String(url || '')) && !isPdfUrl(url);
}
function switchTab(name) {
const isPage = name === 'page';
$('tabBtnPage').classList.toggle('active', isPage);
$('tabBtnWork').classList.toggle('active', !isPage);
$('viewPage').hidden = !isPage;
$('viewWork').hidden = isPage;
}
function findBlock(listId, pid) {
if (!pid) return null;
return document.querySelector('#' + listId + ' .sp-block[data-pid="' + CSS.escape(pid) + '"]');
}
function renderPlaceholder(container, text) {
container.innerHTML = '';
const hint = document.createElement('div');
hint.className = 'reader-placeholder';
hint.textContent = text;
container.appendChild(hint);
}
function makeBlock(item, side) {
const block = document.createElement('div');
const isHeading = /^H[1-6]$/.test(item.tag || '');
const pending = side === 'dst' && !item.translation;
block.className = 'sp-block' + (isHeading ? ' heading' : '') + (pending ? ' pending' : '');
block.dataset.pid = item.pid;
const textEl = document.createElement('div');
textEl.className = side === 'src' ? 'src-text' : 'dst-text';
textEl.textContent = side === 'src' ? item.text : (item.translation || '等待翻译…');
block.appendChild(textEl);
block.title = side === 'src' ? '点击定位原网页段落' : '点击定位对应原文';
block.addEventListener('click', () => {
highlightPair(item.pid);
if (currentTabId) sendTab(currentTabId, { type: 'QY_SP_SCROLL_TO', pid: item.pid });
if (side === 'src') scrollBlockInPane('dstPane', item.pid);
else scrollBlockInPane('srcPane', item.pid);
});
return block;
}
function renderPageList() {
const srcList = $('srcList');
const dstList = $('dstList');
srcList.innerHTML = '';
dstList.innerHTML = '';
if (!pageItems.length) {
renderPlaceholder(srcList, '点击「全文翻译」后，在此显示网页标题与正文段落。');
renderPlaceholder(dstList, '中文译文会按对应段落显示在这里。');
$('exportPageBtn').disabled = true;
return;
}
pageItems.forEach((item) => {
srcList.appendChild(makeBlock(item, 'src'));
dstList.appendChild(makeBlock(item, 'dst'));
});
$('exportPageBtn').disabled = !pageItems.some((i) => i.translation);
}
function highlightPair(pid) {
document.querySelectorAll('.sp-block.active').forEach((el) => el.classList.remove('active'));
if (!pid) return;
['srcList', 'dstList'].forEach((listId) => {
const block = findBlock(listId, pid);
if (block) block.classList.add('active');
});
}
function scrollBlockInPane(paneId, pid) {
const pane = $(paneId);
const listId = paneId === 'srcPane' ? 'srcList' : 'dstList';
const block = findBlock(listId, pid);
if (!pane || !block) return;
const paneRect = pane.getBoundingClientRect();
const blockRect = block.getBoundingClientRect();
const top = pane.scrollTop + (blockRect.top - paneRect.top) - (pane.clientHeight - blockRect.height) / 2;
pane.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
}
function syncPaneScroll(sourcePane, targetPane) {
if (!$('syncScrollToggle').checked || syncingScroll) return;
const srcMax = sourcePane.scrollHeight - sourcePane.clientHeight;
const dstMax = targetPane.scrollHeight - targetPane.clientHeight;
if (srcMax <= 0 || dstMax <= 0) return;
const ratio = sourcePane.scrollTop / srcMax;
syncingScroll = true;
targetPane.scrollTop = Math.round(dstMax * ratio);
requestAnimationFrame(() => { syncingScroll = false; });
}
function setReadingScale(next) {
readingScale = Math.min(1.4, Math.max(0.85, Math.round(next * 20) / 20));
$('viewPage').style.setProperty('--reader-scale', String(readingScale));
$('zoomResetBtn').textContent = Math.round(readingScale * 100) + '%';
}
function updateOnlyTransMode() {
$('readerBody').classList.toggle('dst-only', $('onlyTransToggle').checked);
}
async function ensureTabContent(tabId) {
let resp = await sendTab(tabId, { type: 'QY_SP_EXTRACT' });
if (resp && resp.ok) return resp;
try {
await chrome.scripting.executeScript({ target: { tabId }, files: ['src/shared.js', 'src/content.js'] });
await new Promise((r) => setTimeout(r, 120));
resp = await sendTab(tabId, { type: 'QY_SP_EXTRACT' });
return resp && resp.ok ? resp : null;
} catch (e) {
return null;
}
}
async function syncActiveTab() {
const prevTabId = currentTabId;
if (prevTabId) sendTab(prevTabId, { type: 'QY_SP_WATCH', enabled: false });
loadSession += 1;
const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
const tab = tabs && tabs[0];
currentTabId = tab ? tab.id : null;
currentTabUrl = tab ? (tab.url || '') : '';
currentTitle = tab ? (tab.title || currentTabUrl) : '无活动标签页';
pageItems = [];
renderPageList();
$('pageTitle').textContent = currentTitle;
const pdf = isPdfUrl(currentTabUrl);
$('pdfBanner').hidden = !pdf;
if (!tab || !isSupportedUrl(currentTabUrl)) {
$('extractBtn').disabled = true;
$('sceneBadge').textContent = pdf ? 'PDF 文档' : '不可用';
$('pageStatus').textContent = pdf ? '请切换至「精翻 / PDF」使用剪贴板桥接' : '当前页面不支持自动提取，可切换至「精翻 / PDF」手动粘贴翻译';
return;
}
$('extractBtn').disabled = false;
$('pageStatus').textContent = '点击「全文翻译」提取正文，左右双栏对照显示';
const probe = await sendTab(currentTabId, { type: 'QY_GET_STATE' });
if (probe && probe.ok && probe.state && probe.state.pageInfo) {
detectedScene = probe.state.pageInfo.detectedScene || 'general';
$('sceneBadge').textContent = '识别：' + QY.sceneLabel(detectedScene);
} else {
$('sceneBadge').textContent = '自动检测';
}
}
async function runPageExtractAndTranslate() {
if (!currentTabId) return;
const session = ++loadSession;
$('extractBtn').disabled = true;
$('pageStatus').textContent = '正在提取正文段落…';
const extracted = await ensureTabContent(currentTabId);
if (session !== loadSession) return;
if (!extracted || !extracted.ok) {
$('extractBtn').disabled = false;
$('pageStatus').textContent = '无法读取该页面内容，请刷新页面或改用「精翻 / PDF」';
return;
}
currentTitle = extracted.title || currentTitle;
detectedScene = extracted.detectedScene || 'general';
$('pageTitle').textContent = currentTitle;
$('pageTitle').title = currentTitle;
$('sceneBadge').textContent = '识别：' + QY.sceneLabel(detectedScene);
pageItems = (extracted.items || []).map((item) => ({
pid: item.pid,
tag: item.tag,
text: item.text,
translation: item.existingTranslation || ''
}));
renderPageList();
$('srcPane').scrollTop = 0;
$('dstPane').scrollTop = 0;
sendTab(currentTabId, { type: 'QY_SP_WATCH', enabled: true });
const need = pageItems.filter((item) => !item.translation);
if (!need.length) {
$('pageStatus').textContent = pageItems.length ? '已同步 ' + pageItems.length + ' 段译文' : '页面暂无可翻译的外文正文段落';
$('extractBtn').disabled = false;
return;
}
const chosenScene = $('pageScene').value === 'auto' ? detectedScene : $('pageScene').value;
let done = pageItems.length - need.length;
const total = pageItems.length;
$('pageStatus').textContent = '正在翻译 ' + done + ' / ' + total + ' 段';
const batchSize = 8;
for (let i = 0; i < need.length; i += batchSize) {
if (session !== loadSession) return;
const slice = need.slice(i, i + batchSize);
const resp = await sendRuntime({
type: 'QY_TRANSLATE',
texts: slice.map((s) => s.text),
scene: chosenScene,
pageContext: { title: currentTitle }
});
if (session !== loadSession) return;
if (resp && resp.ok && Array.isArray(resp.results)) {
slice.forEach((item, k) => {
item.translation = resp.results[k] || '';
const block = findBlock('dstList', item.pid);
if (block && item.translation) {
block.classList.remove('pending');
const dstText = block.querySelector('.dst-text');
if (dstText) dstText.textContent = item.translation;
}
});
done += slice.length;
$('pageStatus').textContent = '正在翻译 ' + done + ' / ' + total + ' 段';
$('exportPageBtn').disabled = false;
} else {
$('pageStatus').textContent = (resp && resp.error) || '部分段落翻译失败';
break;
}
}
if (session === loadSession) {
$('pageStatus').textContent = '已完成 ' + done + ' / ' + total + ' 段 · 点击左侧原文可定位网页';
$('extractBtn').disabled = false;
}
}
function exportMarkdown(filename, title, pairs) {
const lines = ['# ' + (title || '轻译双语笔记'), ''];
pairs.forEach((p) => {
if (!p.src && !p.dst) return;
lines.push('> ' + String(p.src || '').replace(/\r?\n/g, ' '));
lines.push('');
lines.push(String(p.dst || ''));
lines.push('');
});
const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
a.href = url;
a.download = filename;
a.click();
setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function runWorkbenchTranslate() {
const text = $('workInput').value.trim();
if (!text) return;
$('workTranslateBtn').disabled = true;
$('workOutput').textContent = '正在翻译…';
$('checkBar').hidden = true;
const scene = $('workScene').value || 'academic';
const refine = $('refineToggle').checked;
const resp = await sendRuntime({
type: 'QY_REFINE_TRANSLATE',
text,
scene,
refine,
pageContext: { title: currentTitle }
});
$('workTranslateBtn').disabled = false;
if (!resp || !resp.ok) {
$('workOutput').textContent = (resp && resp.error) || '翻译失败，请检查引擎配置';
$('workCopyBtn').disabled = true;
$('workExportBtn').disabled = true;
return;
}
lastWorkResult = { src: text, dst: resp.translation, checks: resp.checks, refined: resp.refined };
$('workOutput').textContent = resp.translation;
$('workCopyBtn').disabled = false;
$('workExportBtn').disabled = false;
const c = resp.checks || { missingNumbers: [], missingCitations: [], missingTerms: [] };
const issues = [];
if (c.missingNumbers && c.missingNumbers.length) issues.push('数字缺失：' + c.missingNumbers.join(', '));
if (c.missingCitations && c.missingCitations.length) issues.push('引用缺失：' + c.missingCitations.join(', '));
if (c.missingTerms && c.missingTerms.length) issues.push('术语未命中：' + c.missingTerms.join('；'));
$('checkBar').hidden = false;
if (!issues.length) {
$('checkBar').className = 'check-bar ok';
$('checkBar').textContent = (resp.refined ? '两步精翻复核完成 · ' : '') + '确定性校验通过（数字 / 引用 / 术语 100% 一致）';
} else {
$('checkBar').className = 'check-bar warn';
$('checkBar').textContent = '校验提醒：' + issues.join(' | ');
}
}
async function readClipboardAndTranslate(fromFocus) {
try {
const clip = QY.normalizeSpace(await navigator.clipboard.readText());
if (!clip || clip.length < 2) return;
if (fromFocus && clip === lastClipText) return;
if (fromFocus && QY.isMostlyChinese(clip)) return;
lastClipText = clip;
$('workInput').value = clip;
await runWorkbenchTranslate();
} catch (e) {
if (!fromFocus) $('workOutput').textContent = '无法读取剪贴板，请直接 Ctrl+V 粘贴到上方输入框';
}
}
function bind() {
$('tabBtnPage').addEventListener('click', () => switchTab('page'));
$('tabBtnWork').addEventListener('click', () => switchTab('work'));
$('goPdfBridge').addEventListener('click', () => switchTab('work'));
$('extractBtn').addEventListener('click', runPageExtractAndTranslate);
$('exportPageBtn').addEventListener('click', () => {
exportMarkdown('qingyi-page-notes.md', currentTitle, pageItems.map((i) => ({ src: i.text, dst: i.translation })));
});
$('syncScrollToggle').addEventListener('change', () => {
if ($('syncScrollToggle').checked) syncPaneScroll($('srcPane'), $('dstPane'));
});
$('onlyTransToggle').addEventListener('change', updateOnlyTransMode);
$('zoomOutBtn').addEventListener('click', () => setReadingScale(readingScale - 0.05));
$('zoomInBtn').addEventListener('click', () => setReadingScale(readingScale + 0.05));
$('zoomResetBtn').addEventListener('click', () => setReadingScale(1));
$('srcPane').addEventListener('scroll', () => syncPaneScroll($('srcPane'), $('dstPane')), { passive: true });
$('dstPane').addEventListener('scroll', () => syncPaneScroll($('dstPane'), $('srcPane')), { passive: true });
$('workTranslateBtn').addEventListener('click', runWorkbenchTranslate);
$('pasteTranslateBtn').addEventListener('click', () => readClipboardAndTranslate(false));
$('autoClipToggle').addEventListener('change', async () => {
if ($('autoClipToggle').checked) {
try {
const granted = await chrome.permissions.request({ permissions: ['clipboardRead'] });
if (!granted) $('autoClipToggle').checked = false;
} catch (e) {
$('autoClipToggle').checked = false;
}
}
});
window.addEventListener('focus', () => {
if (!$('viewWork').hidden && $('autoClipToggle').checked) {
readClipboardAndTranslate(true);
}
});
$('workCopyBtn').addEventListener('click', async () => {
if (!lastWorkResult || !lastWorkResult.dst) return;
try { await navigator.clipboard.writeText(lastWorkResult.dst); } catch (e) {}
$('workCopyBtn').textContent = '已复制';
setTimeout(() => { $('workCopyBtn').textContent = '复制'; }, 1200);
});
$('workExportBtn').addEventListener('click', () => {
if (!lastWorkResult) return;
exportMarkdown('qingyi-refine-note.md', '精翻对照笔记', [{ src: lastWorkResult.src, dst: lastWorkResult.dst }]);
});
chrome.runtime.onMessage.addListener((msg, sender) => {
if (msg && msg.type === 'QY_SP_ACTIVE_PID' && sender && sender.tab && sender.tab.id === currentTabId) {
highlightPair(msg.pid);
}
});
chrome.tabs.onActivated.addListener(() => syncActiveTab());
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
if (tabId === currentTabId && changeInfo.status === 'complete') syncActiveTab();
});
}
async function init() {
settings = await QY.getSettings();
bind();
await syncActiveTab();
}
document.addEventListener('DOMContentLoaded', init);
