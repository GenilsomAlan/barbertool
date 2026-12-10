import { api } from "../services/api.ts";

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function ensureServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/sw.js");
  if (!existing) {
    await navigator.serviceWorker.register("/sw.js");
  }
  return navigator.serviceWorker.ready;
}

export async function getCurrentDevicePushState(): Promise<{
  supported: boolean;
  permission: NotificationPermission;
  isSubscribed: boolean;
  endpoint: string | null;
}> {
  const supported = isPushSupported();
  const permission: NotificationPermission =
    typeof Notification !== "undefined" ? Notification.permission : "default";

  if (!supported) {
    return { supported: false, permission, isSubscribed: false, endpoint: null };
  }

  try {
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    if (!reg) {
      return { supported: true, permission, isSubscribed: false, endpoint: null };
    }
    const sub = await reg.pushManager.getSubscription();
    return {
      supported: true,
      permission,
      isSubscribed: Boolean(sub),
      endpoint: sub?.endpoint || null,
    };
  } catch {
    return { supported: true, permission, isSubscribed: false, endpoint: null };
  }
}

export async function subscribeDeviceToPush(): Promise<{
  ok: boolean;
  permission: NotificationPermission;
  reason?: "unsupported" | "denied" | "dismissed" | "error";
  message: string;
}> {
  if (!isPushSupported()) {
    return {
      ok: false,
      permission: typeof Notification !== "undefined" ? Notification.permission : "default",
      reason: "unsupported",
      message: "Seu navegador atual não suporta notificações push em segundo plano.",
    };
  }

  let permission: NotificationPermission = Notification.permission;
  if (permission === "default") {
    permission = await Notification.requestPermission();
  }

  if (permission === "denied") {
    return {
      ok: false,
      permission: "denied",
      reason: "denied",
      message:
        "Permissão negada no navegador. Clique no cadeado da barra de endereço e libere Notificações manualmente.",
    };
  }

  if (permission !== "granted") {
    return {
      ok: false,
      permission,
      reason: "dismissed",
      message: "Permissão de notificação não concedida.",
    };
  }

  const registration = await ensureServiceWorkerRegistration();
  const vapidResponse = await api.notifications.getVapidPublicKey();
  const publicKey = String(vapidResponse?.publicKey || "").trim();
  if (!publicKey) {
    return {
      ok: false,
      permission: "granted",
      reason: "error",
      message: "Chave pública VAPID não configurada no servidor.",
    };
  }

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  const json = subscription.toJSON();
  const endpoint = json?.endpoint || subscription.endpoint;
  const p256dh = json?.keys?.p256dh || "";
  const auth = json?.keys?.auth || "";

  if (!endpoint || !p256dh || !auth) {
    return {
      ok: false,
      permission: "granted",
      reason: "error",
      message: "Não foi possível obter as chaves de inscrição push do navegador.",
    };
  }

  await api.notifications.subscribePush({
    endpoint,
    keys: { p256dh, auth },
  });

  return {
    ok: true,
    permission: "granted",
    message: "Alertas push ativados neste dispositivo!",
  };
}

export async function unsubscribeDeviceFromPush(): Promise<{
  ok: boolean;
  message: string;
}> {
  if (!isPushSupported()) {
    return { ok: true, message: "Notificações push desativadas." };
  }

  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  const sub = reg ? await reg.pushManager.getSubscription() : null;

  if (sub) {
    try {
      await api.notifications.unsubscribePush(sub.endpoint);
    } finally {
      await sub.unsubscribe().catch(() => {});
    }
  }

  return {
    ok: true,
    message: "Notificações push desativadas neste dispositivo.",
  };
}
