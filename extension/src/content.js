(() => {
if (window.__QINGYI_LOADED__) return;
window.__QINGYI_LOADED__ = true;
const QY = globalThis.QY;
if (!QY) return;
const { getSettings, isMostlyChinese, normalizeSpace, normalizeColor } = QY;
const EXCLUDED_SELECTOR = 'script,style,noscript,template,code,pre,kbd,samp,textarea,select,option,svg,canvas,math,iframe,object,embed,video,audio,[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"],[translate="no"],.notranslate,[aria-hidden="true"],[data-qy]';
const EXCLUDE_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'CODE', 'PRE', 'KBD', 'SAMP', 'TEXTAREA', 'SELECT', 'OPTION', 'SVG', 'CANVAS', 'MATH', 'IFRAME', 'OBJECT', 'EMBED', 'VIDEO', 'AUDIO', 'MAP', 'AREA', 'BR']);
const INTERACTIVE_TAGS = new Set(['BUTTON', 'SUMMARY', 'LABEL', 'LEGEND', 'A']);
const INLINE_TEXT_TAGS = new Set(['A', 'SPAN', 'B', 'STRONG', 'EM', 'I', 'U', 'S', 'SMALL', 'MARK', 'SUB', 'SUP', 'TIME', 'ABBR', 'CITE', 'Q', 'BDI', 'BDO', 'DFN', 'INS', 'DEL', 'RUBY', 'RT', 'RP']);
const BLOCK_DISPLAYS = new Set(['block', 'flex', 'grid', 'list-item', 'table-cell', 'table-caption', 'table-row', 'table-header-group', 'table-row-group', 'table-footer-group', 'flow-root']);
const LAZY_MIN_UNITS = 24;
const VIEWPORT_MARGIN_SCREENS = 1.2;
const state = {
settings: null,
mode: 'bilingual',
targetLang: 'zh-CN',
transColor: '#000000',
translating: false,
translated: false,
session: 0,
units: [],
unitMap: new WeakMap(),
pending: [],
pendingSet: new WeakSet(),
pendingScan: false,
observedBody: null,
progress: { done: 0, total: 0, failed: 0 },
error: '',
errorShown: false,
pageInfo: null,
observer: null,
autoAttempted: false,
toastDismissed: false,
timing: { detectMs: 0, collectMs: 0, translateMs: 0, totalMs: 0 }
};
let domTimer = null;
let pageStyleEl = null;
let toast = null;
let toastHideTimer = null;
let selHost = null;
let selCard = null;
let selText = null;
let selCopy = null;
let selToken = 0;
let selCurrent = '';
let selVisible = false;
let pendingObserver = null;
let deferredTimer = 0;
function sendMessageSafe(message) {
return new Promise((resolve, reject) => {
try {
chrome.runtime.sendMessage(message, (resp) => {
const err = chrome.runtime.lastError;
if (err) reject(new Error(err.message || 'runtime error'));
else resolve(resp);
});
} catch (e) {
reject(e);
}
});
}
function sendBadge(text) {
try {
chrome.runtime.sendMessage({ type: 'QY_BADGE', text: text || '' }, () => {
void chrome.runtime.lastError;
});
} catch (e) {
}
}
function hasLetters(text) {
return /\p{L}/u.test(String(text || ''));
}
function countLetters(text) {
const m = String(text || '').match(/\p{L}/gu);
return m ? m.length : 0;
}
function isVisible(el) {
if (!el || !el.isConnected) return false;
if (el.hidden) return false;
const cs = getComputedStyle(el);
if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
if (parseFloat(cs.opacity) === 0) return false;
const rect = el.getBoundingClientRect();
return Math.max(rect.width, rect.height) > 1;
}
function isCompactUnit(el) {
const text = normalizeSpace(el.textContent || '');
if (!text || text.length > 28) return false;
const tag = el.tagName;
if (/^H[1-6]$/.test(tag)) return false;
const cs = getComputedStyle(el);
if (cs.display.startsWith('table-')) return false;
const role = (el.getAttribute('role') || '').toLowerCase();
if (INTERACTIVE_TAGS.has(tag) || role === 'button' || role === 'tab' || role === 'menuitem' || role === 'link') return true;
if (cs.whiteSpace === 'nowrap') return true;
const rect = el.getBoundingClientRect();
if (rect.width < 120 && text.length <= 12) return true;
if (text.length <= 20 && el.querySelector('a, button, [role="button"], [role="link"]')) return true;
let anc = el.parentElement;
for (let i = 0; anc && i < 3; i += 1, anc = anc.parentElement) {
const atag = anc.tagName;
const arole = (anc.getAttribute('role') || '').toLowerCase();
if (INTERACTIVE_TAGS.has(atag) || arole === 'button' || arole === 'tab' || arole === 'menuitem' || arole === 'link' || atag === 'NAV' || atag === 'HEADER' || atag === 'FOOTER' || atag === 'SUMMARY') return true;
}
const parent = el.parentElement;
if (!parent) return false;
const pcs = getComputedStyle(parent);
if ((pcs.display === 'flex' || pcs.display === 'inline-flex' || pcs.display === 'grid' || pcs.display === 'inline-grid') && rect.width < 180) return true;
return false;
}
function isCandidate(el) {
const tag = el.tagName;
if (EXCLUDE_TAGS.has(tag)) return false;
const display = getComputedStyle(el).display;
if (display === 'none' || display === 'contents') return false;
if (BLOCK_DISPLAYS.has(display)) return true;
if (INTERACTIVE_TAGS.has(tag) && display !== 'inline') return true;
return false;
}
function hasBlockChild(el) {
for (const child of el.children) {
if (child.hasAttribute('data-qy')) continue;
const tag = child.tagName;
if (EXCLUDE_TAGS.has(tag)) continue;
if (!hasLetters(child.textContent)) continue;
const cs = getComputedStyle(child);
const display = cs.display;
if (display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') continue;
if (display === 'contents' || display === 'inline') continue;
if (display.startsWith('inline')) {
if (INTERACTIVE_TAGS.has(tag) && display !== 'inline') return true;
continue;
}
if (tag !== 'A' && INLINE_TEXT_TAGS.has(tag) && !hasBlockChild(child)) continue;
return true;
}
return false;
}
function extractUnit(el) {
let buf = '';
const placeholders = [];
const walk = (node) => {
if (node.nodeType === Node.TEXT_NODE) {
buf += node.nodeValue || '';
return;
}
if (node.nodeType !== Node.ELEMENT_NODE) return;
const tag = node.tagName;
if (node.hasAttribute('data-qy')) return;
if (tag === 'BR') {
buf += ' ';
return;
}
if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP' || node.getAttribute('translate') === 'no' || node.classList.contains('notranslate')) {
const raw = normalizeSpace(node.textContent || '');
if (!raw) return;
const idx = placeholders.length;
placeholders.push(raw);
buf += ' [[QY' + idx + ']] ';
return;
}
if (!hasLetters(node.textContent || '')) return;
if (EXCLUDE_TAGS.has(tag)) return;
const cs = getComputedStyle(node);
if (cs.display === 'none') return;
if (node !== el && cs.display !== 'contents' && !cs.display.startsWith('inline') && !INLINE_TEXT_TAGS.has(tag)) return;
for (const child of node.childNodes) walk(child);
};
for (const child of el.childNodes) walk(child);
return { text: normalizeSpace(buf), placeholders };
}
function shouldTranslate(text) {
const plain = String(text || '').replace(/\[\[\s*QY\d+\s*\]\]/g, ' ').trim();
if (plain.length < 2) return false;
if (countLetters(plain) < 2) return false;
if (isMostlyChinese(plain)) return false;
return true;
}
function inlineLinkNeedsOwnUnit(el) {
const parent = el.parentElement;
if (!parent || parent === document.body) return false;
return isCandidate(parent) && hasBlockChild(parent);
}
function collectUnits(root) {
const scope = root && root.querySelectorAll ? root : document.body;
const result = [];
if (!scope) return result;
const els = [];
const chosen = new Set();
if (scope.nodeType === 1 && scope !== document.body) els.push(scope);
scope.querySelectorAll('*').forEach((el) => els.push(el));
for (const el of els) {
if (!(el instanceof HTMLElement)) continue;
if (el.hasAttribute('data-qy') || el.hasAttribute('data-qy-unit')) continue;
if (state.unitMap.has(el)) continue;
if (state.pendingSet.has(el)) continue;
if (el.closest('[data-qy-unit]')) continue;
let covered = false;
let anc = el.parentElement;
while (anc && anc !== document.body) {
if (chosen.has(anc)) {
covered = true;
break;
}
anc = anc.parentElement;
}
if (covered) continue;
if (el.closest(EXCLUDED_SELECTOR)) continue;
if (!el.textContent || !hasLetters(el.textContent)) continue;
const inlineLink = el.tagName === 'A' && getComputedStyle(el).display === 'inline';
if (!isCandidate(el) && !(inlineLink && inlineLinkNeedsOwnUnit(el))) continue;
if (!isVisible(el)) continue;
if (hasBlockChild(el)) {
const directNodes = [];
for (const node of el.childNodes) {
if (node.nodeType === Node.TEXT_NODE && hasLetters(node.nodeValue || '')) directNodes.push(node);
}
if (!directNodes.length) continue;
if (!shouldTranslate(normalizeSpace(directNodes.map((node) => node.nodeValue || '').join(' ')))) continue;
const wrap = document.createElement('span');
wrap.setAttribute('data-qy-direct', '');
el.insertBefore(wrap, directNodes[0]);
directNodes.forEach((node) => wrap.appendChild(node));
const directData = extractUnit(wrap);
if (!shouldTranslate(directData.text)) {
while (wrap.firstChild) el.insertBefore(wrap.firstChild, wrap);
wrap.remove();
continue;
}
chosen.add(wrap);
result.push({ el: wrap, text: directData.text, placeholders: directData.placeholders, transEl: null, origNodes: null });
continue;
}
const data = extractUnit(el);
if (!shouldTranslate(data.text)) continue;
chosen.add(el);
result.push({ el, text: data.text, placeholders: data.placeholders, transEl: null, origNodes: null });
}
return result;
}
function unitViewportDistance(el) {
if (!el || !el.isConnected) return Infinity;
const rect = el.getBoundingClientRect();
const vh = window.innerHeight || document.documentElement.clientHeight || 800;
if (rect.bottom < 0) return -rect.bottom;
if (rect.top > vh) return rect.top - vh;
return 0;
}
function isInViewportZone(el) {
if (!el || !el.isConnected) return false;
const rect = el.getBoundingClientRect();
if (rect.width === 0 && rect.height === 0) return false;
const vh = window.innerHeight || document.documentElement.clientHeight || 800;
const margin = Math.max(240, vh * VIEWPORT_MARGIN_SCREENS);
return rect.bottom >= -margin && rect.top <= vh + margin;
}
function splitUnits(units) {
if (units.length <= LAZY_MIN_UNITS) return { immediate: units.slice(), deferred: [] };
const immediate = [];
const deferred = [];
units.forEach((unit) => {
if (isInViewportZone(unit.el)) immediate.push(unit);
else deferred.push(unit);
});
if (!immediate.length) {
const ranked = units.map((unit) => ({ unit, distance: unitViewportDistance(unit.el) })).sort((a, b) => a.distance - b.distance);
const picked = new Set(ranked.slice(0, Math.min(8, ranked.length)).map((item) => item.unit));
immediate.length = 0;
deferred.length = 0;
units.forEach((unit) => {
if (picked.has(unit)) immediate.push(unit);
else deferred.push(unit);
});
}
return { immediate, deferred };
}
function ensurePendingObserver() {
if (pendingObserver || typeof IntersectionObserver === 'undefined') return pendingObserver;
pendingObserver = new IntersectionObserver((entries) => {
for (const entry of entries) {
if (entry.isIntersecting) {
scheduleDeferredFlush();
break;
}
}
}, { root: null, rootMargin: '120% 0px 120% 0px', threshold: 0 });
return pendingObserver;
}
function markPending(units) {
if (!units.length) return;
const observer = ensurePendingObserver();
units.forEach((unit) => {
state.pending.push(unit);
state.pendingSet.add(unit.el);
if (observer) observer.observe(unit.el);
});
}
function prunePending() {
const live = [];
state.pending.forEach((unit) => {
const ok = unit.el && unit.el.isConnected && !state.unitMap.has(unit.el);
if (ok) live.push(unit);
else if (pendingObserver && unit.el) {
try {
pendingObserver.unobserve(unit.el);
} catch (e) {
}
}
});
state.pending = live;
return live.length;
}
function clearPending() {
if (pendingObserver) {
pendingObserver.disconnect();
pendingObserver = null;
}
state.pending = [];
state.pendingSet = new WeakSet();
}
function unwrapDirect(el) {
if (!el || !el.hasAttribute || !el.hasAttribute('data-qy-direct')) return;
const parent = el.parentNode;
if (parent) {
while (el.firstChild) parent.insertBefore(el.firstChild, el);
}
el.remove();
}
function pruneUnits(resetAll) {
if (resetAll) {
state.units = [];
state.unitMap = new WeakMap();
state.progress = { done: 0, total: 0, failed: 0 };
return;
}
const live = [];
state.units.forEach((unit) => {
const elOk = unit.el && unit.el.isConnected;
const transOk = unit.transEl && unit.transEl.isConnected;
if (elOk && transOk) live.push(unit);
else if (elOk) {
state.unitMap.delete(unit.el);
state.pendingSet.delete(unit.el);
unit.el.removeAttribute('data-qy-unit');
unit.el.classList.remove('qy-only', 'qy-flex', 'qy-grid', 'qy-compact', 'qy-compact-grid');
if (!transOk) unwrapDirect(unit.el);
} else {
state.unitMap.delete(unit.el);
}
});
state.units = live;
}
function syncProgress() {
state.progress.done = state.units.length;
state.progress.total = state.units.length + state.pending.length + state.progress.failed;
}
function scheduleRescan(delay) {
clearTimeout(domTimer);
domTimer = setTimeout(() => {
if (state.translated && !state.translating) translateNewContent();
}, delay || 450);
}
function scheduleDeferredFlush() {
if (deferredTimer || !state.translated || state.translating || !state.pending.length) return;
deferredTimer = setTimeout(() => {
deferredTimer = 0;
flushDeferred();
}, 24);
}
async function getPageInfo() {
const bodyText = (document.body && document.body.innerText) || '';
const sample = normalizeSpace(bodyText.slice(0, 2400));
const langAttr = (document.documentElement.getAttribute('lang') || '').trim().toLowerCase();
let code = '';
try {
const detected = await new Promise((resolve) => {
if (!chrome.i18n || !chrome.i18n.detectLanguage) {
resolve(null);
return;
}
chrome.i18n.detectLanguage(sample, (result) => resolve(result));
});
if (detected && Array.isArray(detected.languages) && detected.languages.length) {
const top = detected.languages.find((item) => item.language && item.language !== 'und') || detected.languages[0];
if (top && top.language) code = top.language;
}
} catch (e) {
}
const kana = (sample.match(/[\u3040-\u30FF]/g) || []).length;
const hangul = (sample.match(/[\uAC00-\uD7AF]/g) || []).length;
const han = (sample.match(/[\u3400-\u9FFF]/g) || []).length;
const latin = (sample.match(/[A-Za-z]/g) || []).length;
const hanShare = han / Math.max(1, han + latin);
const zhAttr = langAttr.startsWith('zh');
let isChinese = false;
if (kana > 8) code = 'ja';
else if (hangul > 8) code = 'ko';
else if (han > 0 && kana === 0 && hangul === 0) {
if (zhAttr) isChinese = han >= 10 && QY.isMostlyChinese(sample);
else if (!langAttr || langAttr === 'und') isChinese = han >= 20 && hanShare >= 0.65;
else isChinese = han >= 80 && hanShare >= 0.8;
}
if (isChinese) {
if (!code || !code.toLowerCase().startsWith('zh')) code = langAttr && zhAttr ? langAttr : 'zh-CN';
} else if (!code || code.toLowerCase().startsWith('zh') || code === 'und') {
if (langAttr && langAttr !== 'und' && !zhAttr) code = langAttr;
else if (latin >= 20 || !langAttr) code = 'en';
}
if (!code) code = 'und';
return { code, name: QY.languageLabel(code), isChinese };
}
function detectDarkPage() {
let dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
try {
const solid = (rgb) => rgb && (rgb.length < 4 || rgb[3] > 0.2);
let rgb = parseRgb(getComputedStyle(document.body).backgroundColor);
if (!solid(rgb)) rgb = parseRgb(getComputedStyle(document.documentElement).backgroundColor);
if (solid(rgb)) dark = luminance(rgb) < 0.5;
} catch (e) {
}
return dark;
}
function transColorSetting() {
return normalizeColor(state.transColor) || '#000000';
}
function pageColor() {
const custom = transColorSetting();
if (custom === '#000000') return detectDarkPage() ? '#e6edf3' : '#000000';
return custom;
}
function pageStyleText() {
const color = pageColor();
return '[data-qy-unit] > .qy-trans{display:block;margin-top:.28em;color:' + color + ';font-family:inherit;font-size:inherit;font-weight:inherit;font-style:normal;line-height:inherit;letter-spacing:inherit;text-align:inherit;text-indent:0;white-space:normal;word-break:normal;overflow-wrap:break-word;text-wrap:pretty;opacity:.96;}[data-qy-unit].qy-compact{flex-direction:row!important;flex-wrap:nowrap!important;align-items:center;}[data-qy-unit].qy-compact-grid{display:flex!important;}[data-qy-unit].qy-compact > .qy-trans{display:inline-block;flex:0 1 auto;min-width:0;max-width:100%;margin:0 0 0 .35em;font-size:.94em;line-height:inherit;white-space:nowrap;text-wrap:normal;vertical-align:baseline;opacity:.94;overflow:hidden;text-overflow:ellipsis;}[data-qy-unit].qy-flex{flex-wrap:wrap!important;}[data-qy-unit].qy-flex > .qy-trans{flex:0 0 100%;width:100%;}[data-qy-unit].qy-grid > .qy-trans{grid-column:1 / -1;}';
}
function ensurePageStyle() {
if (!pageStyleEl || !pageStyleEl.isConnected) {
pageStyleEl = document.createElement('style');
pageStyleEl.id = 'qy-page-style';
pageStyleEl.setAttribute('data-qy', 'style');
(document.head || document.documentElement).appendChild(pageStyleEl);
}
pageStyleEl.textContent = pageStyleText();
}
function applyTransColor() {
if (pageStyleEl) pageStyleEl.textContent = pageStyleText();
const custom = transColorSetting();
for (const unit of state.units) {
if (!unit.transEl || !unit.transEl.isConnected) continue;
const color = custom === '#000000' ? pickUnitColor(unit.el) : custom;
if (color) unit.transEl.style.color = color;
else unit.transEl.style.removeProperty('color');
}
}
function removePageStyle() {
if (pageStyleEl && pageStyleEl.parentNode) pageStyleEl.parentNode.removeChild(pageStyleEl);
pageStyleEl = null;
}
function ensureToast() {
if (toast && toast.host.isConnected) return toast;
const host = document.createElement('div');
host.setAttribute('data-qy', 'toast');
host.style.cssText = 'position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:2147483647;pointer-events:none;';
const root = host.attachShadow({ mode: 'open' });
root.innerHTML = '<style>:host{all:initial}.pill{position:relative;display:flex;align-items:center;gap:8px;max-width:min(82vw,520px);padding:9px 10px 9px 14px;border-radius:999px;background:rgba(24,24,27,.94);color:#f9fafb;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.22);pointer-events:auto;overflow:hidden;box-sizing:border-box}.spinner{width:12px;height:12px;border:2px solid rgba(255,255,255,.28);border-top-color:#fff;border-radius:50%;animation:spin .8s linear infinite;flex:none}@keyframes spin{to{transform:rotate(360deg)}}.txt{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.act{display:none;border:0;background:transparent;color:#93c5fd;font:inherit;cursor:pointer;padding:0 0 0 4px;flex:none}.act:hover{text-decoration:underline}.close{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;margin-left:2px;padding:0;border:0;border-radius:50%;background:transparent;color:rgba(249,250,251,.72);font:16px/1 Arial,sans-serif;cursor:pointer;flex:none}.close:hover{background:rgba(255,255,255,.14);color:#fff}.bar{position:absolute;left:14px;right:14px;bottom:0;height:2px;background:rgba(255,255,255,.12);display:none}.bar i{display:block;height:100%;width:0;background:#60a5fa;transition:width .2s ease}.pill.progress .bar{display:block}.pill.done .spinner{display:none}.pill.done .act{display:inline}.pill.error .spinner{display:none}</style><div class="pill" role="status" aria-live="polite"><span class="spinner"></span><span class="txt"></span><button class="act" type="button"></button><button class="close" type="button" aria-label="隐藏提示" title="隐藏提示">×</button><div class="bar"><i></i></div></div>';
document.documentElement.appendChild(host);
const pill = root.querySelector('.pill');
const txt = root.querySelector('.txt');
const act = root.querySelector('.act');
const close = root.querySelector('.close');
const fill = root.querySelector('.bar i');
const spinner = root.querySelector('.spinner');
act.addEventListener('click', () => restoreAll());
close.addEventListener('click', (event) => {
event.stopPropagation();
state.toastDismissed = true;
hideToast();
});
toast = { host, root, pill, txt, act, close, fill, spinner };
return toast;
}
function showToast(text, opts) {
const options = opts || {};
if (state.toastDismissed) return;
const t = ensureToast();
if (toastHideTimer) clearTimeout(toastHideTimer);
t.pill.className = 'pill' + (options.variant ? ' ' + options.variant : '');
t.txt.textContent = text;
t.act.textContent = options.action || '';
t.act.style.display = options.action ? 'inline' : '';
if (options.variant === 'progress') t.fill.style.width = Math.max(0, Math.min(100, options.progress || 0)) + '%';
t.host.style.display = 'block';
t.host.style.visibility = 'visible';
if (options.duration) {
toastHideTimer = setTimeout(() => hideToast(), options.duration);
}
}
function hideToast() {
if (toastHideTimer) clearTimeout(toastHideTimer);
toastHideTimer = null;
if (toast && toast.host) toast.host.style.display = 'none';
}
function restorePlaceholders(text, placeholders) {
let out = String(text || '');
(placeholders || []).forEach((raw, i) => {
const re = new RegExp('\\[\\[\\s*QY' + i + '\\s*\\]\\]', 'gi');
const before = out;
out = out.replace(re, () => raw);
if (out === before && !out.includes(raw)) out = out + ' ' + raw;
});
out = out.replace(/\[\[\s*QY\d+\s*\]\]/gi, '');
return normalizeSpace(out);
}
function parseRgb(value) {
const m = String(value || '').match(/rgba?\(([^)]+)\)/);
if (!m) return null;
const parts = m[1].split(',').map((x) => parseFloat(x));
if (parts.length < 3) return null;
return parts;
}
function luminance(rgb) {
return (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
}
function ancestorBackground(el) {
let node = el.parentElement;
for (let i = 0; node && i < 16; i += 1, node = node.parentElement) {
const bg = parseRgb(getComputedStyle(node).backgroundColor);
if (bg && (bg.length < 4 || bg[3] > 0.35)) return luminance(bg);
}
return null;
}
function pickUnitColor(el) {
try {
const cs = getComputedStyle(el);
const bg = parseRgb(cs.backgroundColor);
if (bg && (bg.length < 4 || bg[3] > 0.35)) {
const lum = luminance(bg);
if (lum < 0.45) return '#9ec5ff';
if (lum > 0.6) return detectDarkPage() ? '#000000' : '';
}
const ancestorLum = ancestorBackground(el);
if (ancestorLum !== null) {
if (ancestorLum < 0.45) return detectDarkPage() ? '#8ab4ff' : '#9ec5ff';
if (ancestorLum > 0.6) return detectDarkPage() ? '#000000' : '';
}
const fg = parseRgb(cs.color);
if (fg && luminance(fg) > 0.65 && detectDarkPage()) return '#8ab4ff';
} catch (e) {
}
return '';
}
function applyTranslation(unit, translated) {
const el = unit.el;
if (!el || !el.isConnected || unit.transEl) return false;
const clean = normalizeSpace(translated);
if (!clean) return false;
if (clean === normalizeSpace(unit.text)) return false;
const trans = document.createElement('span');
trans.className = 'qy-trans';
trans.setAttribute('data-qy', 'trans');
trans.setAttribute('translate', 'no');
trans.setAttribute('lang', state.targetLang === 'zh-TW' ? 'zh-Hant' : 'zh-CN');
trans.textContent = clean;
const custom = transColorSetting();
const unitColor = custom === '#000000' ? pickUnitColor(el) : custom;
if (unitColor) trans.style.color = unitColor;
const compact = isCompactUnit(el);
if (compact) {
el.classList.add('qy-compact');
const display = getComputedStyle(el).display;
if (display === 'grid' || display === 'inline-grid') el.classList.add('qy-compact-grid');
} else {
const display = getComputedStyle(el).display;
if (display === 'flex' || display === 'inline-flex') el.classList.add('qy-flex');
else if (display === 'grid' || display === 'inline-grid') el.classList.add('qy-grid');
}
el.appendChild(trans);
unit.transEl = trans;
unit.origNodes = Array.from(el.childNodes).filter((n) => n !== trans);
el.setAttribute('data-qy-unit', '');
if (state.mode === 'only') {
unit.origNodes.forEach((n) => {
if (n.parentNode === el) el.removeChild(n);
});
el.classList.add('qy-only');
}
return true;
}
function buildQueue(units) {
const engine = (state.settings && state.settings.engine) || 'google';
if (engine === 'google') return units.map((unit) => [unit]);
const queue = [];
let current = [];
let length = 0;
for (const unit of units) {
const len = unit.text.length + 1;
if (current.length && (length + len > 1500 || current.length >= 12)) {
queue.push(current);
current = [];
length = 0;
}
current.push(unit);
length += len;
}
if (current.length) queue.push(current);
return queue;
}
async function runTranslation(units, session, opts) {
const options = opts || {};
const queue = buildQueue(units);
const engine = (state.settings && state.settings.engine) || 'google';
let next = 0;
const workerCount = Math.min(engine === 'google' ? 6 : 2, queue.length);
const worker = async () => {
while (session === state.session) {
const index = next;
next += 1;
if (index >= queue.length) return;
const batch = queue[index];
let resp;
const maxAttempts = engine === 'google' && batch.length === 1 ? 2 : 1;
for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
try {
resp = await sendMessageSafe({ type: 'QY_TRANSLATE', texts: batch.map((u) => u.text) });
} catch (e) {
resp = { ok: false, error: '翻译服务暂时不可用，请稍后重试' };
}
if (session !== state.session) return;
if (resp && resp.ok) break;
if (attempt + 1 < maxAttempts) await new Promise((resolve) => setTimeout(resolve, 1100 + Math.random() * 500));
}
if (!resp || !resp.ok) {
state.progress.failed += batch.length;
if (!state.errorShown) {
state.errorShown = true;
state.error = (resp && resp.error) || '翻译失败，请稍后重试';
showToast(state.error, { variant: 'error', duration: 6000 });
}
continue;
}
const results = Array.isArray(resp.results) ? resp.results : [];
batch.forEach((unit, k) => {
if (session !== state.session) return;
if (!unit.el || !unit.el.isConnected) return;
if (state.unitMap.has(unit.el)) return;
const restored = restorePlaceholders(results[k] || '', unit.placeholders || []);
const clean = normalizeSpace(restored);
if (!clean) {
state.progress.failed += 1;
} else if (clean === normalizeSpace(unit.text)) {
state.pendingSet.delete(unit.el);
} else if (applyTranslation(unit, clean)) {
state.unitMap.set(unit.el, unit);
state.units.push(unit);
state.pendingSet.delete(unit.el);
state.progress.done += 1;
} else {
state.progress.failed += 1;
}
});
if (!options.silent) {
showToast('正在翻译 ' + state.progress.done + ' / ' + state.progress.total, {
variant: 'progress',
progress: state.progress.total ? (state.progress.done / state.progress.total) * 100 : 0
});
}
}
};
await Promise.all(Array.from({ length: workerCount }, () => worker()));
}
async function translatePage(opts) {
const options = opts || {};
if (state.translating || state.translated) return;
state.toastDismissed = false;
state.error = '';
state.errorShown = false;
const tStart = performance.now();
const tDetect = performance.now();
state.pageInfo = await getPageInfo();
state.timing.detectMs = Math.round(performance.now() - tDetect);
if (state.pageInfo.isChinese) {
if (!options.silentIfChinese) showToast('页面已是中文', { variant: 'done', duration: 2200 });
return;
}
const tCollect = performance.now();
const found = collectUnits(document.body);
state.timing.collectMs = Math.round(performance.now() - tCollect);
if (!found.length) {
if (!options.silentIfChinese) showToast('没有发现需要翻译的外文内容', { variant: 'done', duration: 2200 });
return;
}
ensurePageStyle();
hideSelection();
const split = splitUnits(found);
state.session += 1;
const session = state.session;
state.translating = true;
state.pending = [];
state.pendingSet = new WeakSet();
state.pendingScan = false;
markPending(split.deferred);
state.progress = { done: 0, total: found.length, failed: 0 };
showToast('正在翻译 0 / ' + found.length, { variant: 'progress', progress: 0 });
sendBadge('…');
const tTrans = performance.now();
state.timing.translateMs = 0;
state.timing.totalMs = 0;
startObserver();
await runTranslation(split.immediate, session, { silent: false });
if (session !== state.session) return;
state.timing.translateMs = Math.round(performance.now() - tTrans);
state.timing.totalMs = Math.round(performance.now() - tStart);
state.translating = false;
pruneUnits();
prunePending();
syncProgress();
state.translated = state.units.length > 0;
if (state.translated) {
startObserver();
if (state.pendingScan) {
state.pendingScan = false;
scheduleRescan(180);
}
sendBadge('译');
if (state.progress.failed > 0) {
showToast('已翻译 ' + state.progress.done + ' 段，' + state.progress.failed + ' 段失败', { variant: 'done', action: '还原', duration: 7000 });
} else if (state.pending.length) {
showToast('已翻译 ' + state.progress.done + ' / ' + state.progress.total + ' 段', { variant: 'done', action: '还原', duration: 6000 });
} else {
showToast('已翻译 ' + state.progress.done + ' 段', { variant: 'done', action: '还原', duration: 5000 });
}
if (state.pending.length) scheduleDeferredFlush();
} else {
sendBadge('');
if (!state.error) showToast('翻译失败，请稍后重试', { variant: 'error', duration: 5000 });
}
}
async function flushDeferred() {
if (!state.translated || state.translating || !state.pending.length) return;
prunePending();
const ready = [];
const remain = [];
state.pending.forEach((unit) => {
if (isInViewportZone(unit.el)) ready.push(unit);
else remain.push(unit);
});
if (!ready.length) return;
state.pending = remain;
ready.forEach((unit) => {
if (pendingObserver) {
try {
pendingObserver.unobserve(unit.el);
} catch (e) {
}
}
});
const session = state.session;
state.translating = true;
ensurePageStyle();
showToast('正在翻译 ' + state.progress.done + ' / ' + state.progress.total, {
variant: 'progress',
progress: state.progress.total ? (state.progress.done / state.progress.total) * 100 : 0
});
await runTranslation(ready, session, { silent: false });
if (session !== state.session) return;
state.translating = false;
pruneUnits();
prunePending();
syncProgress();
if (state.pendingScan) {
state.pendingScan = false;
scheduleRescan(180);
}
if (state.progress.failed > 0 && state.progress.done > 0) {
showToast('已翻译 ' + state.progress.done + ' 段，' + state.progress.failed + ' 段失败', { variant: 'done', action: '还原', duration: 6000 });
} else if (state.pending.length) {
showToast('已翻译 ' + state.progress.done + ' / ' + state.progress.total + ' 段', { variant: 'done', action: '还原', duration: 4500 });
} else if (state.progress.done > 0) {
showToast('已翻译 ' + state.progress.done + ' 段', { variant: 'done', action: '还原', duration: 3500 });
}
if (state.pending.some((unit) => unit.el && unit.el.isConnected && isInViewportZone(unit.el))) scheduleDeferredFlush();
}
async function translateNewContent() {
if (!state.translated || state.translating) {
if (state.translated) state.pendingScan = true;
return;
}
state.pendingScan = false;
pruneUnits();
prunePending();
syncProgress();
const fresh = collectUnits(document.body);
if (!fresh.length) {
syncProgress();
return;
}
const split = splitUnits(fresh);
markPending(split.deferred);
state.progress.total += fresh.length;
const session = state.session;
state.translating = true;
ensurePageStyle();
showToast('正在翻译 ' + state.progress.done + ' / ' + state.progress.total, {
variant: 'progress',
progress: state.progress.total ? (state.progress.done / state.progress.total) * 100 : 0
});
await runTranslation(split.immediate, session, { silent: false });
if (session !== state.session) return;
state.translating = false;
pruneUnits();
prunePending();
syncProgress();
sendBadge('译');
if (state.pendingScan) {
state.pendingScan = false;
scheduleRescan(180);
}
if (state.progress.failed > 0 && state.progress.done > 0) {
showToast('已翻译 ' + state.progress.done + ' 段，' + state.progress.failed + ' 段失败', { variant: 'done', action: '还原', duration: 6000 });
} else if (state.pending.length) {
showToast('已翻译 ' + state.progress.done + ' / ' + state.progress.total + ' 段', { variant: 'done', action: '还原', duration: 4500 });
} else {
showToast('已翻译 ' + state.progress.done + ' 段', { variant: 'done', action: '还原', duration: 3500 });
}
if (state.pending.some((unit) => unit.el && unit.el.isConnected && isInViewportZone(unit.el))) scheduleDeferredFlush();
}
function startObserver() {
if (state.observer) {
state.observedBody = document.body;
return;
}
state.observedBody = document.body;
state.observer = new MutationObserver((records) => {
if (!state.translated && !state.translating) return;
let hasNew = false;
if (document.body !== state.observedBody) {
state.observedBody = document.body;
pruneUnits(true);
clearPending();
state.pendingScan = true;
hasNew = true;
}
if (!hasNew) {
for (const rec of records) {
if (rec.type === 'attributes') {
const target = rec.target;
if (!(target instanceof Element)) continue;
if (target.hasAttribute('data-qy') || target.closest('[data-qy-unit],[data-qy]')) continue;
if (!target.textContent || !hasLetters(target.textContent)) continue;
hasNew = true;
break;
}
if (rec.type !== 'childList' || !rec.addedNodes.length) continue;
for (const node of rec.addedNodes) {
if (node.nodeType === Node.TEXT_NODE) {
if (!hasLetters(node.nodeValue || '')) continue;
const parent = node.parentElement;
if (parent && (parent.hasAttribute('data-qy') || parent.closest('[data-qy-unit],[data-qy]'))) continue;
hasNew = true;
break;
}
if (node.nodeType !== Node.ELEMENT_NODE) continue;
if (node.hasAttribute('data-qy') || (node.closest && node.closest('[data-qy]'))) continue;
if (node.closest && node.closest('[data-qy-unit]')) continue;
if (!node.textContent || !hasLetters(node.textContent)) continue;
hasNew = true;
break;
}
if (hasNew) break;
}
}
if (!hasNew) return;
if (state.translating) {
state.pendingScan = true;
return;
}
scheduleRescan(300);
});
state.observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'style', 'class', 'aria-hidden', 'open'] });
}
function stopObserver() {
if (state.observer) {
state.observer.disconnect();
state.observer = null;
}
clearTimeout(domTimer);
domTimer = null;
if (deferredTimer) {
clearTimeout(deferredTimer);
deferredTimer = 0;
}
}
function setMode(mode) {
const next = mode === 'only' ? 'only' : 'bilingual';
if (state.mode === next) return;
state.mode = next;
for (const unit of state.units) {
const { el, transEl, origNodes } = unit;
if (!el || !transEl || !transEl.isConnected) continue;
if (next === 'only') {
unit.origNodes = Array.from(el.childNodes).filter((n) => n !== transEl);
unit.origNodes.forEach((n) => {
if (n.parentNode === el) el.removeChild(n);
});
el.classList.add('qy-only');
} else {
el.classList.remove('qy-only');
for (const node of origNodes || []) {
if (node.parentNode !== el) el.insertBefore(node, transEl);
}
}
}
}
function restoreAll() {
state.session += 1;
stopObserver();
clearPending();
hideToast();
hideSelection();
for (const unit of state.units) {
const { el, transEl, origNodes } = unit;
if (transEl && transEl.parentNode) transEl.parentNode.removeChild(transEl);
if (el && el.isConnected) {
for (const node of origNodes || []) {
if (node.parentNode !== el) el.appendChild(node);
}
el.classList.remove('qy-only', 'qy-flex', 'qy-grid', 'qy-compact', 'qy-compact-grid');
el.removeAttribute('data-qy-unit');
unwrapDirect(el);
}
}
document.querySelectorAll('[data-qy-direct]').forEach(unwrapDirect);
state.units = [];
state.unitMap = new WeakMap();
state.pending = [];
state.pendingSet = new WeakSet();
state.pendingScan = false;
state.observedBody = null;
state.translating = false;
state.translated = false;
state.error = '';
state.errorShown = false;
state.progress = { done: 0, total: 0, failed: 0 };
removePageStyle();
sendBadge('');
}
function toggle() {
if (state.translating || state.translated) restoreAll();
else translatePage();
}
function getState() {
return {
active: state.translating || state.translated,
translating: state.translating,
translated: state.translated,
mode: state.mode,
targetLang: state.targetLang,
transColor: state.transColor,
toastDismissed: state.toastDismissed,
progress: Object.assign({}, state.progress),
pageInfo: state.pageInfo,
error: state.error || '',
unitCount: state.units.length,
pendingCount: state.pending.filter((unit) => unit.el && unit.el.isConnected).length,
timing: Object.assign({}, state.timing)
};
}
function ensureSelectionUI() {
if (selHost && selHost.isConnected) return;
selHost = document.createElement('div');
selHost.setAttribute('data-qy', 'selection');
selHost.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;display:none;';
const root = selHost.attachShadow({ mode: 'open' });
root.innerHTML = '<style>:host{all:initial}.card{position:relative;box-sizing:border-box;width:max-content;min-width:140px;max-width:min(380px,calc(100vw - 16px));padding:12px 38px 12px 14px;border-radius:14px;background:#ffffff;color:#111827;border:1px solid rgba(17,24,39,.08);box-shadow:0 12px 34px rgba(15,23,42,.18);font:14px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;white-space:pre-wrap;overflow-wrap:break-word;max-height:min(300px,50vh);overflow-y:auto}@media (prefers-color-scheme: dark){.card{background:#18181b;color:#f4f4f5;border-color:rgba(255,255,255,.1);box-shadow:0 12px 34px rgba(0,0,0,.5)}}.text{display:block}.text.loading{min-height:22px;display:flex;align-items:center}.text.loading::after{content:"";display:inline-block;width:14px;height:14px;border:2px solid #9ca3af;border-top-color:transparent;border-radius:50%;animation:spin .8s linear infinite}.text.error{color:#dc2626;font-size:13px}@media (prefers-color-scheme: dark){.text.error{color:#f87171}}@keyframes spin{to{transform:rotate(360deg)}}.copy{position:absolute;top:9px;right:9px;width:24px;height:24px;border:0;border-radius:6px;background:transparent;color:#9ca3af;cursor:pointer;display:none;place-items:center;opacity:0;transition:opacity .15s,background .15s;padding:0}.card:hover .copy,.copy:focus-visible{opacity:1}.copy:hover{background:rgba(127,127,127,.14);color:inherit}.copy.ok{opacity:1;color:#10b981}.copy svg{width:15px;height:15px;display:block}</style><div class="card"><button class="copy" type="button" aria-label="复制译文" title="复制译文"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"></rect><path d="M5 15V5a2 2 0 0 1 2-2h10"></path></svg></button><div class="text"></div></div>';
document.documentElement.appendChild(selHost);
selCard = root.querySelector('.card');
selText = root.querySelector('.text');
selCopy = root.querySelector('.copy');
selCopy.addEventListener('click', async (e) => {
e.stopPropagation();
if (!selCurrent) return;
try {
await navigator.clipboard.writeText(selCurrent);
} catch (err) {
fallbackCopy(selCurrent);
}
selCopy.classList.add('ok');
setTimeout(() => selCopy.classList.remove('ok'), 1200);
});
}
function fallbackCopy(text) {
try {
const ta = document.createElement('textarea');
ta.value = text;
ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
document.documentElement.appendChild(ta);
ta.select();
document.execCommand('copy');
ta.remove();
} catch (e) {
}
}
function positionSelection(rect) {
if (!selHost || !selCard) return;
selHost.style.display = 'block';
selHost.style.visibility = 'hidden';
const width = selCard.offsetWidth;
const height = selCard.offsetHeight;
const vw = window.innerWidth;
const vh = window.innerHeight;
let left = rect.left + rect.width / 2 - width / 2;
left = Math.max(8, Math.min(left, vw - width - 8));
let top = rect.bottom + 10;
if (top + height > vh - 8) top = Math.max(8, rect.top - height - 10);
selHost.style.left = Math.round(left) + 'px';
selHost.style.top = Math.round(top) + 'px';
selHost.style.visibility = 'visible';
}
function hideSelection() {
selToken += 1;
selVisible = false;
selCurrent = '';
if (selHost) selHost.style.display = 'none';
}
function handleSelection() {
const sel = window.getSelection();
if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
const text = normalizeSpace(sel.toString());
if (!text || text.length < 2 || text.length > 3000) {
if (selVisible) hideSelection();
return;
}
if (isMostlyChinese(text)) {
if (selVisible) hideSelection();
return;
}
if (countLetters(text) < 2) return;
const anchorNode = sel.anchorNode;
const anchorEl = anchorNode && anchorNode.nodeType === 1 ? anchorNode : anchorNode && anchorNode.parentElement;
if (anchorEl) {
if (anchorEl.closest('[data-qy]')) return;
if (anchorEl.closest('input,textarea,[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]')) return;
}
let rect = null;
try {
const range = sel.getRangeAt(0);
rect = range.getBoundingClientRect();
if (!rect || (rect.width === 0 && rect.height === 0)) {
const rects = range.getClientRects();
if (rects && rects.length) rect = rects[rects.length - 1];
}
} catch (e) {
return;
}
if (!rect || (rect.width === 0 && rect.height === 0)) return;
ensureSelectionUI();
const token = ++selToken;
selVisible = true;
selCurrent = '';
selText.className = 'text loading';
selText.textContent = '';
selCopy.style.display = 'none';
selCopy.classList.remove('ok');
positionSelection(rect);
sendMessageSafe({ type: 'QY_TRANSLATE', texts: [text] }).then((resp) => {
if (token !== selToken) return;
if (resp && resp.ok && resp.results && resp.results[0]) {
selCurrent = resp.results[0];
selText.className = 'text';
selText.textContent = selCurrent;
selCopy.style.display = 'grid';
} else {
selText.className = 'text error';
selText.textContent = (resp && resp.error) || '翻译失败，请稍后重试';
selCopy.style.display = 'none';
}
positionSelection(rect);
}).catch(() => {
if (token !== selToken) return;
selText.className = 'text error';
selText.textContent = '翻译服务暂时不可用';
selCopy.style.display = 'none';
positionSelection(rect);
});
}
function initSelection() {
document.addEventListener('mouseup', (e) => {
if (e.button !== 0) return;
if (selHost && e.composedPath && e.composedPath().includes(selHost)) return;
setTimeout(handleSelection, 10);
}, true);
document.addEventListener('keyup', (e) => {
if (e.key === 'Shift' || e.key.startsWith('Arrow')) setTimeout(handleSelection, 10);
}, true);
document.addEventListener('keydown', (e) => {
if (e.key === 'Escape') hideSelection();
}, true);
document.addEventListener('mousedown', (e) => {
if (!selHost || selHost.style.display === 'none') return;
if (e.composedPath && e.composedPath().includes(selHost)) return;
hideSelection();
}, true);
window.addEventListener('scroll', (e) => {
if (!selHost || selHost.style.display === 'none') return;
if (e.composedPath && e.composedPath().includes(selHost)) return;
hideSelection();
}, true);
window.addEventListener('resize', () => hideSelection(), true);
}
function maybeAutoTranslate() {
if (state.autoAttempted) return;
state.autoAttempted = true;
const settings = state.settings || {};
const host = location.hostname || '';
const should = !!settings.autoTranslateAll || (Array.isArray(settings.autoSites) && settings.autoSites.includes(host));
if (should) translatePage({ silentIfChinese: true });
}
function onStorageChanged(changes, area) {
if (area !== 'local') return;
getSettings().then((settings) => {
const prev = state.settings || {};
state.settings = settings;
if (settings.mode !== prev.mode) setMode(settings.mode === 'only' ? 'only' : 'bilingual');
const nextColor = normalizeColor(settings.transColor) || '#000000';
if (nextColor !== (normalizeColor(prev.transColor) || '#000000') || nextColor !== state.transColor) {
state.transColor = nextColor;
applyTransColor();
}
if (settings.targetLang !== prev.targetLang) {
const wasActive = state.translating || state.translated;
state.targetLang = settings.targetLang === 'zh-TW' ? 'zh-TW' : 'zh-CN';
if (wasActive) {
restoreAll();
setTimeout(() => translatePage(), 80);
}
}
});
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
if (!msg || !msg.type) return false;
if (msg.type === 'QY_PING') {
sendResponse({ ok: true, state: getState() });
return false;
}
if (msg.type === 'QY_GET_STATE') {
if (state.pageInfo) {
sendResponse({ ok: true, state: getState() });
return false;
}
getPageInfo().then((info) => {
state.pageInfo = info;
sendResponse({ ok: true, state: getState() });
}).catch(() => sendResponse({ ok: true, state: getState() }));
return true;
}
if (msg.type === 'QY_TOGGLE') {
toggle();
sendResponse({ ok: true });
return false;
}
if (msg.type === 'QY_TRANSLATE_PAGE') {
if (!state.translating && !state.translated) translatePage();
sendResponse({ ok: true });
return false;
}
if (msg.type === 'QY_RESTORE') {
restoreAll();
sendResponse({ ok: true });
return false;
}
if (msg.type === 'QY_SET_MODE') {
setMode(msg.mode === 'only' ? 'only' : 'bilingual');
sendResponse({ ok: true });
return false;
}
return false;
});
async function init() {
state.settings = await getSettings();
state.mode = state.settings.mode === 'only' ? 'only' : 'bilingual';
state.targetLang = state.settings.targetLang === 'zh-TW' ? 'zh-TW' : 'zh-CN';
state.transColor = normalizeColor(state.settings.transColor) || '#000000';
chrome.storage.onChanged.addListener(onStorageChanged);
initSelection();
window.addEventListener('scroll', scheduleDeferredFlush, { passive: true, capture: true });
window.addEventListener('resize', scheduleDeferredFlush, { passive: true });
window.setTimeout(maybeAutoTranslate, 700);
}
init();
})();
