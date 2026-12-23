// 온라인 우선 서비스워커: 화면 이동(페이지 요청)만 다루고, 로그인·기록 데이터·이미지·코드 파일은 절대 저장하지 않습니다.
// 인터넷이 끊겼을 때만 안내 페이지를 보여줍니다. 그래서 새 버전이 배포되면 항상 최신 화면이 열립니다.
const CACHE = 'hl-offline-v1'
const OFFLINE = '/offline.html'
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.add(OFFLINE))); self.skipWaiting() })
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', e => {
  const r = e.request
  if (r.mode === 'navigate') e.respondWith(fetch(r).catch(() => caches.match(OFFLINE)))
})
