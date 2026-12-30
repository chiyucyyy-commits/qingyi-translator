let mediaStream = null;
let audioCtx = null;
let workletNode = null;
let activeTabId = null;
let speechChunks = [];
let speechSamples = 0;
let silenceMs = 0;
let inSpeech = false;
const RMS_THRESHOLD = 0.012;
const TARGET_RATE = 16000;

function downsampleTo16k(chunks, totalLen, srcRate) {
const merged = new Float32Array(totalLen);
let off = 0;
for (const c of chunks) {
merged.set(c, off);
off += c.length;
}
if (srcRate === TARGET_RATE) return merged;
const ratio = srcRate / TARGET_RATE;
const outLen = Math.max(1, Math.floor(totalLen / ratio));
const out = new Float32Array(outLen);
for (let i = 0; i < outLen; i += 1) {
const idx = Math.min(totalLen - 1, Math.floor(i * ratio));
out[i] = merged[idx];
}
return out;
}
function encodeWav16k(samples) {
const len = samples.length;
const buf = new ArrayBuffer(44 + len * 2);
const view = new DataView(buf);
const writeStr = (o, s) => { for (let i = 0; i < s.length; i += 1) view.setUint8(o + i, s.charCodeAt(i)); };
writeStr(0, 'RIFF');
view.setUint32(4, 36 + len * 2, true);
writeStr(8, 'WAVE');
writeStr(12, 'fmt ');
view.setUint32(16, 16, true);
view.setUint16(20, 1, true);
view.setUint16(22, 1, true);
view.setUint32(24, TARGET_RATE, true);
view.setUint32(28, TARGET_RATE * 2, true);
view.setUint16(32, 2, true);
view.setUint16(34, 16, true);
writeStr(36, 'data');
view.setUint32(40, len * 2, true);
let offset = 44;
for (let i = 0; i < len; i += 1) {
const s = Math.max(-1, Math.min(1, samples[i]));
view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
offset += 2;
}
const bytes = new Uint8Array(buf);
let bin = '';
const step = 0x8000;
for (let i = 0; i < bytes.length; i += step) {
bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
}
return btoa(bin);
}
function flushSpeech() {
if (!speechChunks.length || !audioCtx) return;
const srcRate = audioCtx.sampleRate || 48000;
const durSec = speechSamples / srcRate;
const chunks = speechChunks;
const total = speechSamples;
speechChunks = [];
speechSamples = 0;
silenceMs = 0;
inSpeech = false;
if (durSec < 0.8) return;
const ds = downsampleTo16k(chunks, total, srcRate);
const wavBase64 = encodeWav16k(ds);
chrome.runtime.sendMessage({ type: 'QY_ASR_CHUNK', tabId: activeTabId, wavBase64 });
}
function stopCapture() {
speechChunks = [];
speechSamples = 0;
silenceMs = 0;
inSpeech = false;
activeTabId = null;
if (workletNode) {
try { workletNode.disconnect(); } catch (e) {}
workletNode = null;
}
if (audioCtx) {
try { audioCtx.close(); } catch (e) {}
audioCtx = null;
}
if (mediaStream) {
mediaStream.getTracks().forEach((t) => t.stop());
mediaStream = null;
}
}
async function startCapture(streamId, tabId) {
stopCapture();
activeTabId = tabId;
mediaStream = await navigator.mediaDevices.getUserMedia({
audio: {
mandatory: {
chromeMediaSource: 'tab',
chromeMediaSourceId: streamId
}
},
video: false
});
audioCtx = new AudioContext();
const source = audioCtx.createMediaStreamSource(mediaStream);
source.connect(audioCtx.destination);
await audioCtx.audioWorklet.addModule(chrome.runtime.getURL('src/pcm-worklet.js'));
workletNode = new AudioWorkletNode(audioCtx, 'qy-pcm-processor');
source.connect(workletNode);
const chunkMs = (128 / (audioCtx.sampleRate || 48000)) * 1000;
workletNode.port.onmessage = (ev) => {
const data = ev.data;
if (!data || !data.mono) return;
const mono = data.mono;
const rms = data.rms || 0;
if (rms >= RMS_THRESHOLD) {
inSpeech = true;
silenceMs = 0;
speechChunks.push(mono);
speechSamples += mono.length;
if (speechSamples / (audioCtx.sampleRate || 48000) >= 6.0) flushSpeech();
} else if (inSpeech) {
speechChunks.push(mono);
speechSamples += mono.length;
silenceMs += chunkMs;
if (silenceMs >= 650) flushSpeech();
}
};
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
if (!msg || !msg.type) return false;
if (msg.type === 'QY_OFFSCREEN_START') {
startCapture(msg.streamId, msg.tabId).then(() => sendResponse({ ok: true })).catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
return true;
}
if (msg.type === 'QY_OFFSCREEN_STOP') {
stopCapture();
sendResponse({ ok: true });
return false;
}
return false;
});
