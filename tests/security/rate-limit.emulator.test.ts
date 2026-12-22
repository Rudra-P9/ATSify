import { describe, it, expect, beforeEach } from 'vitest';
import { reserveAiQuota, type QuotaConfig } from '../../api/_lib/rateLimit';
import { getAdminFirestore } from '../../api/_lib/auth';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_PROJECT_ID = 'gen-lang-client-0350636404';

const TEST_CONFIG: QuotaConfig = {
  maxPerMinute: 2,
  maxPerDay: 5,
  maxConcurrent: 1,
  globalMaxPerDay: 50,
  globalMaxConcurrent: 3,
  freeTierOnly: true,
  dailyBudgetUsd: 0.03,
  monthlyBudgetUsd: 0.05,
  estimatedCostPerRequestUsd: 0.01,
};

describe('Financial protection integration tests (real Firestore Emulator)', () => {
  beforeEach(async () => {
    delete process.env.AI_EMERGENCY_DISABLE;
    const db = getAdminFirestore();
    if (db) {
      await db.collection('_rate_limits').doc('user_u1').delete();
      await db.collection('_rate_limits').doc('user_u2').delete();
      await db.collection('_rate_limits').doc('global_spend').delete();
    }
  });

  it('enforces per-user minute limit and releases concurrency lock', async () => {
    const r1 = await reserveAiQuota('u1', TEST_CONFIG);
    expect(r1.ok).toBe(true);
    if (r1.ok) await r1.release();

    const r2 = await reserveAiQuota('u1', TEST_CONFIG);
    expect(r2.ok).toBe(true);
    if (r2.ok) await r2.release();

    const r3 = await reserveAiQuota('u1', TEST_CONFIG);
    expect(r3.ok).toBe(false);
    if (r3.ok === false) expect((r3 as { status: number }).status).toBe(429);
  });

  it('blocks concurrent requests from the same user', async () => {
    const r1 = await reserveAiQuota('u1', TEST_CONFIG);
    expect(r1.ok).toBe(true);

    const r2 = await reserveAiQuota('u1', TEST_CONFIG);
    expect(r2.ok).toBe(false);
    if (r2.ok === false) expect((r2 as { status: number }).status).toBe(429);

    if (r1.ok) await r1.release();
  });

  it('enforces global daily budget across multiple users', async () => {
    const u1 = await reserveAiQuota('u1', TEST_CONFIG);
    expect(u1.ok).toBe(true);
    if (u1.ok) await u1.release();

    const u2 = await reserveAiQuota('u2', TEST_CONFIG);
    expect(u2.ok).toBe(true);
    if (u2.ok) await u2.release();

    const u1b = await reserveAiQuota('u1', TEST_CONFIG);
    expect(u1b.ok).toBe(true);
    if (u1b.ok) await u1b.release();

    // 4th request exceeds $0.03 daily budget
    const u2b = await reserveAiQuota('u2', TEST_CONFIG);
    expect(u2b.ok).toBe(false);
    if (u2b.ok === false) expect((u2b as { status: number }).status).toBe(503);
  });

  it('enforces AI_EMERGENCY_DISABLE=true immediately', async () => {
    process.env.AI_EMERGENCY_DISABLE = 'true';
    const r = await reserveAiQuota('u1', TEST_CONFIG);
    expect(r.ok).toBe(false);
    if (r.ok === false) expect((r as { status: number }).status).toBe(503);
  });

  it('enforces global monthly budget across multiple users', async () => {
    const monthlyConfig: QuotaConfig = {
      ...TEST_CONFIG,
      maxPerMinute: 10,
      maxPerDay: 10,
      dailyBudgetUsd: 1.0,
      monthlyBudgetUsd: 0.02,
      estimatedCostPerRequestUsd: 0.01,
    };

    const r1 = await reserveAiQuota('u1', monthlyConfig);
    expect(r1.ok).toBe(true);
    if (r1.ok) await r1.release();

    const r2 = await reserveAiQuota('u2', monthlyConfig);
    expect(r2.ok).toBe(true);
    if (r2.ok) await r2.release();

    // 3rd request exceeds $0.02 monthly budget
    const r3 = await reserveAiQuota('u1', monthlyConfig);
    expect(r3.ok).toBe(false);
    if (r3.ok === false) expect((r3 as { status: number }).status).toBe(503);
  });
});
