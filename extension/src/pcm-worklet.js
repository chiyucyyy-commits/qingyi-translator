class QyPcmProcessor extends AudioWorkletProcessor {
process(inputs) {
const input = inputs && inputs[0];
if (!input || !input.length) return true;
const ch0 = input[0];
const ch1 = input[1];
const len = ch0.length;
const mono = new Float32Array(len);
let sumSq = 0;
for (let i = 0; i < len; i += 1) {
const s = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
mono[i] = s;
sumSq += s * s;
}
const rms = Math.sqrt(sumSq / Math.max(1, len));
this.port.postMessage({ mono, rms }, [mono.buffer]);
return true;
}
}
registerProcessor('qy-pcm-processor', QyPcmProcessor);
