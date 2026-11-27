import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  loadSubscriptionPaymentsFromFirestore,
  saveSubscriptionPaymentToFirestoreAsync,
} from './firestorePersistence';

export type PaymentReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface SubscriptionPaymentRecord {
  id: string;
  userId: string;
  userEmail: string;
  userFullName: string;
  amount: number;
  currency: string;
  transactionRef: string;
  note: string;
  screenshotDataUrl: string;
  status: PaymentReviewStatus;
  planDays: number;
  submittedAtMs: number;
  submittedAt: string;
  reviewedAtMs: number | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewNote: string | null;
}

export interface SubscriptionPaymentSummary {
  id: string;
  userId: string;
  userEmail: string;
  userFullName: string;
  amount: number;
  currency: string;
  transactionRef: string;
  note: string;
  hasScreenshot: boolean;
  status: PaymentReviewStatus;
  planDays: number;
  submittedAtMs: number;
  submittedAt: string;
  reviewedAtMs: number | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewNote: string | null;
}

interface PersistedPaymentsState {
  version: number;
  payments: SubscriptionPaymentRecord[];
  updatedAt: string;
}

const PAYMENTS_STATE_FILE = path.resolve(process.cwd(), 'youtra_payments_state.json');
const MAX_SCREENSHOT_DATA_URL_BYTES = 700_000; // ~500KB binary image, safely under Firestore 1MB doc limit
const ALLOWED_IMAGE_PREFIXES = [
  'data:image/jpeg;base64,',
  'data:image/jpg;base64,',
  'data:image/png;base64,',
  'data:image/webp;base64,',
];

let paymentsList: SubscriptionPaymentRecord[] = [];
let storeLoaded = false;

function persistPaymentsLocal(): void {
  const payload: PersistedPaymentsState = {
    version: 1,
    payments: paymentsList,
    updatedAt: new Date().toISOString(),
  };
  try {
    const tmpFile = `${PAYMENTS_STATE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpFile, PAYMENTS_STATE_FILE);
  } catch (err) {
    console.error('[PaymentStore] Failed to persist payments locally:', err);
  }
}

export function loadPaymentStore(): void {
  if (storeLoaded) return;
  storeLoaded = true;
  try {
    if (fs.existsSync(PAYMENTS_STATE_FILE)) {
      const raw = fs.readFileSync(PAYMENTS_STATE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedPaymentsState>;
      if (Array.isArray(parsed.payments)) {
        paymentsList = parsed.payments.filter(p => p && typeof p.id === 'string' && typeof p.userId === 'string');
      }
    }
  } catch (err) {
    console.warn('[PaymentStore] Could not read local payment store, starting fresh:', err);
  }
}

export async function hydratePaymentStoreFromFirestore(): Promise<{ hydrated: boolean; count: number }> {
  loadPaymentStore();
  const remote = await loadSubscriptionPaymentsFromFirestore<SubscriptionPaymentRecord>();
  if (!remote || remote.length === 0) {
    return { hydrated: false, count: paymentsList.length };
  }

  const byId = new Map<string, SubscriptionPaymentRecord>();
  for (const p of paymentsList) {
    if (p?.id) byId.set(p.id, p);
  }
  for (const rp of remote) {
    if (!rp?.id) continue;
    const local = byId.get(rp.id);
    if (!local) {
      byId.set(rp.id, rp);
    } else {
      const localTs = Math.max(local.reviewedAtMs || 0, local.submittedAtMs || 0);
      const remoteTs = Math.max(rp.reviewedAtMs || 0, rp.submittedAtMs || 0);
      byId.set(rp.id, remoteTs >= localTs ? rp : local);
    }
  }

  paymentsList = Array.from(byId.values()).sort((a, b) => b.submittedAtMs - a.submittedAtMs);
  persistPaymentsLocal();
  console.log(`[PaymentStore] Hydrated ${paymentsList.length} subscription payment record(s) from Firestore.`);
  return { hydrated: true, count: paymentsList.length };
}

export function validateScreenshotDataUrl(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const str = String(raw || '').trim();
  if (!str) {
    return { ok: false, error: 'Please attach a payment confirmation screenshot.' };
  }
  if (str.length > MAX_SCREENSHOT_DATA_URL_BYTES) {
    return {
      ok: false,
      error: 'Payment screenshot is too large. Please upload a PNG, JPG, or WEBP image under 500 KB.',
    };
  }
  const matchedPrefix = ALLOWED_IMAGE_PREFIXES.find(prefix => str.startsWith(prefix));
  if (!matchedPrefix) {
    return {
      ok: false,
      error: 'Unsupported image format. Please upload a PNG, JPG, or WEBP screenshot.',
    };
  }
  const base64Body = str.slice(matchedPrefix.length);
  if (base64Body.length < 64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64Body)) {
    return { ok: false, error: 'Uploaded screenshot file appears corrupted. Please choose a valid image.' };
  }
  return { ok: true, value: str };
}

export function toPaymentSummary(rec: SubscriptionPaymentRecord): SubscriptionPaymentSummary {
  return {
    id: rec.id,
    userId: rec.userId,
    userEmail: rec.userEmail,
    userFullName: rec.userFullName,
    amount: rec.amount,
    currency: rec.currency,
    transactionRef: rec.transactionRef,
    note: rec.note,
    hasScreenshot: Boolean(rec.screenshotDataUrl),
    status: rec.status,
    planDays: rec.planDays,
    submittedAtMs: rec.submittedAtMs,
    submittedAt: rec.submittedAt,
    reviewedAtMs: rec.reviewedAtMs,
    reviewedAt: rec.reviewedAt,
    reviewedBy: rec.reviewedBy,
    reviewNote: rec.reviewNote,
  };
}

export function createPaymentSubmission(input: {
  userId: string;
  userEmail: string;
  userFullName: string;
  amount: number;
  currency: string;
  transactionRef: string;
  note: string;
  screenshotDataUrl: string;
  planDays: number;
}): { ok: true; payment: SubscriptionPaymentRecord } | { ok: false; error: string; statusCode?: number } {
  loadPaymentStore();

  const existingPending = paymentsList.filter(
    p => p.userId === input.userId && p.status === 'PENDING'
  );
  if (existingPending.length >= 3) {
    return {
      ok: false,
      statusCode: 429,
      error: 'You already have 3 payment receipts awaiting Admin review. Please wait for confirmation before submitting another.',
    };
  }

  const now = Date.now();
  const record: SubscriptionPaymentRecord = {
    id: `pay_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    userId: input.userId,
    userEmail: input.userEmail,
    userFullName: input.userFullName,
    amount: Number(input.amount.toFixed(2)),
    currency: input.currency,
    transactionRef: input.transactionRef,
    note: input.note,
    screenshotDataUrl: input.screenshotDataUrl,
    status: 'PENDING',
    planDays: Math.max(1, Math.min(365, Math.round(input.planDays || 30))),
    submittedAtMs: now,
    submittedAt: new Date(now).toISOString(),
    reviewedAtMs: null,
    reviewedAt: null,
    reviewedBy: null,
    reviewNote: null,
  };

  paymentsList.unshift(record);
  persistPaymentsLocal();
  saveSubscriptionPaymentToFirestoreAsync(record as unknown as Record<string, any>);
  return { ok: true, payment: record };
}

