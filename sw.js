/* 운영본부 포털 서비스 워커
   - 앱처럼 설치(홈 화면에 추가)할 수 있게 함
   - 알림을 누르면 포털을 열거나 이미 열린 창으로 이동
   - 화면 파일은 저장(캐시)하지 않음: 늘 최신 판을 받도록 (옛 화면이 남아 깨지는 일을 막음)
   - push: 나중에 서버 알림(앱을 닫아도 오는 알림)을 붙이면 여기서 받음 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = {body: e.data ? e.data.text() : ''}; }
  e.waitUntil(self.registration.showNotification(d.title || '운영본부 포털', {
    body: d.body || '', tag: d.tag || 'portal', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png',
    data: {url: d.url || self.registration.scope + '#org'},
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || self.registration.scope;
  e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(list => {
    for (const c of list) if (c.url.startsWith(self.registration.scope)) { c.focus(); return c.navigate ? c.navigate(url).catch(() => {}) : null; }
    return self.clients.openWindow(url);
  }));
});
