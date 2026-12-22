import { getAdminFirestore } from './auth';

export interface QuotaConfig {
  maxPerMinute: number;
  maxPerDay: number;
  maxConcurrent: number;
  globalMaxPerDay: number;
  globalMaxConcurrent: number;
  freeTierOnly: boolean;
  dailyBudgetUsd: number;
  monthlyBudgetUsd: number;
  estimatedCostPerRequestUsd: number;
}

export const DEFAULT_QUOTA_CONFIG: QuotaConfig = {
  maxPerMinute: Number(process.env.AI_MAX_REQ_PER_MIN || 2),
  maxPerDay: Number(process.env.AI_MAX_REQ_PER_DAY || 5),
  maxConcurrent: Number(process.env.AI_MAX_CONCURRENT_PER_USER || 1),
  globalMaxPerDay: Number(process.env.AI_GLOBAL_MAX_REQ_PER_DAY || 50),
  globalMaxConcurrent: Number(process.env.AI_GLOBAL_MAX_CONCURRENT || 3),
  freeTierOnly: process.env.AI_FREE_TIER_ONLY !== 'false',
  dailyBudgetUsd: Number(process.env.AI_DAILY_BUDGET_USD || 5),
  monthlyBudgetUsd: Number(process.env.AI_MONTHLY_BUDGET_USD || 25),
  estimatedCostPerRequestUsd: Number(process.env.AI_EST_COST_PER_REQ_USD || 0.01),
};

export interface QuotaReservation {
  ok: true;
  release: () => Promise<void>;
}

export interface QuotaDenied {
  ok: false;
  status: 429 | 503;
  error: string;
}

function getDateKeys(now: Date) {
  const iso = now.toISOString();
  return {
    dayKey: iso.slice(0, 10),
    monthKey: iso.slice(0, 7),
    minuteKey: iso.slice(0, 16),
  };
}

export async function reserveAiQuota(
  uid: string,
  config: QuotaConfig = DEFAULT_QUOTA_CONFIG
): Promise<QuotaReservation | QuotaDenied> {
  if (process.env.AI_EMERGENCY_DISABLE === 'true') {
    return { ok: false, status: 503, error: 'AI analysis is temporarily disabled' };
  }

  const db = getAdminFirestore();
  if (!db) {
    // Fail-closed: never allow unlimited paid AI calls when quota store is unavailable
    return { ok: false, status: 503, error: 'Quota service unavailable' };
  }

  const now = new Date();
  const { dayKey, monthKey, minuteKey } = getDateKeys(now);
  const userRef = db.collection('_rate_limits').doc(`user_${uid}`);
  const globalRef = db.collection('_rate_limits').doc('global_spend');

  try {
    await db.runTransaction(async (tx) => {
      const [userSnap, globalSnap] = await Promise.all([tx.get(userRef), tx.get(globalRef)]);
      const userData = userSnap.data() || {};
      const globalData = globalSnap.data() || {};

      const inFlight = userData.inFlight === true && (userData.inFlightSince || 0) > Date.now() - 60_000;
      if (inFlight) {
        throw new Error('CONCURRENT_LIMIT');
      }

      const minuteCount = userData.minuteKey === minuteKey ? Number(userData.minuteCount || 0) : 0;
      if (minuteCount >= config.maxPerMinute) {
        throw new Error('MINUTE_LIMIT');
      }

      const dayCount = userData.dayKey === dayKey ? Number(userData.dayCount || 0) : 0;
      if (dayCount >= config.maxPerDay) {
        throw new Error('DAILY_LIMIT');
      }

      const globalDailySpend = globalData.dayKey === dayKey ? Number(globalData.dailySpendUsd || 0) : 0;
      if (globalDailySpend + config.estimatedCostPerRequestUsd > config.dailyBudgetUsd) {
        throw new Error('GLOBAL_DAILY_BUDGET');
      }

      const globalMonthlySpend = globalData.monthKey === monthKey ? Number(globalData.monthlySpendUsd || 0) : 0;
      if (globalMonthlySpend + config.estimatedCostPerRequestUsd > config.monthlyBudgetUsd) {
        throw new Error('GLOBAL_MONTHLY_BUDGET');
      }

      tx.set(
        userRef,
        {
          minuteKey,
          minuteCount: minuteCount + 1,
          dayKey,
          dayCount: dayCount + 1,
          inFlight: true,
          inFlightSince: Date.now(),
          updatedAt: Date.now(),
        },
        { merge: true }
      );

      tx.set(
        globalRef,
        {
          dayKey,
          dailySpendUsd: globalDailySpend + config.estimatedCostPerRequestUsd,
          monthKey,
          monthlySpendUsd: globalMonthlySpend + config.estimatedCostPerRequestUsd,
          updatedAt: Date.now(),
        },
        { merge: true }
      );
    });

    return {
      ok: true,
      release: async () => {
        try {
          await userRef.set({ inFlight: false, updatedAt: Date.now() }, { merge: true });
        } catch {
          // Best-effort release; 60s TTL guards against stuck locks
        }
      },
    };
  } catch (err: any) {
    const code = err?.message;
    if (code === 'CONCURRENT_LIMIT' || code === 'MINUTE_LIMIT' || code === 'DAILY_LIMIT') {
      return { ok: false, status: 429, error: 'Rate limit exceeded. Please try again shortly.' };
    }
    if (code === 'GLOBAL_DAILY_BUDGET' || code === 'GLOBAL_MONTHLY_BUDGET') {
      return { ok: false, status: 503, error: 'AI service quota reached. Using deterministic scoring.' };
    }
    return { ok: false, status: 503, error: 'Quota check failed' };
  }
}
