(() => {
if (window.__QY_SUB_LOADED__) return;
window.__QY_SUB_LOADED__ = true;
const QY = globalThis.QY;
let host = null;
let root = null;
let srcEl = null;
let dstEl = null;
let statusEl = null;
let asrBtn = null;
let modeBtn = null;
let active = false;
let bilingual = true;
let asrRunning = false;
let cues = [];
let syncTimer = 0;
let lastCueKey = '';
let translatingCues = false;

function parseTime(str) {
const s = String(str || '').trim().replace(',', '.');
const parts = s.split(':').map(Number);
if (parts.some((n) => !Number.isFinite(n))) return 0;
if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
if (parts.length === 2) return parts[0] * 60 + parts[1];
return parts[0] || 0;
}
function parseVttOrSrt(text) {
const out = [];
const blocks = String(text || '').replace(/\r/g, '').split(/\n\n+/);
for (const blk of blocks) {
const lines = blk.split('\n').map((l) => l.trim()).filter(Boolean);
const timeIdx = lines.findIndex((l) => l.includes('-->'));
if (timeIdx < 0) continue;
const tm = lines[timeIdx].split('-->');
const start = parseTime(tm[0]);
const end = parseTime((tm[1] || '').trim().split(/\s+/)[0]);
const raw = lines.slice(timeIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
if (raw && end > start) out.push({ start, end, text: QY ? QY.normalizeSpace(raw) : raw, trans: '' });
}
return out;
}
function parseSubPayload(body) {
const trimmed = String(body || '').trim();
if (!trimmed) return [];
if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
try {
const data = JSON.parse(trimmed);
if (Array.isArray(data.events)) {
const out = [];
for (const ev of data.events) {
if (!Array.isArray(ev.segs)) continue;
const text = ev.segs.map((s) => s.utf8 || '').join('').replace(/\s+/g, ' ').trim();
const start = (Number(ev.tStartMs) || 0) / 1000;
const dur = (Number(ev.dDurationMs) || 2500) / 1000;
if (text) out.push({ start, end: start + dur, text, trans: '' });
}
return out;
}
if (Array.isArray(data.body)) {
return data.body.map((item) => ({
start: Number(item.from) || 0,
end: Number(item.to) || (Number(item.from) || 0) + 2,
text: String(item.content || '').trim(),
trans: ''
})).filter((c) => c.text);
}
} catch (e) {
}
}
return parseVttOrSrt(trimmed);
}
function readNativeVideoTracks() {
const video = document.querySelector('video');
if (!video || !video.textTracks) return [];
const found = [];
for (let i = 0; i < video.textTracks.length; i += 1) {
const tr = video.textTracks[i];
if (tr.mode === 'disabled') tr.mode = 'hidden';
const list = tr.cues;
if (!list || !list.length) continue;
for (let k = 0; k < list.length; k += 1) {
const c = list[k];
const txt = String(c.text || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
if (txt) found.push({ start: c.startTime, end: c.endTime, text: txt, trans: '' });
}
if (found.length) break;
}
return found;
}
async function translateCuesBatch() {
if (translatingCues || !cues.length) return;
translatingCues = true;
const need = cues.filter((c) => !c.trans && c.text && !(QY && QY.isMostlyChinese(c.text)));
const batchSize = 12;
for (let i = 0; i < need.length && active; i += batchSize) {
const slice = need.slice(i, i + batchSize);
const resp = await new Promise((resolve) => {
chrome.runtime.sendMessage({
type: 'QY_TRANSLATE',
texts: slice.map((c) => c.text),
scene: 'live',
pageContext: { title: document.title || '' }
}, (r) => resolve(r || { ok: false }));
});
if (resp && resp.ok && Array.isArray(resp.results)) {
slice.forEach((c, k) => { c.trans = resp.results[k] || c.text; });
if (statusEl) statusEl.textContent = '字幕轨已同步 ' + cues.filter((c) => c.trans).length + '/' + cues.length;
} else {
if (statusEl) statusEl.textContent = (resp && resp.error) || '字幕翻译失败';
break;
}
}
translatingCues = false;
}
function ensureOverlay() {
if (host && host.isConnected) return;
host = document.createElement('div');
host.setAttribute('data-qy', 'subtitle');
host.style.cssText = 'position:fixed;left:50%;bottom:54px;transform:translateX(-50%);z-index:2147483647;max-width:min(820px,92vw);';
root = host.attachShadow({ mode: 'open' });
root.innerHTML = '<style>:host{all:initial;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif}.box{background:rgba(15,17,21,.84);color:#fff;border:1px solid rgba(255,255,255,.14);border-radius:12px;padding:10px 16px;min-width:280px;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.38);backdrop-filter:blur(6px)}.bar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;font-size:11.5px;color:#cbd5e1;cursor:move;user-select:none}.btns{display:inline-flex;gap:5px}.btn{border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.08);color:#fff;border-radius:6px;padding:2px 8px;font-size:11.5px;cursor:pointer}.btn.on{background:#2563eb;border-color:#3b82f6}.src{font-size:13.5px;color:#d1d5db;line-height:1.45}.dst{font-size:17px;font-weight:600;color:#ffffff;line-height:1.5;margin-top:2px}</style><div class="box"><div class="bar"><span class="st">轻译双语字幕 · 等待字幕轨或开启生肉同传</span><div class="btns"><button class="btn asr" type="button">生肉同传</button><button class="btn mode" type="button">双语</button><button class="btn close" type="button">×</button></div></div><div class="src"></div><div class="dst"></div></div>';
document.documentElement.appendChild(host);
srcEl = root.querySelector('.src');
dstEl = root.querySelector('.dst');
statusEl = root.querySelector('.st');
asrBtn = root.querySelector('.asr');
modeBtn = root.querySelector('.mode');
const bar = root.querySelector('.bar');
let drag = null;
bar.addEventListener('mousedown', (e) => {
if (e.target.closest('button')) return;
const r = host.getBoundingClientRect();
drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
host.style.transform = 'none';
host.style.bottom = 'auto';
host.style.left = r.left + 'px';
host.style.top = r.top + 'px';
});
window.addEventListener('mousemove', (e) => {
if (!drag || !host) return;
host.style.left = Math.max(8, Math.min(window.innerWidth - 120, e.clientX - drag.dx)) + 'px';
host.style.top = Math.max(8, Math.min(window.innerHeight - 60, e.clientY - drag.dy)) + 'px';
});
window.addEventListener('mouseup', () => { drag = null; });
modeBtn.addEventListener('click', () => {
bilingual = !bilingual;
modeBtn.textContent = bilingual ? '双语' : '仅译文';
if (srcEl) srcEl.style.display = bilingual ? 'block' : 'none';
});
asrBtn.addEventListener('click', () => {
if (asrRunning) {
chrome.runtime.sendMessage({ type: 'QY_LIVE_SUB_STOP' });
asrRunning = false;
asrBtn.classList.remove('on');
asrBtn.textContent = '生肉同传';
statusEl.textContent = '生肉音频同传已停止';
} else {
statusEl.textContent = '正在申请音频采集并启动同传…';
chrome.runtime.sendMessage({ type: 'QY_LIVE_SUB_START' }, (resp) => {
if (resp && resp.ok) {
asrRunning = true;
asrBtn.classList.add('on');
asrBtn.textContent = '停止同传';
statusEl.textContent = '生肉实时同传运行中（原声直通）';
} else {
statusEl.textContent = (resp && resp.error) || '启动生肉同传失败';
}
});
}
});
root.querySelector('.close').addEventListener('click', stopOverlay);
}
function syncVideoCue() {
if (!active || asrRunning) return;
const video = document.querySelector('video');
if (!video) return;
if (!cues.length) {
const nativeCues = readNativeVideoTracks();
if (nativeCues.length) {
cues = nativeCues;
translateCuesBatch();
}
return;
}
const t = video.currentTime;
const hit = cues.find((c) => t >= c.start && t <= c.end);
const key = hit ? hit.start + '|' + hit.trans : '';
if (key === lastCueKey) return;
lastCueKey = key;
if (hit) {
if (srcEl) {
srcEl.textContent = hit.text;
srcEl.style.display = bilingual ? 'block' : 'none';
}
if (dstEl) dstEl.textContent = hit.trans || '翻译中…';
}
}
function startOverlay() {
active = true;
ensureOverlay();
const nativeCues = readNativeVideoTracks();
if (nativeCues.length) {
cues = nativeCues;
translateCuesBatch();
}
if (syncTimer) clearInterval(syncTimer);
syncTimer = setInterval(syncVideoCue, 220);
}
function stopOverlay() {
active = false;
if (syncTimer) clearInterval(syncTimer);
syncTimer = 0;
if (asrRunning) {
chrome.runtime.sendMessage({ type: 'QY_LIVE_SUB_STOP' });
asrRunning = false;
}
if (host && host.parentNode) host.parentNode.removeChild(host);
host = null;
root = null;
}
window.addEventListener('message', (e) => {
if (e.origin !== window.location.origin || !e.data || e.data.__qySub !== 'track') return;
const parsed = parseSubPayload(e.data.body);
if (parsed.length) {
cues = parsed;
if (active) translateCuesBatch();
}
});
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
if (!msg || !msg.type) return false;
if (msg.type === 'QY_SUB_ACTIVATE') {
if (active) stopOverlay();
else startOverlay();
sendResponse({ ok: true, active });
return false;
}
if (msg.type === 'QY_SUB_STOP') {
stopOverlay();
sendResponse({ ok: true });
return false;
}
if (msg.type === 'QY_LIVE_SUB_LINE') {
if (!active) startOverlay();
if (srcEl) {
srcEl.textContent = msg.src || '';
srcEl.style.display = bilingual && msg.src ? 'block' : 'none';
}
if (dstEl) dstEl.textContent = msg.dst || '';
if (statusEl && msg.status) statusEl.textContent = msg.status;
sendResponse({ ok: true });
return false;
}
return false;
});
})();
