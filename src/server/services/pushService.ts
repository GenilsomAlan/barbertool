import crypto from "crypto";
import * as webpush from "web-push";
import { db } from "../db.ts";

export interface WebPushSubscriptionRecord {
  id: string;
  barbershopId: string;
  userId: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface WebPushClientLike {
  setVapidDetails: (subject: string, publicKey: string, privateKey: string) => void;
  sendNotification: (
    subscription: {
      endpoint: string;
      keys: {
        p256dh: string;
        auth: string;
      };
    },
    payload: string
  ) => Promise<any>;
}

const defaultWebPushClient: WebPushClientLike = {
  setVapidDetails: (subject, publicKey, privateKey) => {
    webpush.setVapidDetails(subject, publicKey, privateKey);
  },
  sendNotification: (subscription, payload) => {
    return webpush.sendNotification(subscription, payload);
  },
};

let customWebPushClient: WebPushClientLike | null = null;

/**
 * Permite substituir o cliente web-push apenas em testes automatizados.
 */
export function setWebPushClientForTests(client: WebPushClientLike | null) {
  customWebPushClient = client;
}

export function getVapidConfig() {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const rawSubject = (process.env.VAPID_SUBJECT || "").trim();
  const subject = rawSubject
    ? rawSubject.includes(":")
      ? rawSubject
      : `mailto:${rawSubject}`
    : "";

  return {
    publicKey,
    privateKey,
    subject,
    isConfigured: Boolean(publicKey && privateKey && subject),
  };
}

export function buildPushSubscriptionId(endpoint: string): string {
  return crypto.createHash("sha256").update(endpoint.trim()).digest("hex");
}

export function isValidPushEndpoint(endpoint: string): boolean {
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== "https:") return false;

    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

function formatAppointmentDatePtBr(dateStr: string): string {
  const clean = String(dateStr || "").trim();
  const isoLocalMatch = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(clean);
  if (isoLocalMatch) {
    const [, year, month, day, hour, minute] = isoLocalMatch;
    return `${day}/${month}/${year} às ${hour}:${minute}`;
  }

  const parsed = new Date(clean);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  return clean;
}

export interface NewAppointmentPushInput {
  barbershopId: string;
  barbershopName?: string | null;
  customerName: string;
  serviceName: string;
  barberName?: string | null;
  date: string;
}

/**
 * Envia notificação Web Push para todos os dispositivos inscritos da barbearia.
 * Nunca lança exceção e remove automaticamente inscrições expiradas (404/410).
 */
export async function sendNewAppointmentPushToBarbershop(
  input: NewAppointmentPushInput
): Promise<{ sent: number; failed: number; removed: number }> {
  let sent = 0;
  let failed = 0;
  let removed = 0;

  try {
    if (!input?.barbershopId) {
      return { sent: 0, failed: 0, removed: 0 };
    }

    const vapid = getVapidConfig();
    if (!vapid.isConfigured) {
      console.warn(
        "[PushService] VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY ou VAPID_SUBJECT não configurados. Disparo de push ignorado."
      );
      return { sent: 0, failed: 0, removed: 0 };
    }

    const subscriptionsSnap = await db
      .collection("barbershops")
      .doc(input.barbershopId)
      .collection("push_subscriptions")
      .get();

    if (subscriptionsSnap.empty) {
      return { sent: 0, failed: 0, removed: 0 };
    }

    const client = customWebPushClient || defaultWebPushClient;
    client.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

    const customerName = (input.customerName || "Cliente").trim();
    const serviceName = (input.serviceName || "Serviço").trim();
    const formattedDateTime = formatAppointmentDatePtBr(input.date);

    const payload = JSON.stringify({
      title: "Novo agendamento",
      body: `${customerName} agendou ${serviceName} para ${formattedDateTime}`,
      icon: "/pwa-192x192.png",
      badge: "/pwa-192x192.png",
      tag: `appointment-${input.barbershopId}`,
      data: {
        url: "/dashboard",
      },
    });

    for (const subDoc of subscriptionsSnap.docs) {
      const data = subDoc.data() as Partial<WebPushSubscriptionRecord> | undefined;
      const endpoint = (data?.endpoint || "").trim();
      const p256dh = (data?.keys?.p256dh || "").trim();
      const auth = (data?.keys?.auth || "").trim();

      if (!endpoint || !p256dh || !auth) {
        try {
          await subDoc.ref.delete();
          removed++;
        } catch (delErr: any) {
          console.error(
            `[PushService] Falha ao remover inscrição inválida (${subDoc.id}):`,
            delErr?.message || delErr
          );
        }
        continue;
      }

      try {
        await client.sendNotification(
          {
            endpoint,
            keys: { p256dh, auth },
          },
          payload
        );
        sent++;
      } catch (err: any) {
        const statusCode = Number(err?.statusCode ?? err?.status ?? 0);
        if (statusCode === 404 || statusCode === 410) {
          try {
            await subDoc.ref.delete();
            removed++;
            console.log(
              `[PushService] Inscrição expirada (${statusCode}) removida da barbearia ${input.barbershopId}.`
            );
          } catch (delErr: any) {
            failed++;
            console.error(
              `[PushService] Falha ao remover inscrição expirada (${statusCode}):`,
              delErr?.message || delErr
            );
          }
        } else {
          failed++;
          console.error(
            `[PushService] Falha ao enviar push para barbearia ${input.barbershopId} (status=${statusCode || "desconhecido"}):`,
            err?.message || err
          );
        }
      }
    }

    if (sent > 0) {
      console.log(
        `[PushService] Push de novo agendamento enviado (${sent} sucesso(s), ${removed} removida(s), ${failed} falha(s)) para barbearia ${input.barbershopId}.`
      );
    }

    return { sent, failed, removed };
  } catch (err: any) {
    console.error(
      "[PushService] Erro inesperado ao processar envio de push:",
      err?.message || err
    );
    return { sent, failed, removed };
  }
}
