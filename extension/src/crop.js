(() => {
if (window.__QY_CROP_LOADED__) return;
window.__QY_CROP_LOADED__ = true;
const QY = globalThis.QY;
let host = null;
let root = null;
let dragRect = null;
let startPt = null;
let onKeyDown = null;

function cleanup() {
if (onKeyDown) {
window.removeEventListener('keydown', onKeyDown, true);
onKeyDown = null;
}
if (host && host.parentNode) host.parentNode.removeChild(host);
host = null;
root = null;
dragRect = null;
startPt = null;
}
function ensureHost() {
cleanup();
host = document.createElement('div');
host.setAttribute('data-qy', 'crop');
host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;';
root = host.attachShadow({ mode: 'open' });
root.innerHTML = '<style>:host{all:initial;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif}.mask{position:fixed;inset:0;background:rgba(15,23,42,.36);cursor:crosshair;user-select:none}.tip{position:fixed;top:16px;left:50%;transform:translateX(-50%);background:#18181b;color:#fff;padding:7px 14px;border-radius:999px;font-size:12.5px;box-shadow:0 8px 24px rgba(0,0,0,.3);pointer-events:none;white-space:nowrap}.box{position:fixed;border:2px solid #2563eb;background:rgba(37,99,235,.12);display:none;pointer-events:none}.panel{position:fixed;right:18px;top:18px;width:min(400px,calc(100vw - 36px));max-height:calc(100vh - 36px);display:none;flex-direction:column;background:#fff;color:#111827;border-radius:14px;border:1px solid rgba(17,24,39,.1);box-shadow:0 18px 48px rgba(15,23,42,.26);overflow:hidden}@media(prefers-color-scheme:dark){.panel{background:#18181b;color:#f4f4f5;border-color:rgba(255,255,255,.12)}}.phead{display:flex;align-items:center;justify-content:space-between;padding:10px 14px;border-bottom:1px solid rgba(127,127,127,.16);font-weight:600;font-size:13.5px}.pbody{padding:12px 14px;overflow-y:auto;display:flex;flex-direction:column;gap:10px}.summary{font-size:13px;padding:8px 10px;border-radius:8px;background:rgba(37,99,235,.08);color:inherit}.blk{padding:8px 10px;border-radius:8px;background:rgba(127,127,127,.08)}.blk-src{font-size:12px;opacity:.7;margin-bottom:3px}.blk-dst{font-size:14px;line-height:1.6}.btn{border:1px solid rgba(127,127,127,.25);background:transparent;color:inherit;border-radius:7px;padding:4px 9px;font-size:12px;cursor:pointer}.btn:hover{background:rgba(127,127,127,.12)}.err{color:#dc2626;font-size:13px}.patch-wrap{position:fixed;pointer-events:none}.patch{position:absolute;background:rgba(255,255,255,.92);color:#111827;border:1px solid rgba(37,99,235,.4);border-radius:4px;padding:2px 5px;font-size:12px;line-height:1.35;overflow:hidden;pointer-events:auto;box-shadow:0 2px 8px rgba(0,0,0,.15)}@media(prefers-color-scheme:dark){.patch{background:rgba(24,24,27,.92);color:#f4f4f5}}</style><div class="mask"><div class="tip">拖动框选需要翻译的图片区域 · 按 ESC 退出</div><div class="box"></div></div><div class="patch-wrap"></div><div class="panel"><div class="phead"><span>轻译 · 图片翻译</span><div style="display:flex;gap:6px"><button class="btn copy-all" type="button" hidden>复制全部</button><button class="btn close" type="button">关闭</button></div></div><div class="pbody"></div></div>';
document.documentElement.appendChild(host);
onKeyDown = (e) => { if (e.key === 'Escape') cleanup(); };
window.addEventListener('keydown', onKeyDown, true);
root.querySelector('.close').addEventListener('click', cleanup);
}
function showPanelLoading(msgText) {
const mask = root.querySelector('.mask');
if (mask) mask.style.display = 'none';
host.style.pointerEvents = 'none';
const panel = root.querySelector('.panel');
panel.style.display = 'flex';
panel.style.pointerEvents = 'auto';
const body = root.querySelector('.pbody');
body.innerHTML = '';
const div = document.createElement('div');
div.textContent = msgText || '正在识别并翻译图片…';
body.appendChild(div);
}
function renderResult(resp, anchorRect) {
const body = root.querySelector('.pbody');
body.innerHTML = '';
const copyBtn = root.querySelector('.copy-all');
if (!resp || !resp.ok) {
copyBtn.hidden = true;
const err = document.createElement('div');
err.className = 'err';
err.textContent = (resp && resp.error) || '图片翻译失败';
body.appendChild(err);
return;
}
if (resp.summary) {
const sum = document.createElement('div');
sum.className = 'summary';
sum.textContent = resp.summary;
body.appendChild(sum);
}
const allDst = [];
(resp.blocks || []).forEach((b) => {
const card = document.createElement('div');
card.className = 'blk';
if (b.src) {
const s = document.createElement('div');
s.className = 'blk-src';
s.textContent = b.src;
card.appendChild(s);
}
const d = document.createElement('div');
d.className = 'blk-dst';
d.textContent = b.dst || '';
card.appendChild(d);
body.appendChild(card);
if (b.dst) allDst.push(b.dst);
});
if (allDst.length) {
copyBtn.hidden = false;
copyBtn.onclick = async () => {
try { await navigator.clipboard.writeText(allDst.join('\n')); } catch (e) {}
copyBtn.textContent = '已复制';
setTimeout(() => { copyBtn.textContent = '复制全部'; }, 1200);
};
}
if (resp.overlayExperimental && anchorRect && anchorRect.width > 20 && anchorRect.height > 20) {
const wrap = root.querySelector('.patch-wrap');
wrap.innerHTML = '';
wrap.style.left = anchorRect.left + 'px';
wrap.style.top = anchorRect.top + 'px';
wrap.style.width = anchorRect.width + 'px';
wrap.style.height = anchorRect.height + 'px';
(resp.blocks || []).forEach((b) => {
if (!b.bbox || !b.dst) return;
const [x1, y1, x2, y2] = b.bbox;
const p = document.createElement('div');
p.className = 'patch';
p.style.left = (x1 / 10) + '%';
p.style.top = (y1 / 10) + '%';
p.style.width = Math.max(8, (x2 - x1) / 10) + '%';
p.style.minHeight = Math.max(4, (y2 - y1) / 10) + '%';
p.textContent = b.dst;
if (b.src) p.title = b.src;
wrap.appendChild(p);
});
}
}
function cropDataUrl(fullDataUrl, rect) {
return new Promise((resolve, reject) => {
const img = new Image();
img.onload = () => {
const dpr = window.devicePixelRatio || 1;
const sx = Math.max(0, Math.round(rect.left * dpr));
const sy = Math.max(0, Math.round(rect.top * dpr));
const sw = Math.max(1, Math.min(img.width - sx, Math.round(rect.width * dpr)));
const sh = Math.max(1, Math.min(img.height - sy, Math.round(rect.height * dpr)));
const scale = Math.min(1, 1600 / Math.max(sw, sh));
const cw = Math.max(1, Math.round(sw * scale));
const ch = Math.max(1, Math.round(sh * scale));
const canvas = document.createElement('canvas');
canvas.width = cw;
canvas.height = ch;
const ctx = canvas.getContext('2d');
ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);
resolve(canvas.toDataURL('image/jpeg', 0.86));
};
img.onerror = () => reject(new Error('裁剪图片失败'));
img.src = fullDataUrl;
});
}
async function startCrop() {
ensureHost();
const settings = QY ? await QY.getSettings() : {};
const tip = root.querySelector('.tip');
if (!settings.visionPrivacyNoticed) {
const ep = settings.visionBaseUrl || settings.llmBaseUrl || '所配视觉模型';
tip.textContent = '拖动框选翻译（首次提示：截屏将发送至 ' + ep + '）· 按 ESC 退出';
if (QY) QY.saveSettings({ visionPrivacyNoticed: true });
}
const mask = root.querySelector('.mask');
const box = root.querySelector('.box');
mask.addEventListener('mousedown', (e) => {
if (e.button !== 0) return;
startPt = { x: e.clientX, y: e.clientY };
dragRect = { left: e.clientX, top: e.clientY, width: 0, height: 0 };
box.style.display = 'block';
box.style.left = e.clientX + 'px';
box.style.top = e.clientY + 'px';
box.style.width = '0px';
box.style.height = '0px';
});
mask.addEventListener('mousemove', (e) => {
if (!startPt) return;
const left = Math.min(startPt.x, e.clientX);
const top = Math.min(startPt.y, e.clientY);
const width = Math.abs(e.clientX - startPt.x);
const height = Math.abs(e.clientY - startPt.y);
dragRect = { left, top, width, height };
box.style.left = left + 'px';
box.style.top = top + 'px';
box.style.width = width + 'px';
box.style.height = height + 'px';
});
mask.addEventListener('mouseup', async () => {
if (!startPt || !dragRect) return;
const rect = dragRect;
startPt = null;
if (rect.width < 12 || rect.height < 12) {
box.style.display = 'none';
return;
}
mask.style.display = 'none';
await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
showPanelLoading('正在截取并识别图片…');
chrome.runtime.sendMessage({ type: 'QY_CAPTURE_TAB' }, async (cap) => {
if (!cap || !cap.ok || !cap.dataUrl) {
renderResult({ ok: false, error: (cap && cap.error) || '截屏失败' }, rect);
return;
}
try {
const cropped = await cropDataUrl(cap.dataUrl, rect);
chrome.runtime.sendMessage({ type: 'QY_TRANSLATE_IMAGE', dataUrl: cropped }, (res) => {
renderResult(res, rect);
});
} catch (err) {
renderResult({ ok: false, error: String((err && err.message) || err) }, rect);
}
});
});
}
async function translateImageBySrc(srcUrl) {
ensureHost();
showPanelLoading('正在读取并翻译目标图片…');
chrome.runtime.sendMessage({ type: 'QY_TRANSLATE_IMAGE', srcUrl }, (res) => {
renderResult(res, null);
});
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
if (!msg || !msg.type) return false;
if (msg.type === 'QY_CROP_START') {
startCrop();
sendResponse({ ok: true });
return false;
}
if (msg.type === 'QY_IMAGE_SRC_TRANSLATE' && msg.srcUrl) {
translateImageBySrc(msg.srcUrl);
sendResponse({ ok: true });
return false;
}
if (msg.type === 'QY_CROP_CLOSE') {
cleanup();
sendResponse({ ok: true });
return false;
}
return false;
});
})();
