import { Express, Response } from "express";
import { authenticate, requireActiveSubscription, AuthRequest } from "../auth.ts";
import { db } from "../db.ts";
import { v4 as uuidv4 } from "uuid";
import {
  buildPushSubscriptionId,
  getVapidConfig,
  isValidPushEndpoint,
} from "../services/pushService.ts";

export function setupNotificationRoutes(app: Express) {
  // List notifications
  app.get("/api/notifications", authenticate, requireActiveSubscription, async (req: AuthRequest, res: Response) => {
    try {
      const snapshot = await db.collection("barbershops")
        .doc(req.user?.barbershopId!)
        .collection("notifications")
        .orderBy("createdAt", "desc")
        .limit(50)
        .get();
      
      const notifications = snapshot.docs.map(doc => doc.data());
      res.json(notifications);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to fetch notifications" });
    }
  });

  // Get VAPID Public Key for browser PushManager subscription
  app.get("/api/notifications/vapid-public-key", authenticate, requireActiveSubscription, async (req: AuthRequest, res: Response) => {
    const vapid = getVapidConfig();
    if (!vapid.isConfigured) {
      return res.status(503).json({
        error: "Notificações push não configuradas no servidor.",
      });
    }
    res.json({ publicKey: vapid.publicKey });
  });

  // Save or update PushSubscription for current barbershop/user device
  app.post("/api/notifications/push-subscribe", authenticate, requireActiveSubscription, async (req: AuthRequest, res: Response) => {
    try {
      const barbershopId = req.user?.barbershopId!;
      const userId = req.user?.id!;
      const endpoint = typeof req.body?.endpoint === "string" ? req.body.endpoint.trim() : "";
      const p256dh = typeof req.body?.keys?.p256dh === "string" ? req.body.keys.p256dh.trim() : "";
      const authKey = typeof req.body?.keys?.auth === "string" ? req.body.keys.auth.trim() : "";

      if (!endpoint || !isValidPushEndpoint(endpoint) || !p256dh || !authKey) {
        return res.status(400).json({
          error: "Dados de inscrição push inválidos.",
        });
      }

      const subId = buildPushSubscriptionId(endpoint);
      const subRef = db
        .collection("barbershops")
        .doc(barbershopId)
        .collection("push_subscriptions")
        .doc(subId);

      const existing = await subRef.get();
      const now = new Date().toISOString();
      const createdAt = existing.exists ? existing.data()?.createdAt || now : now;

      await subRef.set({
        id: subId,
        barbershopId,
        userId,
        endpoint,
        keys: {
          p256dh,
          auth: authKey,
        },
        userAgent: String(req.headers["user-agent"] || "").slice(0, 300),
        createdAt,
        updatedAt: now,
      });

      res.status(201).json({ success: true, id: subId });
    } catch (err) {
      console.error("[Push Subscribe] Erro ao salvar inscrição:", err);
      res.status(500).json({ error: "Falha ao salvar inscrição de notificações push." });
    }
  });

  // Remove PushSubscription by endpoint for current barbershop
  app.delete("/api/notifications/push-unsubscribe", authenticate, requireActiveSubscription, async (req: AuthRequest, res: Response) => {
    try {
      const barbershopId = req.user?.barbershopId!;
      const rawEndpoint =
        typeof req.body?.endpoint === "string"
          ? req.body.endpoint
          : typeof req.query?.endpoint === "string"
          ? req.query.endpoint
          : "";
      const endpoint = rawEndpoint.trim();

      if (!endpoint) {
        return res.status(400).json({ error: "Endpoint da inscrição é obrigatório." });
      }

      const collectionRef = db
        .collection("barbershops")
        .doc(barbershopId)
        .collection("push_subscriptions");

      let removed = 0;
      const docId = buildPushSubscriptionId(endpoint);
      const directDoc = await collectionRef.doc(docId).get();
      if (directDoc.exists) {
        await directDoc.ref.delete();
        removed++;
      }

      const matchingSnap = await collectionRef.where("endpoint", "==", endpoint).get();
      for (const doc of matchingSnap.docs) {
        if (doc.id !== docId) {
          await doc.ref.delete();
          removed++;
        }
      }

      res.json({ success: true, removed });
    } catch (err) {
      console.error("[Push Unsubscribe] Erro ao remover inscrição:", err);
      res.status(500).json({ error: "Falha ao remover inscrição de notificações push." });
    }
  });

  // Mark all as read
  app.post("/api/notifications/read-all", authenticate, requireActiveSubscription, async (req: AuthRequest, res: Response) => {
    try {
      const snapshot = await db.collection("barbershops")
        .doc(req.user?.barbershopId!)
        .collection("notifications")
        .where("isRead", "==", false)
        .get();

      const batch = db.batch();
      snapshot.docs.forEach(doc => {
        batch.update(doc.ref, { isRead: true });
      });
      await batch.commit();

      res.json({ success: true });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to update notifications" });
    }
  });

  // Delete all notifications
  app.delete("/api/notifications/all", authenticate, requireActiveSubscription, async (req: AuthRequest, res: Response) => {
    try {
      const snapshot = await db.collection("barbershops")
        .doc(req.user?.barbershopId!)
        .collection("notifications")
        .get();

      const batch = db.batch();
      snapshot.docs.forEach(doc => {
        batch.delete(doc.ref);
      });
      await batch.commit();

      res.json({ success: true });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to delete notifications" });
    }
  });
}

export async function createNotification(barbershopId: string, title: string, message: string, type: string) {
  try {
    const id = uuidv4();
    await db.collection("barbershops")
      .doc(barbershopId)
      .collection("notifications")
      .doc(id)
      .set({
        id,
        barbershopId,
        title,
        message,
        type,
        isRead: false,
        createdAt: new Date().toISOString()
      });
  } catch (err) {
    console.error("Failed to create notification:", err);
  }
}

