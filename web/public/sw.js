/**
 * 공공임대모아 서비스워커 — 웹푸시 수신 전용
 * 오프라인 캐싱은 하지 않는다. 정보가 최신인 것이 이 서비스의 핵심이라
 * 오래된 공고를 캐시에서 보여주는 쪽이 더 나쁘다.
 */

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch {
    payload = { title: "공공임대모아", body: event.data.text(), url: "/" };
  }

  event.waitUntil(
    self.registration.showNotification(payload.title || "공공임대모아", {
      body: payload.body || "",
      icon: "/icon-192.png",
      badge: "/badge-72.png",
      tag: payload.tag || "home-moa",
      data: { url: payload.url || "/" },
      requireInteraction: false,
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      // 이미 열린 탭이 있으면 그 탭을 쓴다 — 탭을 계속 늘리지 않기 위해
      for (const client of list) {
        if ("focus" in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
