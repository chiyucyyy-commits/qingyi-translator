(() => {
if (window.__QY_SUB_MAIN__) return;
window.__QY_SUB_MAIN__ = true;
const SUB_RE = /(api\/timedtext|aisubtitle|bfs\/subtitle|\.vtt(\?|$)|\.srt(\?|$)|caption|subtitle)/i;
function isSubUrl(url) {
return typeof url === 'string' && SUB_RE.test(url);
}
function emit(url, body) {
if (!body || body.length < 10 || body.length > 2500000) return;
try {
window.postMessage({ __qySub: 'track', url: String(url || ''), body: String(body) }, window.location.origin);
} catch (e) {
}
}
const origFetch = window.fetch;
if (typeof origFetch === 'function') {
window.fetch = function (...args) {
const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
const p = origFetch.apply(this, args);
if (isSubUrl(reqUrl)) {
p.then((res) => {
try {
if (res && res.ok) res.clone().text().then((txt) => emit(reqUrl, txt)).catch(() => {});
} catch (e) {
}
}).catch(() => {});
}
return p;
};
}
const origOpen = XMLHttpRequest.prototype.open;
const origSend = XMLHttpRequest.prototype.send;
XMLHttpRequest.prototype.open = function (method, url, ...rest) {
this.__qySubUrl = typeof url === 'string' ? url : '';
return origOpen.call(this, method, url, ...rest);
};
XMLHttpRequest.prototype.send = function (...args) {
if (isSubUrl(this.__qySubUrl)) {
this.addEventListener('load', () => {
try {
if (this.status >= 200 && this.status < 300 && typeof this.responseText === 'string') {
emit(this.__qySubUrl, this.responseText);
}
} catch (e) {
}
});
}
return origSend.apply(this, args);
};
})();
