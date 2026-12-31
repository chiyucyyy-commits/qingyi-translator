(() => {
if (window.__QINGYI_LOADED__) return;
window.__QINGYI_LOADED__ = true;
const QY = globalThis.QY;
if (!QY) return;
const { getSettings, isMostlyChinese, normalizeSpace, normalizeColor, normalizeFontScale, applySensitiveFilter, resolveEffectiveSettings } = QY;
const EXCLUDED_SELECTOR = 'script,style,noscript,template,code,pre,kbd,samp,textarea,select,option,svg,canvas,math,mjx-container,.katex,.katex-display,.MathJax,iframe,object,embed,video,audio,[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"],[translate="no"],.notranslate,[aria-hidden="true"],[data-qy]';
const EXCLUDE_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'CODE', 'PRE', 'KBD', 'SAMP', 'TEXTAREA', 'SELECT', 'OPTION', 'SVG', 'CANVAS', 'MATH', 'MJX-CONTAINER', 'IFRAME', 'OBJECT', 'EMBED', 'VIDEO', 'AUDIO', 'MAP', 'AREA', 'BR']);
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
const shadowRoots = new Set();
const shadowStyleMap = new WeakMap();
const observedShadows = new WeakSet();
let lastMouseX = -1;
let lastMouseY = -1;
let hoverKeyDown = '';
let hoverKeyClean = false;
let lastInputUndo = null;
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
if (el.closest('header, nav')) return true;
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
const tag = (el.tagName || '').toUpperCase();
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
const tag = (child.tagName || '').toUpperCase();
if (EXCLUDE_TAGS.has(tag) || isPreservedInlineNode(child)) continue;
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
function isPreservedInlineNode(node) {
if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
const tag = (node.tagName || '').toUpperCase();
if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP' || tag === 'MATH' || tag === 'MJX-CONTAINER') return true;
if (tag === 'SCRIPT' && /^math\/tex/i.test(node.getAttribute('type') || '')) return true;
if (node.getAttribute('translate') === 'no') return true;
if (node.classList && (node.classList.contains('notranslate') || node.classList.contains('katex') || node.classList.contains('katex-display') || node.classList.contains('MathJax'))) return true;
return false;
}
function clonePreservedNode(node) {
const clone = node.cloneNode(true);
if (clone.removeAttribute) clone.removeAttribute('id');
if (clone.querySelectorAll) {
clone.querySelectorAll('[id]').forEach((child) => child.removeAttribute('id'));
}
if (clone.setAttribute) clone.setAttribute('data-qy-preserved', '1');
return clone;
}
function protectInlineMathText(text, placeholders) {
if (!text || !text.includes('$')) return text;
return text.replace(/(^|[^\\$])\$(?!\s)([^\$\n]{1,120}?)(?<!\s)\$(?!\d)/g, (full, prefix, inner) => {
if (!/[a-zA-Z\\^_=<>±∑∫√α-ωΑ-Ω]/.test(inner)) return full;
if (/^\d+(?:[.,]\d+)?\s*(?:[-–—/]|to|and)\b/i.test(inner)) return full;
const idx = placeholders.length;
placeholders.push({ type: 'text', raw: '$' + inner + '$' });
return prefix + ' [[QY' + idx + ']] ';
});
}
function extractUnit(el) {
let buf = '';
const placeholders = [];
const walk = (node) => {
if (node.nodeType === Node.TEXT_NODE) {
buf += protectInlineMathText(node.nodeValue || '', placeholders);
return;
}
if (node.nodeType !== Node.ELEMENT_NODE) return;
const tag = (node.tagName || '').toUpperCase();
if (node.hasAttribute('data-qy')) return;
if (tag === 'BR') {
buf += ' ';
return;
}
if (isPreservedInlineNode(node)) {
const raw = normalizeSpace(node.textContent || '');
if (!raw && !node.querySelector('*')) return;
const idx = placeholders.length;
placeholders.push({ type: 'node', node: clonePreservedNode(node), raw });
buf += ' [[QY' + idx + ']] ';
return;
}
if (!hasLetters(node.textContent || '') && !node.querySelector('math,mjx-container,.katex,.MathJax')) return;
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
function registerShadowRoot(sr) {
if (!sr) return;
shadowRoots.add(sr);
ensureShadowStyle(sr);
if (state.observer && !observedShadows.has(sr)) {
observedShadows.add(sr);
try {
state.observer.observe(sr, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'style', 'class', 'aria-hidden', 'open'] });
} catch (e) {
}
}
}
function collectElementsDeep(scope, out) {
if (!scope || !scope.querySelectorAll) return;
if (scope.nodeType === 1 && scope !== document.body) out.push(scope);
const list = scope.querySelectorAll('*');
for (let i = 0; i < list.length; i += 1) {
const el = list[i];
if (el.hasAttribute && el.hasAttribute('data-qy')) continue;
out.push(el);
if (el.shadowRoot) {
registerShadowRoot(el.shadowRoot);
collectElementsDeep(el.shadowRoot, out);
}
}
}
function collectUnits(root) {
const scope = root && root.querySelectorAll ? root : document.body;
const result = [];
if (!scope) return result;
const els = [];
const chosen = new Set();
collectElementsDeep(scope, els);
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
return { code, name: QY.languageLabel(code), isChinese, detectedScene: detectPageScene() };
}
function detectPageScene() {
try {
const host = (location.hostname || '').toLowerCase();
const path = (location.pathname || '').toLowerCase();
const title = (document.title || '').toLowerCase();
if (/(^|\.)(arxiv\.org|ar5iv\.labs\.arxiv\.org|openreview\.net|ieee\.org|acm\.org|nature\.com|science\.org|springer\.com|sciencedirect\.com|pubmed\.ncbi\.nlm\.nih\.gov|semanticscholar\.org|biorxiv\.org|medrxiv\.org|aclweb\.org|scholar\.google\.)/.test(host) || document.querySelector('meta[name="citation_title"], math, .katex, mjx-container, .MathJax')) {
return 'academic';
}
if (/(^|\.)(news\.ycombinator\.com|lobste\.rs|discord\.com|slack\.com|forum\.|community\.)/.test(host) || (/reddit\.com/.test(host) && /\/comments\//.test(path)) || (/github\.com/.test(host) && /\/(issues|discussions|pull)\b/.test(path)) || document.querySelectorAll('[role="comment"], .athing.comtr, .comment-body, .comments-list').length >= 4) {
return 'dialogue';
}
if (/(^|\.)(espn\.com|nba\.com|nfl\.com|mlb\.com|nhl\.com|fifa\.com|uefa\.com|formula1\.com|olympics\.com|hltv\.org|vlr\.gg|liquipedia\.net|lol\.fandom\.com|op\.gg|dotabuff\.com|skysports\.com|bleacherreport\.com|theathletic\.com)/.test(host) || /\b(playoffs|grand finals|world cup|championship|box score|standings|matchday|esports|tournament)\b/.test(title)) {
return 'esports';
}
if (/(^|\.)(youtube\.com|twitch\.tv|bilibili\.com|vimeo\.com|coursera\.org|udemy\.com|kick\.com|nicovideo\.jp|ted\.com)/.test(host)) {
return 'live';
}
if (/(^|\.)(x\.com|twitter\.com|reddit\.com|medium\.com|substack\.com|dev\.to|threads\.net|bsky\.app|linkedin\.com|quora\.com|tumblr\.com|hashnode\.com)/.test(host)) {
return 'social';
}
if (/(^|\.)(github\.com|gitlab\.com|stackoverflow\.com|stackexchange\.com|npmjs\.com|pypi\.org|crates\.io|pkg\.go\.dev|python\.org|rust-lang\.org|kubernetes\.io|docker\.com)/.test(host) || /(^|\.)(docs|developer|developers|api|learn)\./.test(host) || document.querySelectorAll('pre code').length >= 2) {
return 'tech';
}
if (/(^|\.)(apple\.com|stripe\.com|vercel\.com|linear\.app|figma\.com|notion\.so|openai\.com|anthropic\.com|cloudflare\.com|supabase\.com|raycast\.com|cursor\.com)/.test(host) || (document.querySelector('h1') && document.querySelector('a[href*="pricing"], a[href*="signup"], a[href*="get-started"], a[href*="download"]'))) {
return 'product';
}
} catch (e) {
}
return 'general';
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
function fontScaleSetting() {
return normalizeFontScale(state.settings && state.settings.transFontScale);
}
function pageStyleText() {
const color = pageColor();
const scale = fontScaleSetting();
const baseEm = (0.88 * scale).toFixed(2);
const minPx = Math.round(12 * scale);
const h1Em = (0.68 * scale).toFixed(2);
const h2Em = (0.82 * scale).toFixed(2);
const compactEm = (0.94 * scale).toFixed(2);
return '[data-qy-unit] > .qy-trans{display:block;margin-top:.16em;color:' + color + ';font-family:inherit;font-size:max(' + baseEm + 'em,' + minPx + 'px);font-weight:inherit;font-style:normal;line-height:1.42;letter-spacing:inherit;text-align:inherit;text-indent:0;white-space:normal;word-break:normal;overflow-wrap:break-word;text-wrap:pretty;opacity:.95;}h1[data-qy-unit] > .qy-trans{font-size:' + h1Em + 'em;line-height:1.3;margin-top:.12em;}h2[data-qy-unit] > .qy-trans,h3[data-qy-unit] > .qy-trans{font-size:' + h2Em + 'em;line-height:1.35;margin-top:.14em;}[data-qy-unit].qy-only > .qy-trans{margin-top:0;font-size:max(' + baseEm + 'em,' + minPx + 'px);}h1[data-qy-unit].qy-only > .qy-trans,h2[data-qy-unit].qy-only > .qy-trans,h3[data-qy-unit].qy-only > .qy-trans{font-size:' + baseEm + 'em;}[data-qy-unit].qy-compact{flex-direction:row!important;flex-wrap:nowrap!important;align-items:center;}[data-qy-unit].qy-compact-grid{display:flex!important;}[data-qy-unit].qy-compact > .qy-trans{display:inline-block;flex:0 1 auto;min-width:0;max-width:100%;margin:0 0 0 .35em;font-size:' + compactEm + 'em;line-height:inherit;white-space:nowrap;text-wrap:normal;vertical-align:baseline;opacity:.95;overflow:hidden;text-overflow:ellipsis;}[data-qy-unit].qy-flex{flex-wrap:wrap!important;}[data-qy-unit].qy-flex > .qy-trans{flex:0 0 100%;width:100%;}[data-qy-unit].qy-grid > .qy-trans{grid-column:1 / -1;}';
}
function ensureShadowStyle(sr) {
if (!sr) return;
let el = shadowStyleMap.get(sr);
if (!el || !el.isConnected) {
el = sr.querySelector('style[data-qy="style"]');
if (!el) {
el = document.createElement('style');
el.setAttribute('data-qy', 'style');
sr.appendChild(el);
}
shadowStyleMap.set(sr, el);
}
el.textContent = pageStyleText();
}
function ensurePageStyle() {
if (!pageStyleEl || !pageStyleEl.isConnected) {
pageStyleEl = document.createElement('style');
pageStyleEl.id = 'qy-page-style';
pageStyleEl.setAttribute('data-qy', 'style');
(document.head || document.documentElement).appendChild(pageStyleEl);
}
const css = pageStyleText();
pageStyleEl.textContent = css;
for (const sr of shadowRoots) {
if (sr.host && sr.host.isConnected) ensureShadowStyle(sr);
else shadowRoots.delete(sr);
}
}
function applyTransColor() {
const css = pageStyleText();
if (pageStyleEl) pageStyleEl.textContent = css;
for (const sr of shadowRoots) {
const s = shadowStyleMap.get(sr);
if (s && s.isConnected) s.textContent = css;
}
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
for (const sr of shadowRoots) {
const s = shadowStyleMap.get(sr);
if (s && s.parentNode) s.parentNode.removeChild(s);
shadowStyleMap.delete(sr);
}
shadowRoots.clear();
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
function buildTranslatedFragment(rawTranslated, placeholders, settings) {
const src = String(rawTranslated || '');
const list = Array.isArray(placeholders) ? placeholders : [];
const frag = document.createDocumentFragment();
const textNodes = [];
const used = new Set();
const re = /\[\[\s*QY(\d+)\s*\]\]/gi;
let lastIdx = 0;
let match;
const parts = [];
while ((match = re.exec(src)) !== null) {
if (match.index > lastIdx) parts.push({ kind: 'text', value: src.slice(lastIdx, match.index) });
const idx = Number(match[1]);
if (Number.isInteger(idx) && idx >= 0 && idx < list.length) {
parts.push({ kind: 'ph', index: idx, item: list[idx] });
used.add(idx);
}
lastIdx = re.lastIndex;
}
if (lastIdx < src.length) parts.push({ kind: 'text', value: src.slice(lastIdx) });
for (let i = 0; i < parts.length; i += 1) {
const part = parts[i];
if (part.kind === 'text') {
let piece = part.value.replace(/\s+/g, ' ');
if (i === 0) piece = piece.replace(/^\s+/, '');
if (i === parts.length - 1) piece = piece.replace(/\s+$/, '');
if (!piece) continue;
const filtered = applySensitiveFilter(piece, settings);
const tn = document.createTextNode(filtered);
frag.appendChild(tn);
textNodes.push({ node: tn, raw: piece });
} else if (part.item) {
if (typeof part.item === 'string') {
frag.appendChild(document.createTextNode(part.item));
} else if (part.item.type === 'node' && part.item.node) {
frag.appendChild(part.item.node.cloneNode(true));
} else if (part.item.raw) {
frag.appendChild(document.createTextNode(part.item.raw));
}
}
}
list.forEach((item, idx) => {
if (used.has(idx) || !item) return;
if (frag.childNodes.length) {
const sep = document.createTextNode(' ');
frag.appendChild(sep);
textNodes.push({ node: sep, raw: ' ' });
}
if (typeof item === 'string') {
frag.appendChild(document.createTextNode(item));
} else if (item.type === 'node' && item.node) {
frag.appendChild(item.node.cloneNode(true));
} else if (item.raw) {
frag.appendChild(document.createTextNode(item.raw));
}
});
const plainText = normalizeSpace(frag.textContent || '');
return { fragment: frag, textNodes, plainText };
}
function refreshSensitiveDisplay() {
for (const unit of state.units) {
if (!unit.transEl || !unit.transEl.isConnected || !Array.isArray(unit.transTextNodes)) continue;
for (const entry of unit.transTextNodes) {
if (entry && entry.node && entry.node.isConnected) {
entry.node.nodeValue = applySensitiveFilter(entry.raw, state.settings);
}
}
}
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
function plainSourceText(unit) {
let out = String(unit.text || '');
(unit.placeholders || []).forEach((item, i) => {
const raw = typeof item === 'string' ? item : (item && item.raw) || '';
out = out.replace(new RegExp('\\[\\[\\s*QY' + i + '\\s*\\]\\]', 'gi'), () => raw);
});
return normalizeSpace(out);
}
function applyTranslation(unit, rawTranslated) {
const el = unit.el;
if (!el || !el.isConnected || unit.transEl) return false;
const built = buildTranslatedFragment(rawTranslated, unit.placeholders || [], state.settings);
if (!built.plainText) return false;
if (built.plainText === plainSourceText(unit)) return false;
const trans = document.createElement('span');
trans.className = 'qy-trans';
trans.setAttribute('data-qy', 'trans');
trans.setAttribute('translate', 'no');
trans.setAttribute('lang', state.targetLang === 'zh-TW' ? 'zh-Hant' : 'zh-CN');
trans.appendChild(built.fragment);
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
unit.rawTranslated = rawTranslated;
unit.transTextNodes = built.textNodes;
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
function currentDetectedScene() {
return (state.pageInfo && state.pageInfo.detectedScene) || detectPageScene();
}
function effectiveEngine() {
const eff = resolveEffectiveSettings(state.settings || {}, currentDetectedScene());
return eff.engine || 'google';
}
function findNearestHeading(el) {
try {
let cur = el;
while (cur && cur !== document.body) {
let prev = cur.previousElementSibling;
while (prev) {
if (/^H[1-4]$/.test(prev.tagName)) return normalizeSpace(prev.textContent || '').slice(0, 120);
prev = prev.previousElementSibling;
}
cur = cur.parentElement;
}
const h1 = document.querySelector('h1');
return h1 ? normalizeSpace(h1.textContent || '').slice(0, 120) : '';
} catch (e) {
return '';
}
}
function buildQueue(units) {
const engine = effectiveEngine();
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
const engine = effectiveEngine();
let next = 0;
const workerCount = Math.min(engine === 'google' ? 6 : 2, queue.length);
const worker = async () => {
while (session === state.session) {
const index = next;
next += 1;
if (index >= queue.length) return;
const batch = queue[index];
const pageContext = engine === 'llm' ? {
title: normalizeSpace(document.title || '').slice(0, 120),
heading: findNearestHeading(batch[0] && batch[0].el)
} : null;
let resp;
const maxAttempts = engine === 'google' && batch.length === 1 ? 2 : 1;
for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
try {
resp = await sendMessageSafe({
type: 'QY_TRANSLATE',
texts: batch.map((u) => u.text),
scene: currentDetectedScene(),
pageContext: pageContext,
includeRaw: true
});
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
const rawResults = Array.isArray(resp.rawResults) ? resp.rawResults : (Array.isArray(resp.results) ? resp.results : []);
batch.forEach((unit, k) => {
if (session !== state.session) return;
if (!unit.el || !unit.el.isConnected) return;
if (state.unitMap.has(unit.el)) return;
const rawTrans = String(rawResults[k] || '').trim();
if (!rawTrans) {
state.progress.failed += 1;
} else if (applyTranslation(unit, rawTrans)) {
state.unitMap.set(unit.el, unit);
state.units.push(unit);
state.pendingSet.delete(unit.el);
state.progress.done += 1;
} else {
const check = buildTranslatedFragment(rawTrans, unit.placeholders || [], state.settings);
if (check.plainText && check.plainText === plainSourceText(unit)) {
state.pendingSet.delete(unit.el);
} else {
state.progress.failed += 1;
}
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
el.removeAttribute('data-qy-pid');
unwrapDirect(el);
}
}
document.querySelectorAll('[data-qy-pid]').forEach((el) => el.removeAttribute('data-qy-pid'));
document.querySelectorAll('[data-qy-direct]').forEach(unwrapDirect);
for (const sr of shadowRoots) {
try {
sr.querySelectorAll('[data-qy-pid]').forEach((el) => el.removeAttribute('data-qy-pid'));
sr.querySelectorAll('[data-qy-direct]').forEach(unwrapDirect);
} catch (e) {
}
}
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
let selDetail = null;
let selActions = null;
let selSpeak = null;
let selGloss = null;
let selNotice = null;
let selTriggerBtn = null;
let selSource = '';
let selPendingCtx = null;
function ensureSelectionUI() {
if (selHost && selHost.isConnected) return;
selHost = document.createElement('div');
selHost.setAttribute('data-qy', 'selection');
selHost.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;display:none;';
const root = selHost.attachShadow({ mode: 'open' });
root.innerHTML = '<style>:host{all:initial}.card{position:relative;box-sizing:border-box;width:max-content;min-width:160px;max-width:min(400px,calc(100vw - 16px));padding:12px 14px 10px;border-radius:14px;background:#ffffff;color:#111827;border:1px solid rgba(17,24,39,.08);box-shadow:0 12px 34px rgba(15,23,42,.18);font:14px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;white-space:pre-wrap;overflow-wrap:break-word;max-height:min(340px,54vh);overflow-y:auto}@media (prefers-color-scheme: dark){.card{background:#18181b;color:#f4f4f5;border-color:rgba(255,255,255,.1);box-shadow:0 12px 34px rgba(0,0,0,.5)}}.text{display:block;padding-right:24px}.text.loading{min-height:22px;display:flex;align-items:center}.text.loading::after{content:"";display:inline-block;width:14px;height:14px;border:2px solid #9ca3af;border-top-color:transparent;border-radius:50%;animation:spin .8s linear infinite}.text.error{color:#dc2626;font-size:13px}@media (prefers-color-scheme: dark){.text.error{color:#f87171}}@keyframes spin{to{transform:rotate(360deg)}}.detail{margin-top:6px;padding-top:6px;border-top:1px solid rgba(127,127,127,.16);font-size:12.5px;line-height:1.55;color:#6b7280;display:none}@media (prefers-color-scheme: dark){.detail{color:#a1a1aa}}.actions{display:none;align-items:center;gap:4px;margin-top:8px;padding-top:6px;border-top:1px solid rgba(127,127,127,.12)}.act{height:24px;padding:0 7px;border:0;border-radius:6px;background:transparent;color:#6b7280;font:12px/1 inherit;cursor:pointer;display:inline-flex;align-items:center;gap:4px}.act:hover{background:rgba(127,127,127,.14);color:inherit}.act.ok{color:#10b981}.notice{margin-top:6px;font-size:12px;color:#b45309;display:none;align-items:center;gap:6px;flex-wrap:wrap}@media (prefers-color-scheme: dark){.notice{color:#fbbf24}}.notice button{height:22px;padding:0 8px;border:1px solid currentColor;border-radius:6px;background:transparent;color:inherit;font:11.5px/1 inherit;cursor:pointer}.copy{position:absolute;top:9px;right:9px;width:24px;height:24px;border:0;border-radius:6px;background:transparent;color:#9ca3af;cursor:pointer;display:none;place-items:center;opacity:0;transition:opacity .15s,background .15s;padding:0}.card:hover .copy,.copy:focus-visible{opacity:1}.copy:hover{background:rgba(127,127,127,.14);color:inherit}.copy.ok{opacity:1;color:#10b981}.copy svg{width:15px;height:15px;display:block}.trigger{display:none;width:28px;height:28px;border-radius:8px;border:1px solid rgba(17,24,39,.12);background:#18181b;color:#fff;font:600 13px/1 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;cursor:pointer;box-shadow:0 6px 18px rgba(15,23,42,.24);align-items:center;justify-content:center}</style><button class="trigger" type="button" title="轻译划词翻译">译</button><div class="card"><button class="copy" type="button" aria-label="复制译文" title="复制译文"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"></rect><path d="M5 15V5a2 2 0 0 1 2-2h10"></path></svg></button><div class="text"></div><div class="detail"></div><div class="notice"></div><div class="actions"><button class="act speak" type="button" title="朗读原文">朗读</button><button class="act gloss" type="button" title="加入术语表">加术语</button></div></div>';
document.documentElement.appendChild(selHost);
selTriggerBtn = root.querySelector('.trigger');
selCard = root.querySelector('.card');
selText = root.querySelector('.text');
selDetail = root.querySelector('.detail');
selNotice = root.querySelector('.notice');
selActions = root.querySelector('.actions');
selCopy = root.querySelector('.copy');
selSpeak = root.querySelector('.speak');
selGloss = root.querySelector('.gloss');
selTriggerBtn.addEventListener('click', (e) => {
e.stopPropagation();
if (!selPendingCtx) return;
const ctx = selPendingCtx;
selTriggerBtn.style.display = 'none';
selCard.style.display = 'block';
runSelectionTranslate(ctx.text, ctx.context, ctx.rect);
});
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
selSpeak.addEventListener('click', (e) => {
e.stopPropagation();
if (!selSource || !window.speechSynthesis) return;
try {
window.speechSynthesis.cancel();
const u = new SpeechSynthesisUtterance(selSource);
window.speechSynthesis.speak(u);
} catch (err) {
}
});
selGloss.addEventListener('click', async (e) => {
e.stopPropagation();
if (!selSource || !selCurrent) return;
await addSelectionToGlossary(false);
});
}
async function addSelectionToGlossary(force) {
const resp = await sendMessageSafe({ type: 'QY_GLOSSARY_ADD', from: selSource, to: selCurrent, force: !!force });
if (!resp || !resp.ok) {
selNotice.style.display = 'flex';
selNotice.textContent = (resp && resp.error) || '添加术语失败';
return;
}
if (resp.status === 'conflict') {
selNotice.style.display = 'flex';
selNotice.textContent = '';
const span = document.createElement('span');
span.textContent = '已有译法「' + resp.existingTo + '」';
const btn = document.createElement('button');
btn.type = 'button';
btn.textContent = '覆盖';
btn.addEventListener('click', (ev) => {
ev.stopPropagation();
addSelectionToGlossary(true);
});
selNotice.appendChild(span);
selNotice.appendChild(btn);
return;
}
selNotice.style.display = 'none';
selGloss.classList.add('ok');
selGloss.textContent = resp.status === 'exists' ? '已存在' : (resp.status === 'updated' ? '已更新' : '已加入');
setTimeout(() => {
selGloss.classList.remove('ok');
selGloss.textContent = '加术语';
}, 1600);
}
function extractSelectionContext(sel, selectedText) {
try {
const range = sel.getRangeAt(0);
const anchor = range.commonAncestorContainer;
const baseEl = anchor && anchor.nodeType === 1 ? anchor : anchor && anchor.parentElement;
const block = baseEl ? baseEl.closest('p,li,blockquote,td,th,dd,dt,h1,h2,h3,h4,h5,h6,article,section,div') : null;
if (!block) return '';
const full = normalizeSpace(block.textContent || '');
if (!full || full.length <= selectedText.length) return '';
if (full.length <= 320) return full;
const pre = document.createRange();
pre.selectNodeContents(block);
pre.setEnd(range.startContainer, range.startOffset);
const offset = normalizeSpace(pre.toString()).length;
let start = Math.max(0, offset - 140);
let end = Math.min(full.length, offset + selectedText.length + 140);
const prevBreak = full.lastIndexOf('.', offset);
if (prevBreak >= start && prevBreak < offset) start = prevBreak + 1;
const nextBreak = full.indexOf('.', offset + selectedText.length);
if (nextBreak > 0 && nextBreak <= end) end = nextBreak + 1;
return normalizeSpace(full.slice(start, end)).slice(0, 320);
} catch (e) {
return '';
}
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
const box = selTriggerBtn && selTriggerBtn.style.display !== 'none' ? selTriggerBtn : selCard;
const width = box.offsetWidth;
const height = box.offsetHeight;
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
selSource = '';
selPendingCtx = null;
if (selHost) selHost.style.display = 'none';
}
function runSelectionTranslate(text, context, rect) {
const token = ++selToken;
selVisible = true;
selCurrent = '';
selSource = text;
selText.className = 'text loading';
selText.textContent = '';
selDetail.style.display = 'none';
selDetail.textContent = '';
selNotice.style.display = 'none';
selNotice.textContent = '';
selActions.style.display = 'none';
selCopy.style.display = 'none';
selCopy.classList.remove('ok');
selGloss.classList.remove('ok');
selGloss.textContent = '加术语';
positionSelection(rect);
sendMessageSafe({
type: 'QY_TRANSLATE_SELECTION',
text: text,
context: context,
scene: currentDetectedScene(),
pageContext: { title: normalizeSpace(document.title || '').slice(0, 120) }
}).then((resp) => {
if (token !== selToken) return;
if (resp && resp.ok && resp.translation) {
selCurrent = resp.translation;
selText.className = 'text';
selText.textContent = selCurrent;
if (resp.detail) {
selDetail.textContent = resp.detail;
selDetail.style.display = 'block';
}
selCopy.style.display = 'grid';
selActions.style.display = 'flex';
selGloss.style.display = text.length <= 80 ? 'inline-flex' : 'none';
} else {
selText.className = 'text error';
selText.textContent = (resp && resp.error) || '翻译失败，请稍后重试';
selCopy.style.display = 'none';
selActions.style.display = 'none';
}
positionSelection(rect);
}).catch(() => {
if (token !== selToken) return;
selText.className = 'text error';
selText.textContent = '翻译服务暂时不可用';
selCopy.style.display = 'none';
selActions.style.display = 'none';
positionSelection(rect);
});
}
function handleSelection(ev) {
const trigger = (state.settings && state.settings.selectionTrigger) || 'auto';
if (trigger === 'off') {
if (selVisible) hideSelection();
return;
}
if (trigger === 'modifier' && !(ev && ev.altKey)) {
return;
}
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
const context = extractSelectionContext(sel, text);
ensureSelectionUI();
if (trigger === 'icon') {
selPendingCtx = { text, context, rect };
selVisible = true;
selCard.style.display = 'none';
selTriggerBtn.style.display = 'flex';
positionSelection(rect);
return;
}
selTriggerBtn.style.display = 'none';
selCard.style.display = 'block';
runSelectionTranslate(text, context, rect);
}
function initSelection() {
document.addEventListener('mouseup', (e) => {
if (e.button !== 0) return;
if (selHost && e.composedPath && e.composedPath().includes(selHost)) return;
setTimeout(() => handleSelection(e), 10);
}, true);
document.addEventListener('keyup', (e) => {
if (e.key === 'Shift' || e.key.startsWith('Arrow')) setTimeout(() => handleSelection(e), 10);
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
function isEditableEl(el) {
if (!el || el.nodeType !== 1) return false;
const tag = (el.tagName || '').toUpperCase();
if (tag === 'TEXTAREA') return !el.readOnly && !el.disabled;
if (tag === 'INPUT') {
const t = (el.type || 'text').toLowerCase();
return (t === 'text' || t === 'search' || t === 'url' || t === 'email') && !el.readOnly && !el.disabled;
}
if (el.isContentEditable) return true;
return false;
}
function readEditableText(el) {
if (!el) return '';
const tag = (el.tagName || '').toUpperCase();
if (tag === 'INPUT' || tag === 'TEXTAREA') return el.value || '';
return el.innerText !== undefined ? el.innerText : (el.textContent || '');
}
function writeEditableText(el, text) {
if (!el) return;
const tag = (el.tagName || '').toUpperCase();
if (tag === 'INPUT' || tag === 'TEXTAREA') {
const proto = tag === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
const desc = Object.getOwnPropertyDescriptor(proto, 'value');
if (desc && desc.set) desc.set.call(el, text);
else el.value = text;
el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
return;
}
el.textContent = text;
el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}
function deepElementFromPoint(x, y) {
if (x < 0 || y < 0) return null;
let root = document;
let el = null;
for (let i = 0; i < 8; i += 1) {
const hit = root && root.elementFromPoint ? root.elementFromPoint(x, y) : null;
if (!hit || hit === el) break;
el = hit;
if (el.shadowRoot && !el.hasAttribute('data-qy')) {
registerShadowRoot(el.shadowRoot);
root = el.shadowRoot;
} else {
break;
}
}
return el;
}
function findHoverUnitEl(startEl) {
let cur = startEl;
while (cur && cur !== document.body && cur !== document.documentElement) {
if (cur.nodeType === 1) {
if (cur.classList && cur.classList.contains('qy-trans')) {
cur = cur.parentElement;
continue;
}
if (cur.hasAttribute('data-qy') || isEditableEl(cur)) return null;
if (cur.hasAttribute('data-qy-unit') && state.unitMap.has(cur)) return cur;
if (!cur.closest(EXCLUDED_SELECTOR) && isCandidate(cur) && isVisible(cur) && !hasBlockChild(cur)) {
const data = extractUnit(cur);
if (shouldTranslate(data.text)) return cur;
}
}
if (cur.parentElement) cur = cur.parentElement;
else {
const rn = cur.getRootNode && cur.getRootNode();
cur = rn && rn.host ? rn.host : null;
}
}
return null;
}
function removeSingleUnit(unit) {
if (!unit) return;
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
state.unitMap.delete(el);
const idx = state.units.indexOf(unit);
if (idx >= 0) state.units.splice(idx, 1);
}
async function triggerHoverTranslate() {
const hit = deepElementFromPoint(lastMouseX, lastMouseY);
if (!hit) return;
const targetEl = findHoverUnitEl(hit);
if (!targetEl) return;
const existing = state.unitMap.get(targetEl);
if (existing) {
if (existing.hoverOnly) removeSingleUnit(existing);
return;
}
const data = extractUnit(targetEl);
if (!shouldTranslate(data.text)) return;
ensurePageStyle();
const rn = targetEl.getRootNode && targetEl.getRootNode();
if (rn && rn !== document && rn.host) registerShadowRoot(rn);
const unit = { el: targetEl, text: data.text, placeholders: data.placeholders, transEl: null, origNodes: null, hoverOnly: true };
state.unitMap.set(targetEl, unit);
state.units.push(unit);
try {
const resp = await sendMessageSafe({
type: 'QY_TRANSLATE',
texts: [unit.text],
scene: currentDetectedScene(),
pageContext: { title: normalizeSpace(document.title || '').slice(0, 120), heading: findNearestHeading(targetEl) }
});
const translated = resp && resp.ok && Array.isArray(resp.results) ? resp.results[0] : '';
if (translated && normalizeSpace(translated) !== normalizeSpace(unit.text)) {
applyTranslation(unit, translated);
} else {
removeSingleUnit(unit);
}
} catch (e) {
removeSingleUnit(unit);
}
}
function matchHoverKey(key, setting) {
if (setting === 'ctrl') return key === 'Control';
if (setting === 'alt') return key === 'Alt';
if (setting === 'shift') return key === 'Shift';
return false;
}
function initHoverTranslate() {
document.addEventListener('mousemove', (e) => {
lastMouseX = e.clientX;
lastMouseY = e.clientY;
}, { passive: true, capture: true });
document.addEventListener('mousedown', () => { hoverKeyClean = false; }, true);
document.addEventListener('keydown', (e) => {
const setting = (state.settings && state.settings.hoverTranslateKey) || 'ctrl';
if (setting === 'off') return;
if (matchHoverKey(e.key, setting) && !e.repeat) {
const active = document.activeElement;
if (isEditableEl(active)) return;
hoverKeyDown = e.key;
hoverKeyClean = true;
} else if (hoverKeyDown) {
hoverKeyClean = false;
}
}, true);
document.addEventListener('keyup', (e) => {
const setting = (state.settings && state.settings.hoverTranslateKey) || 'ctrl';
if (setting === 'off') return;
if (hoverKeyClean && e.key === hoverKeyDown && matchHoverKey(e.key, setting)) {
hoverKeyDown = '';
hoverKeyClean = false;
triggerHoverTranslate();
} else if (e.key === hoverKeyDown) {
hoverKeyDown = '';
hoverKeyClean = false;
}
}, true);
}
function initInputTranslate() {
const spaceMap = new WeakMap();
let busy = false;
document.addEventListener('keydown', async (e) => {
const setting = (state.settings && state.settings.inputTranslateTrigger) || 'triple-space';
if (setting === 'off') return;
const target = (e.composedPath && e.composedPath()[0]) || e.target;
if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
if (lastInputUndo && lastInputUndo.el === target && readEditableText(target) === lastInputUndo.after) {
e.preventDefault();
writeEditableText(target, lastInputUndo.before);
lastInputUndo = null;
showToast('已撤回输入框原文', { variant: 'done', duration: 2000 });
}
return;
}
if (e.key !== ' ' || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
if (!isEditableEl(target)) return;
const now = Date.now();
const times = (spaceMap.get(target) || []).filter((t) => now - t < 750);
times.push(now);
spaceMap.set(target, times);
if (times.length < 3 || busy) return;
spaceMap.set(target, []);
const raw = readEditableText(target).replace(/\s+$/, '');
if (!raw || raw.length > 2000) return;
e.preventDefault();
busy = true;
const prefTarget = (state.settings && state.settings.inputTargetLang) || 'en';
const targetLang = isMostlyChinese(raw) ? prefTarget : (prefTarget === 'zh-CN' ? 'en' : 'zh-CN');
showToast('正在翻译输入框…', { variant: 'progress', progress: 45 });
try {
const resp = await sendMessageSafe({
type: 'QY_TRANSLATE',
texts: [raw],
scene: currentDetectedScene(),
settingsOverride: { targetLang }
});
const translated = resp && resp.ok && Array.isArray(resp.results) ? resp.results[0] : '';
if (translated) {
writeEditableText(target, translated);
lastInputUndo = { el: target, before: raw, after: translated };
showToast('输入框已翻译（Ctrl+Z 可撤回）', { variant: 'done', duration: 2600 });
} else {
showToast((resp && resp.error) || '输入框翻译失败', { variant: 'error', duration: 3000 });
}
} catch (err) {
showToast('输入框翻译失败', { variant: 'error', duration: 3000 });
}
busy = false;
}, true);
}
function maybeAutoTranslate() {
if (state.autoAttempted) return;
state.autoAttempted = true;
const settings = state.settings || {};
const host = location.hostname || '';
if (host && Array.isArray(settings.excludedSites) && settings.excludedSites.includes(host)) return;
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
if (changes.transFontScale && pageStyleEl) {
const css = pageStyleText();
pageStyleEl.textContent = css;
for (const sr of shadowRoots) {
const s = shadowStyleMap.get(sr);
if (s && s.isConnected) s.textContent = css;
}
}
if (changes.sensitiveFilterEnabled || changes.sensitiveWords || changes.sensitiveMask) {
refreshSensitiveDisplay();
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
let spPidSeq = 0;
let spObserver = null;
let spActivePid = '';
let spFlashTimer = 0;
function ensureUnitPid(el) {
if (!el || !el.getAttribute) return '';
let pid = el.getAttribute('data-qy-pid');
if (!pid) {
spPidSeq += 1;
pid = 'qy-p-' + spPidSeq;
el.setAttribute('data-qy-pid', pid);
}
return pid;
}
function isSidePanelReadingEntry(el, text) {
if (!el || !el.isConnected || !el.tagName) return false;
const tag = el.tagName.toUpperCase();
if (INTERACTIVE_TAGS.has(tag)) return false;
if (el.closest('nav, header, footer, form, button, [role="navigation"], [role="menubar"], [role="tablist"], [role="toolbar"], [contenteditable="true"]')) return false;
if (isCompactUnit(el)) return false;
const clean = normalizeSpace(text || '');
const letters = countLetters(clean);
if (/^H[1-6]$/.test(tag)) return letters >= 2;
return clean.length >= 24 && letters >= 12;
}
function extractForSidePanel() {
const items = [];
const units = collectUnits(document.body || document.documentElement);
const existingByEl = new Map();
for (const u of state.units) {
if (u && u.el && u.transEl && u.transEl.isConnected) {
existingByEl.set(u.el, normalizeSpace(u.transEl.textContent || ''));
}
}
const allEls = [];
const seen = new Set();
for (const u of state.units) {
if (u && u.el && u.el.isConnected && !seen.has(u.el)) {
seen.add(u.el);
allEls.push({ el: u.el, text: plainSourceText(u), trans: existingByEl.get(u.el) || '' });
}
}
for (const u of units) {
if (u && u.el && u.el.isConnected && !seen.has(u.el)) {
seen.add(u.el);
allEls.push({ el: u.el, text: plainSourceText(u), trans: '' });
}
}
allEls.sort((a, b) => {
if (a.el === b.el) return 0;
const pos = a.el.compareDocumentPosition(b.el);
return (pos & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1;
});
const readingEls = allEls.filter((entry) => isSidePanelReadingEntry(entry.el, entry.text));
for (const entry of readingEls.slice(0, 200)) {
const pid = ensureUnitPid(entry.el);
items.push({
pid,
tag: (entry.el.tagName || 'P').toUpperCase(),
text: entry.text,
existingTranslation: entry.trans
});
}
return {
ok: true,
title: normalizeSpace(document.title || ''),
url: location.href,
detectedScene: currentDetectedScene(),
items
};
}
function scrollToPid(pid) {
if (!pid) return false;
const target = document.querySelector('[data-qy-pid="' + CSS.escape(pid) + '"]');
if (!target) return false;
try {
target.scrollIntoView({ behavior: 'smooth', block: 'center' });
const prevOutline = target.style.outline;
const prevOffset = target.style.outlineOffset;
target.style.outline = '2px solid #2563eb';
target.style.outlineOffset = '3px';
if (spFlashTimer) clearTimeout(spFlashTimer);
spFlashTimer = setTimeout(() => {
target.style.outline = prevOutline;
target.style.outlineOffset = prevOffset;
}, 1400);
return true;
} catch (e) {
return false;
}
}
function setSidePanelWatch(enabled) {
if (spObserver) {
spObserver.disconnect();
spObserver = null;
}
if (!enabled || typeof IntersectionObserver !== 'function') return;
const targets = document.querySelectorAll('[data-qy-pid]');
if (!targets.length) return;
spObserver = new IntersectionObserver((entries) => {
let best = null;
for (const e of entries) {
if (!e.isIntersecting) continue;
if (!best || e.boundingClientRect.top < best.boundingClientRect.top) best = e;
}
if (best && best.target) {
const pid = best.target.getAttribute('data-qy-pid') || '';
if (pid && pid !== spActivePid) {
spActivePid = pid;
sendMessageSafe({ type: 'QY_SP_ACTIVE_PID', pid }).catch(() => {});
}
}
}, { rootMargin: '-10% 0px -65% 0px', threshold: 0.05 });
targets.forEach((el) => spObserver.observe(el));
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
if (!msg || !msg.type) return false;
if (msg.type === 'QY_SP_EXTRACT') {
sendResponse(extractForSidePanel());
return false;
}
if (msg.type === 'QY_SP_SCROLL_TO') {
sendResponse({ ok: scrollToPid(msg.pid) });
return false;
}
if (msg.type === 'QY_SP_WATCH') {
setSidePanelWatch(!!msg.enabled);
sendResponse({ ok: true });
return false;
}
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
initHoverTranslate();
initInputTranslate();
window.addEventListener('scroll', scheduleDeferredFlush, { passive: true, capture: true });
window.addEventListener('resize', scheduleDeferredFlush, { passive: true });
window.setTimeout(maybeAutoTranslate, 700);
}
init();
})();
