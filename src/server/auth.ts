import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { db } from "./db.ts";

const getSecret = () => process.env.JWT_SECRET || "super-secret-key-change-me";

// Local in-memory cache to throttle Firestore writes for lastActiveAt to once an hour per user
const userActivityCache = new Map<string, number>();

export interface AuthRequest extends Request {
  user?: {
    id: string;
    email: string;
    role: string;
    barbershopId: string;
    subscriptionStatus?: string;
    trialEndsAt?: string | null;
    appliedCoupon?: string | null;
    isLifetimeFree?: boolean;
  };
}

export function isSubscriptionAccessBlocked(user?: AuthRequest["user"]): boolean {
  if (!user) return true;
  if (user.isLifetimeFree === true) return false;

  const status = user.subscriptionStatus || "trial";
  if (status === "premium" || status === "active") return false;

  if (status === "trial") {
    if (!user.trialEndsAt) return false;
    const trialEndMs = new Date(user.trialEndsAt).getTime();
    return !Number.isNaN(trialEndMs) && Date.now() > trialEndMs;
  }

  // free_restricted, payment_failed, past_due, cancelled, etc.
  return true;
}

export function requireActiveSubscription(req: AuthRequest, res: Response, next: NextFunction) {
  if ((req as any).isAdminApiKey === true) {
    return next();
  }

  if (!req.user) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  if (isSubscriptionAccessBlocked(req.user)) {
    return res.status(403).json({
      error: "Funcionalidade disponível apenas no plano Premium. Regularize sua assinatura para continuar.",
    });
  }

  next();
}

export async function authenticate(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const token = authHeader.split(" ")[1];
  try {
    const decoded = jwt.verify(token, getSecret()) as any;
    
    // Verify barbershop still exists 
    const shopRef = db.collection("barbershops").doc(decoded.barbershopId);
    const shopDoc = await shopRef.get();
    if (!shopDoc.exists) {
      return res.status(401).json({ error: "Sessão inválida: Barbearia não encontrada" });
    }

    // Throttled update of lastActiveAt to avoid redundant database writes
    const lastUpdated = userActivityCache.get(decoded.id) || 0;
    const nowTime = Date.now();
    const ONE_HOUR = 60 * 60 * 1000;
    if (nowTime - lastUpdated > ONE_HOUR) {
      userActivityCache.set(decoded.id, nowTime);
      db.collection("users").doc(decoded.id).update({ lastActiveAt: new Date().toISOString() }).catch(err => {
        console.error("Failed to update lastActiveAt background task:", err);
      });
    }

    const barbershop = shopDoc.data();
    let currentStatus = barbershop?.subscriptionStatus || "trial";
    const isLifetimeFree = barbershop?.isLifetimeFree === true;

    // Support lifetime free premium access exclusively via barbershop.isLifetimeFree === true
    if (isLifetimeFree) {
      if (currentStatus !== "premium") {
        await shopRef.update({ subscriptionStatus: "premium" });
        currentStatus = "premium";
      }
    } else if (currentStatus === 'trial' && barbershop?.trialEndsAt) {
      const trialEndMs = new Date(barbershop.trialEndsAt).getTime();
      
      if (!Number.isNaN(trialEndMs) && Date.now() > trialEndMs) {
        await shopRef.update({ subscriptionStatus: 'free_restricted' });
        currentStatus = 'free_restricted';
      }
    }
    
    req.user = {
      ...decoded,
      subscriptionStatus: currentStatus,
      trialEndsAt: barbershop?.trialEndsAt ?? null,
      appliedCoupon: barbershop?.appliedCoupon ?? null,
      isLifetimeFree,
    };
    next();
  } catch (err: any) {
    console.error("JWT Verification failed:", err.message);
    res.status(401).json({ error: "Invalid token" });
  }
}


export function signToken(payload: any) {
  return jwt.sign(payload, getSecret(), { expiresIn: "7d" });
}