export function getPaymentsForUser(userId: string): SubscriptionPaymentRecord[] {
  loadPaymentStore();
  return paymentsList
    .filter(p => p.userId === userId)
    .sort((a, b) => b.submittedAtMs - a.submittedAtMs);
}

export function getAllPaymentsSummaries(): SubscriptionPaymentSummary[] {
  loadPaymentStore();
  return [...paymentsList]
    .sort((a, b) => b.submittedAtMs - a.submittedAtMs)
    .map(toPaymentSummary);
}

export function getPaymentById(paymentId: string): SubscriptionPaymentRecord | null {
  loadPaymentStore();
  return paymentsList.find(p => p.id === paymentId) || null;
}

export function getUserPaymentOverviewMap(): Map<
  string,
  {
    latestPayment: SubscriptionPaymentSummary | null;
    pendingPaymentsCount: number;
    approvedPaymentsCount: number;
    totalPaymentsCount: number;
    recentPayments: SubscriptionPaymentSummary[];
  }
> {
  loadPaymentStore();
  const grouped = new Map<string, SubscriptionPaymentRecord[]>();
  for (const p of paymentsList) {
    const arr = grouped.get(p.userId) || [];
    arr.push(p);
    grouped.set(p.userId, arr);
  }

  const result = new Map<
    string,
    {
      latestPayment: SubscriptionPaymentSummary | null;
      pendingPaymentsCount: number;
      approvedPaymentsCount: number;
      totalPaymentsCount: number;
      recentPayments: SubscriptionPaymentSummary[];
    }
  >();

  for (const [uid, recs] of grouped.entries()) {
    const sorted = [...recs].sort((a, b) => b.submittedAtMs - a.submittedAtMs);
    const pendingRec = sorted.find(r => r.status === 'PENDING');
    result.set(uid, {
      // Prioritize surfacing an open PENDING receipt right in front of the subscriber row
      latestPayment: toPaymentSummary(pendingRec || sorted[0]),
      pendingPaymentsCount: sorted.filter(r => r.status === 'PENDING').length,
      approvedPaymentsCount: sorted.filter(r => r.status === 'APPROVED').length,
      totalPaymentsCount: sorted.length,
      recentPayments: sorted.slice(0, 6).map(toPaymentSummary),
    });
  }

  return result;
}

export function markPaymentReviewed(input: {
  paymentId: string;
  status: 'APPROVED' | 'REJECTED';
  reviewedBy: string;
  reviewNote: string | null;
  planDays?: number;
}): SubscriptionPaymentRecord | null {
  loadPaymentStore();
  const rec = paymentsList.find(p => p.id === input.paymentId);
  if (!rec) return null;
  const now = Date.now();
  rec.status = input.status;
  rec.reviewedAtMs = now;
  rec.reviewedAt = new Date(now).toISOString();
  rec.reviewedBy = input.reviewedBy;
  rec.reviewNote = input.reviewNote;
  if (input.planDays && Number.isFinite(input.planDays) && input.planDays > 0) {
    rec.planDays = Math.max(1, Math.min(365, Math.round(input.planDays)));
  }
  persistPaymentsLocal();
  saveSubscriptionPaymentToFirestoreAsync(rec as unknown as Record<string, any>);
  return rec;
}
