// 바통 서비스 워커: 한 번 연 뒤에는 인터넷이 없어도 앱이 열리게 한다.
// 앱 파일은 저장해 둔 것을 바로 보여 주고(그래서 바로 열린다), 뒤에서 새 버전을 받아 다음에 쓴다.
// index.html이 바뀌었으면 화면에 알려서 '지금 적용'을 누를 수 있게 한다. 글꼴은 바뀌지 않으므로 저장해 둔 것만 쓴다.
// 기록(localStorage)은 건드리지 않는다. 이 파일을 지워도 앱은 그대로 동작한다.
const CACHE = 'baton-shell-v3';
const FONTS = ['Light', 'Regular', 'Medium', 'SemiBold'].map((w) => 'fonts/Pretendard-' + w + '.subset.woff2');
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-180.png'].concat(FONTS);
const ROOT = new URL('./', self.location).pathname;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  // 같은 주소(예: 아이디.github.io)의 다른 앱 캐시는 지우지 않도록 'baton-'으로 시작하는 것만 정리한다.
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('baton-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 새로 받아 저장한다. 화면(index.html)의 내용이 달라졌으면 열려 있는 창에 알린다.
async function refresh(req, isPage) {
  const res = await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
  if (!res.ok) return res;
  const cache = await caches.open(CACHE), key = isPage ? 'index.html' : req;
  const old = isPage ? await cache.match(key) : null;
  await cache.put(key, res.clone());
  if (isPage) await cache.put('./', res.clone());
  if (old && (await old.text()) !== (await res.clone().text())) {
    const wins = await self.clients.matchAll({ type: 'window' });
    wins.forEach((w) => w.postMessage('baton-updated'));
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(ROOT)) return;
  const path = url.pathname.slice(ROOT.length);
  const isPage = req.mode === 'navigate' || path === '' || path === 'index.html';
  if (path.startsWith('fonts/')) {
    e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {}); }
      return res;
    })));
    return;
  }
  e.respondWith(
    caches.match(isPage ? 'index.html' : req, { ignoreSearch: true }).then((hit) => {
      const fresh = refresh(req, isPage);
      if (!hit) return fresh;
      e.waitUntil(fresh.catch(() => {})); // 인터넷이 없으면 조용히 넘어간다
      return hit;
    })
  );
});
