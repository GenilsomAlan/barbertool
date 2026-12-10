self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "Novo agendamento",
    body: "Você recebeu um novo agendamento no BarberTool.",
    icon: "/pwa-192x192.png",
    badge: "/pwa-192x192.png",
    tag: "barbertool-appointment",
    data: { url: "/dashboard" },
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        ...payload,
        ...parsed,
        data: {
          url: "/dashboard",
          ...(parsed && parsed.data ? parsed.data : {}),
        },
      };
    } catch {
      const text = event.data.text();
      if (text) {
        payload.body = text;
      }
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon || "/pwa-192x192.png",
      badge: payload.badge || "/pwa-192x192.png",
      tag: payload.tag || "barbertool-appointment",
      data: payload.data,
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const rawUrl =
    (event.notification &&
      event.notification.data &&
      event.notification.data.url) ||
    "/dashboard";
  const targetUrl = new URL(rawUrl, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url && client.url.startsWith(self.location.origin)) {
            if ("focus" in client) {
              return client.focus().then((focusedClient) => {
                if (
                  focusedClient &&
                  "navigate" in focusedClient &&
                  !focusedClient.url.includes("/dashboard")
                ) {
                  return focusedClient.navigate(targetUrl);
                }
                return focusedClient;
              });
            }
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
