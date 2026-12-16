// sw.js  (2026-12-16) 잠근 노트를 폰 브라우저 안에서 푸는 서비스 워커
// v/<원래 경로> 주소를 받으면 -> e/<비밀 이름> 을 받아 -> 비밀번호 열쇠로 풀어서 돌려줌
// 열쇠는 잠금 화면(index.html)이 IndexedDB 에 넣어 둠. 받은 조각은 캐시에도 넣어서 인터넷이 끊겨도 열림
const VERSION = 'pn-1';
const BASE = new URL('./', self.location).pathname;   // 예: /notes/
const VPRE = BASE + 'v/';
const CACHE = 'pn-blobs';
const enc = new TextEncoder();
let KEYS = null;

function idbGet(key) {
  return new Promise((ok, bad) => {
    const req = indexedDB.open('phone-note', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('k');
    req.onerror = () => bad(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction('k', 'readonly');
      const g = tx.objectStore('k').get(key);
      g.onsuccess = () => ok(g.result || null);
      g.onerror = () => bad(g.error);
    };
  });
}
async function keys() { if (!KEYS) KEYS = await idbGet('keys'); return KEYS; }
const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
async function nameOf(mac, p) { return hex(await crypto.subtle.sign('HMAC', mac, enc.encode('n:' + p))).slice(0, 32); }

const MIME = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', md: 'text/plain; charset=utf-8', txt: 'text/plain; charset=utf-8',
  lua: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  webp: 'image/webp', gif: 'image/gif', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm'
};
const mime = (p) => MIME[(p.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => { if (e.data === 'keys-changed') KEYS = null; });

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || e.request.method !== 'GET') return;
  if (url.pathname.startsWith(VPRE)) e.respondWith(serve(url, e.request));
});

// 인터넷 먼저(바뀐 게 있으면 받음), 안 되면 캐시
async function getBlob(name) {
  const u = BASE + 'e/' + name;
  try {
    const r = await fetch(u, { cache: 'no-cache' });
    if (r.ok) { (await caches.open(CACHE)).put(u, r.clone()); return r; }
    if (r.status === 404) return null;
  } catch (err) { /* 인터넷 없음 */ }
  return (await caches.open(CACHE)).match(u);
}

async function serve(url, req) {
  const k = await keys();
  if (!k) {
    if (req.mode === 'navigate') return Response.redirect(BASE, 302);
    return new Response('잠겨 있어', { status: 403 });
  }
  let p = decodeURIComponent(url.pathname.slice(VPRE.length)).normalize('NFC');
  if (p === '' || p.endsWith('/')) p += 'index.html';
  const r = await getBlob(await nameOf(k.mac, p));
  if (!r) return new Response('없는 파일: ' + p, { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const buf = new Uint8Array(await r.arrayBuffer());
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12), additionalData: enc.encode(p) }, k.aes, buf.slice(12));
    return new Response(plain, { headers: { 'Content-Type': mime(p), 'Cache-Control': 'no-store' } });
  } catch (err) {
    return new Response('못 풀었어 (비밀번호가 바뀌었으면 처음 화면에서 다시 넣어 줘): ' + p, { status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}
