/**
 * YOUtra — Capital.com LIVE & Firestore Reconciliation Evidence Collector
 *
 * Strictly read-only across Capital.com LIVE API and Firestore:
 * - Never submits, modifies, or cancels broker orders.
 * - Never treats lease expiry as proof that a broker request was not executed.
 * - Never automatically clears unresolved execution intents.
 * - Never guesses whether an open position or working order is manual vs autonomous.
 * - Flags every ambiguous, unmatched, partial-fill-inconsistent, or unresolved item as a blocker
 *   so safety locks remain engaged until explicitly resolved by an authorized operator.
 */

import {
  ExecutionIntentRecord,
  OperatorAuditLogRecord,
  UNRESOLVED_INTENT_STATUSES,
  WorkerLeaseRecord,
} from './vaultStore';
import {
  PartialFillReconciliationRecord,
  PreBootstrapReconciliationEvidence,
  ReconciledBrokerPositionEvidence,
  ReconciledWorkingOrderEvidence,
  validatePartialFillQuantityConservation,
  validatePreBootstrapReconciliationEvidence,
} from './scripts/bootstrap_production_firestore';

export interface ReadOnlyBrokerFetchResponse {
  ok: boolean;
  status: number;
  data: any;
  error?: string;
}

export type ReadOnlyBrokerGetFn = (endpoint: string) => Promise<ReadOnlyBrokerFetchResponse>;

export interface KnownDealRegistries {
  autoDealIds: Set<string>;
  youtraManualDealIds: Set<string>;
  confirmedAutoIntentDealIds: Set<string>;
  confirmedAutoIntentDealReferences: Set<string>;
}

export interface LiveReconciliationInput {
  operatorId: string;
  expectedAccountId: string;
  firestoreDatabaseId: string;
  brokerGet: ReadOnlyBrokerGetFn;
  getWorkerLeaseRecord: () => Promise<WorkerLeaseRecord | null>;
  listUnresolvedExecutionIntents: () => Promise<ExecutionIntentRecord[]>;
  listRecentExecutionIntents: (limit?: number) => Promise<ExecutionIntentRecord[]>;
  listAllOperatorAuditLogs?: () => Promise<OperatorAuditLogRecord[]>;
  knownRegistries?: Partial<KnownDealRegistries>;
  activityLookbackMs?: number;
  nowMs?: number;
}

export interface LiveReconciliationReport {
  ok: boolean;
  safeToAuthorize: boolean;
  collectedAtIso: string;
  accountId: string | null;
  accountEnvironment: 'LIVE' | 'DEMO' | 'UNKNOWN';
  recommendedNextFencingEpoch: number;
  blockers: string[];
  ambiguityItems: Array<{
    domain: 'ACCOUNT' | 'POSITION' | 'WORKING_ORDER' | 'PARTIAL_FILL' | 'CONFIRMATION' | 'ACTIVITY' | 'INTENT' | 'LEASE';
    refId: string;
    reason: string;
  }>;
  evidence: PreBootstrapReconciliationEvidence | null;
  summary: {
    openPositionsCount: number;
    unreconciledPositionsCount: number;
    workingOrdersCount: number;
    unreconciledWorkingOrdersCount: number;
    partialFillsChecked: number;
    unresolvedPartialFillsCount: number;
    checkedDealReferencesCount: number;
    confirmedEventsCount: number;
    ambiguousOrUnmatchedEventsCount: number;
    missingConfirmationsCount: number;
    unresolvedIntentsCount: number;
    leaseExists: boolean;
    leaseStatus: 'NONE' | 'released' | 'expired' | 'active';
    highestObservedFencingToken: number;
    inFlightMutatingRequestsCount: number;
    unreconciledActiveTransmissionsCount: number;
  };
}

function normalizeIsoWindow(tsMs: number): string {
  // Capital.com /history/activity accepts ISO without fractional seconds
  return new Date(tsMs).toISOString().replace(/\.\d{3}Z$/, '');
}

export async function collectLiveBrokerAndFirestoreReconciliation(
  input: LiveReconciliationInput
): Promise<LiveReconciliationReport> {
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const collectedAtIso = new Date(nowMs).toISOString();
  const operatorId = String(input.operatorId || '').trim();
  const expectedAccountId = String(input.expectedAccountId || '').trim();
  const lookbackMs = Math.max(60_000, Math.min(7 * 24 * 60 * 60 * 1000, input.activityLookbackMs ?? 24 * 60 * 60 * 1000));
  const activityFromMs = nowMs - lookbackMs;

  const blockers: string[] = [];
  const ambiguityItems: LiveReconciliationReport['ambiguityItems'] = [];
  const uncertaintyFlags: string[] = [];

  if (!operatorId) {
    blockers.push('INVALID_OPERATOR_ID: operatorId is required for audited reconciliation.');
  }

  // 1. Account identity & LIVE environment verification
  const accountsRes = await input.brokerGet('/accounts');
  let verifiedAccountId: string | null = null;
  let accountEnvironment: 'LIVE' | 'DEMO' | 'UNKNOWN' = 'UNKNOWN';

  if (!accountsRes.ok || !Array.isArray(accountsRes.data?.accounts)) {
    const msg = `BROKER_ACCOUNTS_FETCH_FAILED: GET /accounts failed (status=${accountsRes.status}, error=${accountsRes.error || 'unknown'}).`;
    blockers.push(msg);
    uncertaintyFlags.push(msg);
    ambiguityItems.push({ domain: 'ACCOUNT', refId: expectedAccountId || 'UNKNOWN', reason: msg });
  } else {
    const accounts: any[] = accountsRes.data.accounts;
    const matched = expectedAccountId
      ? accounts.find(a => String(a?.accountId || '') === expectedAccountId)
      : accounts.length === 1
      ? accounts[0]
      : null;

    if (!matched) {
      const msg = `ACCOUNT_IDENTITY_MISMATCH: Expected LIVE account ${expectedAccountId || '(unspecified)'} not found in /accounts response.`;
      blockers.push(msg);
      uncertaintyFlags.push(msg);
      ambiguityItems.push({ domain: 'ACCOUNT', refId: expectedAccountId || 'UNKNOWN', reason: msg });
    } else {
      verifiedAccountId = String(matched.accountId || '').trim();
      const rawType = String(matched.accountType || matched.environment || '').toUpperCase();
      if (rawType.includes('DEMO')) {
        accountEnvironment = 'DEMO';
        const msg = `DEMO_ACCOUNT_REJECTED: Account ${verifiedAccountId} reported type=${rawType}; only Capital.com LIVE accounts are permitted.`;
        blockers.push(msg);
        uncertaintyFlags.push(msg);
        ambiguityItems.push({ domain: 'ACCOUNT', refId: verifiedAccountId, reason: msg });
      } else {
        accountEnvironment = 'LIVE';
      }
    }
  }

  // 2. Fetch Firestore intents & lease + Capital.com positions, working orders, and activity history in parallel
  const activityFromStr = normalizeIsoWindow(activityFromMs);
  const activityToStr = normalizeIsoWindow(nowMs);
  const activityEndpointWithQuery = `/history/activity?from=${encodeURIComponent(activityFromStr)}&to=${encodeURIComponent(activityToStr)}&detailed=true`;

  const [posRes, woRes, actRes, unresolvedIntents, recentIntents, leaseRecord, auditLogs] = await Promise.all([
    input.brokerGet('/positions'),
    input.brokerGet('/workingorders'),
    input.brokerGet(activityEndpointWithQuery),
    input.listUnresolvedExecutionIntents(),
    input.listRecentExecutionIntents(200),
    input.getWorkerLeaseRecord(),
    input.listAllOperatorAuditLogs ? input.listAllOperatorAuditLogs() : Promise.reject(new Error('Complete operator audit history is required for live reconciliation.')),
  ]);

  const posFetchedAtMs = nowMs;
  const woFetchedAtMs = nowMs;
  const actFetchedAtMs = nowMs;
  const intentsCheckedAtMs = nowMs;
  const leaseCheckedAtMs = nowMs;

  const autoDealIds = new Set<string>(input.knownRegistries?.autoDealIds || []);
  const youtraManualDealIds = new Set<string>(input.knownRegistries?.youtraManualDealIds || []);
  const confirmedAutoIntentDealIds = new Set<string>(input.knownRegistries?.confirmedAutoIntentDealIds || []);
  const confirmedAutoIntentDealReferences = new Set<string>(input.knownRegistries?.confirmedAutoIntentDealReferences || []);

  const hasCapitalDirectManualAttestation = (
    itemType: 'POSITION' | 'WORKING_ORDER',
    dealId: string,
    epic: string,
    direction: 'BUY' | 'SELL',
    size: number,
    orderType?: 'LIMIT' | 'STOP',
  ): boolean => auditLogs.some(record => {
    const d = record?.details || {};
    return record?.action === 'CAPITAL_DIRECT_MANUAL_ATTESTATION'
      && record?.outcome === 'EXECUTED'
      && d.operatorAttestation === true
      && d.source === 'DIRECT_CAPITAL_TERMINAL'
      && d.itemType === itemType
      && String(d.accountId || '') === String(verifiedAccountId || '')
      && String(d.dealId || '') === dealId
      && String(d.epic || '') === epic
      && String(d.direction || '').toUpperCase() === direction
      && Number.isFinite(Number(d.size))
      && Math.abs(Number(d.size) - size) < 1e-9
      && (itemType !== 'WORKING_ORDER' || d.orderType === orderType);
  });

  for (const intent of recentIntents) {
    if (intent.status === 'CONFIRMED') {
      if (intent.brokerDealId) confirmedAutoIntentDealIds.add(intent.brokerDealId);
      if (intent.brokerDealReference) confirmedAutoIntentDealReferences.add(intent.brokerDealReference);
    }
  }

  // 3. Reconcile Capital.com LIVE open positions — NEVER guess origin!
  const openPositions: ReconciledBrokerPositionEvidence[] = [];
  let unreconciledPositionsCount = 0;

  if (!posRes.ok || !Array.isArray(posRes.data?.positions)) {
    const msg = `BROKER_POSITIONS_FETCH_FAILED: GET /positions failed (status=${posRes.status}, error=${posRes.error || 'unknown'}).`;
    blockers.push(msg);
    uncertaintyFlags.push(msg);
    ambiguityItems.push({ domain: 'POSITION', refId: '/positions', reason: msg });
    unreconciledPositionsCount++;
  } else {
    for (const item of posRes.data.positions) {
      const p = item?.position || item;
      const m = item?.market || {};
      const dealId = String(p?.dealId || '').trim();
      const epic = String(m?.epic || p?.epic || 'UNKNOWN').trim();
      const rawDirection = String(p?.direction ?? '').toUpperCase();
      const directionValid = rawDirection === 'BUY' || rawDirection === 'SELL';
      const direction: 'BUY' | 'SELL' = directionValid ? rawDirection as 'BUY' | 'SELL' : 'BUY';
      const size = Number(p?.size);

      if (!dealId || !directionValid || !Number.isFinite(size) || size <= 0) {
        const msg = `INVALID_BROKER_POSITION_RECORD: Position missing valid dealId, explicit BUY/SELL direction, or positive size (dealId=${dealId || 'empty'}, epic=${epic}, direction=${String(p?.direction)}, size=${String(p?.size)}).`;
        blockers.push(msg);
        uncertaintyFlags.push(msg);
        ambiguityItems.push({ domain: 'POSITION', refId: dealId || epic, reason: msg });
        unreconciledPositionsCount++;
        openPositions.push({
          dealId: dealId || `INVALID-${epic}`,
          epic,
          direction,
          size: Number.isFinite(size) ? size : 0,
          origin: 'UNKNOWN',
          reconciled: false,
          blocksAutonomousBootstrap: true,
        });
        continue;
      }

      const isKnownAuto = autoDealIds.has(dealId) || confirmedAutoIntentDealIds.has(dealId);
      const isKnownYoutraManual = youtraManualDealIds.has(dealId);
      const isCapitalDirectManual = hasCapitalDirectManualAttestation('POSITION', dealId, epic, direction, size);

      if ((isKnownAuto && isKnownYoutraManual)
        || (isKnownAuto && isCapitalDirectManual)
        || (isKnownYoutraManual && isCapitalDirectManual)) {
        const msg = `OWNERSHIP_COLLISION_POSITION: Deal ${dealId} (${epic}) appears in multiple ownership records.`;
        blockers.push(msg);
        uncertaintyFlags.push(msg);
        ambiguityItems.push({ domain: 'POSITION', refId: dealId, reason: msg });
        unreconciledPositionsCount++;
        openPositions.push({
          dealId,
          epic,
          direction,
          size,
          origin: 'UNKNOWN',
          reconciled: false,
          blocksAutonomousBootstrap: true,
        });
      } else if (isKnownAuto) {
        // Active AUTO position requires explicit reconciliation before clean bootstrap/recovery
        const msg = `OPEN_AUTO_POSITION_REQUIRES_REVIEW: Open autonomous position ${dealId} (${epic} ${direction} ${size}) must be explicitly verified before recovery.`;
        blockers.push(msg);
        ambiguityItems.push({ domain: 'POSITION', refId: dealId, reason: msg });
        unreconciledPositionsCount++;
        openPositions.push({
          dealId,
          epic,
          direction,
          size,
          origin: 'AUTO',
          reconciled: false,
          blocksAutonomousBootstrap: true,
        });
      } else if (isKnownYoutraManual) {
        openPositions.push({
          dealId,
          epic,
          direction,
          size,
          origin: 'YOUTRA_MANUAL',
          reconciled: true,
          blocksAutonomousBootstrap: false,
        });
      } else if (isCapitalDirectManual) {
        openPositions.push({
          dealId,
          epic,
          direction,
          size,
          origin: 'CAPITAL_DIRECT_MANUAL',
          reconciled: true,
          blocksAutonomousBootstrap: false,
        });
      } else {
        // NEVER assume an unrecognized open position is manual or autonomous!
        const msg = `AMBIGUOUS_POSITION_ORIGIN: Open LIVE position ${dealId} (${epic} ${direction} ${size}) has no authoritative origin record in YOUtra registries or CONFIRMED intents; operator must verify origin rather than guessing.`;
        blockers.push(msg);
        uncertaintyFlags.push(msg);
        ambiguityItems.push({ domain: 'POSITION', refId: dealId, reason: msg });
        unreconciledPositionsCount++;
        openPositions.push({
          dealId,
          epic,
          direction,
          size,
          origin: 'UNKNOWN',
          reconciled: false,
          blocksAutonomousBootstrap: true,
        });
      }
    }
  }

  // 4. Reconcile Capital.com LIVE working orders & partial fills
  const workingOrders: ReconciledWorkingOrderEvidence[] = [];
  const partialFillRecords: PartialFillReconciliationRecord[] = [];
  let unreconciledWorkingOrdersCount = 0;
  let unresolvedPartialFillsCount = 0;

  if (!woRes.ok || !Array.isArray(woRes.data?.workingOrders)) {
    const msg = `BROKER_WORKING_ORDERS_FETCH_FAILED: GET /workingorders failed (status=${woRes.status}, error=${woRes.error || 'unknown'}).`;
    blockers.push(msg);
    uncertaintyFlags.push(msg);
    ambiguityItems.push({ domain: 'WORKING_ORDER', refId: '/workingorders', reason: msg });
    unreconciledWorkingOrdersCount++;
  } else {
    for (const item of woRes.data.workingOrders) {
      const w = item?.workingOrderData || item;
      const m = item?.marketData || item?.market || {};
      const dealId = String(w?.dealId || '').trim();
      const epic = String(m?.epic || w?.epic || 'UNKNOWN').trim();
      const rawDirection = String(w?.direction ?? '').toUpperCase();
      const directionValid = rawDirection === 'BUY' || rawDirection === 'SELL';
      const direction: 'BUY' | 'SELL' = directionValid ? rawDirection as 'BUY' | 'SELL' : 'BUY';
      // Capital.com responses may expose the order type as `type`; accept either
      // documented field, but never infer LIMIT when neither is valid.
      const rawOrderType = String(w?.orderType ?? w?.type ?? '').toUpperCase();
      const orderTypeValid = rawOrderType === 'LIMIT' || rawOrderType === 'STOP';
      const orderType: 'LIMIT' | 'STOP' = orderTypeValid ? rawOrderType as 'LIMIT' | 'STOP' : 'LIMIT';
      const size = Number(w?.orderSize ?? w?.size);

      if (!dealId || !directionValid || !orderTypeValid || !Number.isFinite(size) || size <= 0) {
        const msg = `INVALID_WORKING_ORDER_RECORD: Working order missing valid dealId, explicit BUY/SELL direction, LIMIT/STOP order type, or positive size (dealId=${dealId || 'empty'}, epic=${epic}, direction=${String(w?.direction)}, orderType=${String(w?.orderType ?? w?.type)}, size=${String(w?.orderSize ?? w?.size)}).`;
        blockers.push(msg);
        uncertaintyFlags.push(msg);
        ambiguityItems.push({ domain: 'WORKING_ORDER', refId: dealId || epic, reason: msg });
        unreconciledWorkingOrdersCount++;
        workingOrders.push({
          dealId: dealId || `INVALID-WO-${epic}`,
          epic,
          direction,
          size: Number.isFinite(size) ? size : 0,
          orderType,
          origin: 'UNKNOWN',
          reconciled: false,
          blocksAutonomousBootstrap: true,
        });
        continue;
      }

      const isKnownAuto = autoDealIds.has(dealId) || confirmedAutoIntentDealIds.has(dealId);
      const isKnownYoutraManual = youtraManualDealIds.has(dealId);
      const isCapitalDirectManual = hasCapitalDirectManualAttestation(
        'WORKING_ORDER', dealId, epic, direction, size, orderType,
      );

      if ((isKnownAuto && isKnownYoutraManual)
        || (isKnownAuto && isCapitalDirectManual)
        || (isKnownYoutraManual && isCapitalDirectManual)) {
        const msg = `OWNERSHIP_COLLISION_WORKING_ORDER: Deal ${dealId} (${epic}) appears in multiple ownership records.`;
        blockers.push(msg);
        uncertaintyFlags.push(msg);
        ambiguityItems.push({ domain: 'WORKING_ORDER', refId: dealId, reason: msg });
        unreconciledWorkingOrdersCount++;
        workingOrders.push({
          dealId, epic, direction, size, orderType,
          origin: 'UNKNOWN', reconciled: false, blocksAutonomousBootstrap: true,
        });
      } else if (isKnownAuto) {
        const msg = `OPEN_AUTO_WORKING_ORDER_REQUIRES_REVIEW: Working autonomous order ${dealId} (${epic} ${direction} ${orderType} ${size}) must be verified before recovery.`;
        blockers.push(msg);
        ambiguityItems.push({ domain: 'WORKING_ORDER', refId: dealId, reason: msg });
        unreconciledWorkingOrdersCount++;
        workingOrders.push({
          dealId,
          epic,
          direction,
          size,
          orderType,
          origin: 'AUTO',
          reconciled: false,
          blocksAutonomousBootstrap: true,
        });
      } else if (isKnownYoutraManual) {
        workingOrders.push({
          dealId,
          epic,
          direction,
          size,
          orderType,
          origin: 'YOUTRA_MANUAL',
          reconciled: true,
          blocksAutonomousBootstrap: false,
        });
      } else if (isCapitalDirectManual) {
        workingOrders.push({
          dealId,
          epic,
          direction,
          size,
          orderType,
          origin: 'CAPITAL_DIRECT_MANUAL',
          reconciled: true,
          blocksAutonomousBootstrap: false,
        });
      } else {
        const msg = `AMBIGUOUS_WORKING_ORDER_ORIGIN: Working LIVE order ${dealId} (${epic} ${direction} ${orderType} ${size}) has no authoritative origin record; operator must verify origin rather than guessing.`;
        blockers.push(msg);
        uncertaintyFlags.push(msg);
        ambiguityItems.push({ domain: 'WORKING_ORDER', refId: dealId, reason: msg });
        unreconciledWorkingOrdersCount++;
        workingOrders.push({
          dealId,
          epic,
          direction,
          size,
          orderType,
          origin: 'UNKNOWN',
          reconciled: false,
          blocksAutonomousBootstrap: true,
        });
      }

      // Check partial-fill quantity conservation if broker reports filled/requested fields
      if (typeof w?.requestedSize === 'number' || typeof w?.filledSize === 'number') {
        const pf: PartialFillReconciliationRecord = {
          waveOrOrderRef: dealId,
          epic,
          orderStatus: 'WORKING',
          requestedQty: Number(w.requestedSize ?? size),
          filledQty: Number(w.filledSize ?? 0),
          remainingQty: size,
          // Exactly one manual ownership source must match, with no AUTO
          // ownership. Collisions and AUTO/manual overlaps remain unreconciled.
          reconciled: !isKnownAuto && (isKnownYoutraManual !== isCapitalDirectManual),
          brokerConfirmed: true,
        };
        partialFillRecords.push(pf);
        const pfCheck = validatePartialFillQuantityConservation(pf);
        if (pfCheck.ok === false) {
          unresolvedPartialFillsCount++;
          blockers.push(pfCheck.reason);
          uncertaintyFlags.push(pfCheck.reason);
          ambiguityItems.push({ domain: 'PARTIAL_FILL', refId: dealId, reason: pfCheck.reason });
        }
      }
    }
  }

  // 5. Broker confirmations & activity history
  const checkedDealReferences: string[] = [];
  let confirmedEventsCount = 0;
  let ambiguousOrUnmatchedEventsCount = 0;
  let missingConfirmationsCount = 0;

  if (!actRes.ok || !Array.isArray(actRes.data?.activities)) {
    const msg = `BROKER_ACTIVITY_FETCH_FAILED: GET /history/activity failed (status=${actRes.status}, error=${actRes.error || 'unknown'}).`;
    blockers.push(msg);
    uncertaintyFlags.push(msg);
    ambiguityItems.push({ domain: 'ACTIVITY', refId: '/history/activity', reason: msg });
    ambiguousOrUnmatchedEventsCount++;
  } else {
    const activities: any[] = actRes.data.activities;
    const knownDealSet = new Set<string>([
      ...autoDealIds,
      ...youtraManualDealIds,
      ...confirmedAutoIntentDealIds,
      ...recentIntents.map(i => i.brokerDealId || '').filter(Boolean),
    ]);
    const knownRefSet = new Set<string>([
      ...confirmedAutoIntentDealReferences,
      ...recentIntents.map(i => i.brokerDealReference || '').filter(Boolean),
    ]);

    for (const act of activities) {
      const actDealId = String(act?.dealId || '').trim();
      const actStatus = String(act?.status || '').toUpperCase();
      const actSource = String(act?.source || '').toUpperCase();
      const isOrderMutation = ['POSITION', 'WORKING_ORDER', 'EDIT_STOP_AND_LIMIT', 'SYSTEM'].includes(
        String(act?.type || '').toUpperCase()
      );
      // Flag API-sourced activity events that do not match any known YOUtra intent/registry record
      if (isOrderMutation && actSource === 'API' && actDealId && !knownDealSet.has(actDealId) && !knownRefSet.has(actDealId)) {
        const msg = `UNMATCHED_API_ACTIVITY: Capital.com API activity for dealId=${actDealId} (${act?.epic || 'UNKNOWN'}, type=${act?.type || '?'}, status=${actStatus}) does not match any known Firestore intent or registry record.`;
        ambiguousOrUnmatchedEventsCount++;
        blockers.push(msg);
        uncertaintyFlags.push(msg);
        ambiguityItems.push({ domain: 'ACTIVITY', refId: actDealId, reason: msg });
      }
    }
  }

  // Validate every persisted broker reference available to recovery. A HTTP 200
  // response alone is NOT confirmation: require an explicit accepted/open status
  // and a resolved broker dealId that is distinct from the deal reference.
  const refsToExpectedDealIds = new Map<string, Set<string>>();
  const addConfirmationReference = (reference: string | null | undefined, dealId?: string | null) => {
    const ref = String(reference || '').trim();
    if (!ref) return;
    if (!refsToExpectedDealIds.has(ref)) refsToExpectedDealIds.set(ref, new Set<string>());
    const expectedId = String(dealId || '').trim();
    if (expectedId) refsToExpectedDealIds.get(ref)!.add(expectedId);
  };

  for (const intent of unresolvedIntents) {
    addConfirmationReference(intent.brokerDealReference, intent.brokerDealId);
  }
  for (const intent of recentIntents) {
    addConfirmationReference(intent.brokerDealReference, intent.brokerDealId);
  }
  for (const ref of confirmedAutoIntentDealReferences) {
    addConfirmationReference(ref);
  }

  for (const [ref, expectedIds] of refsToExpectedDealIds) {
    checkedDealReferences.push(ref);

    if (expectedIds.size > 1) {
      ambiguousOrUnmatchedEventsCount++;
      const msg = `AMBIGUOUS_BROKER_CONFIRMATION_REFERENCE: Reference ${ref} is linked to conflicting persisted dealIds (${Array.from(expectedIds).join(', ')}).`;
      blockers.push(msg);
      uncertaintyFlags.push(msg);
      ambiguityItems.push({ domain: 'CONFIRMATION', refId: ref, reason: msg });
      continue;
    }

    const confRes = await input.brokerGet(`/confirms/${encodeURIComponent(ref)}`);
    if (!confRes.ok || !confRes.data) {
      missingConfirmationsCount++;
      const msg = `MISSING_BROKER_CONFIRMATION: GET /confirms/${ref} returned status=${confRes.status} (${confRes.error || 'no data'}).`;
      blockers.push(msg);
      uncertaintyFlags.push(msg);
      ambiguityItems.push({ domain: 'CONFIRMATION', refId: ref, reason: msg });
      continue;
    }

    const confirmation = confRes.data as {
      dealStatus?: unknown;
      dealId?: unknown;
      affectedDeals?: Array<{ dealId?: unknown }>;
    };
    const dealStatus = String(confirmation.dealStatus || '').trim().toUpperCase();
    const affectedDealId = Array.isArray(confirmation.affectedDeals)
      ? String(confirmation.affectedDeals[0]?.dealId || '').trim()
      : '';
    const resolvedDealId = affectedDealId || String(confirmation.dealId || '').trim();
    const expectedDealId = expectedIds.size === 1 ? Array.from(expectedIds)[0] : '';

    let invalidReason = '';
    if (dealStatus !== 'ACCEPTED' && dealStatus !== 'OPEN') {
      invalidReason = `confirmation status is not ACCEPTED/OPEN (status=${dealStatus || 'missing'})`;
    } else if (!resolvedDealId) {
      invalidReason = 'confirmation contains no resolved broker dealId';
    } else if (resolvedDealId === ref) {
      invalidReason = 'resolved broker dealId equals the deal reference';
    } else if (expectedDealId && resolvedDealId !== expectedDealId) {
      invalidReason = `resolved broker dealId ${resolvedDealId} does not match persisted dealId ${expectedDealId}`;
    }

    if (invalidReason) {
      ambiguousOrUnmatchedEventsCount++;
      const msg = `INVALID_BROKER_CONFIRMATION: Reference ${ref}: ${invalidReason}.`;
      blockers.push(msg);
      uncertaintyFlags.push(msg);
      ambiguityItems.push({ domain: 'CONFIRMATION', refId: ref, reason: msg });
      continue;
    }

    confirmedEventsCount++;
  }

  // 6. Unresolved Firestore execution intents — NEVER auto-clear!
  const unresolvedIntentIds = unresolvedIntents.map(i => i.intentId);
  for (const intent of unresolvedIntents) {
    const msg = `UNRESOLVED_EXECUTION_INTENT: Intent ${intent.intentId} (${intent.epic} ${intent.leg} ${intent.direction}) is in status=${intent.status}; requires explicit operator reconciliation.`;
    blockers.push(msg);
    ambiguityItems.push({ domain: 'INTENT', refId: intent.intentId, reason: msg });
  }

  // 7. Worker lease, fencing history & in-flight transmissions — NEVER treat expiry as non-execution!
  const leaseExists = Boolean(leaseRecord);
  let leaseStatus: 'NONE' | 'released' | 'expired' | 'active' = 'NONE';
  let highestObservedFencingToken = 0;
  let inFlightMutatingRequestsCount = 0;
  let unreconciledActiveTransmissionsCount = 0;
  const historicalLeaseWorkerIds: string[] = [];

  if (leaseRecord) {
    highestObservedFencingToken = Math.max(0, Number(leaseRecord.fencingToken || 0));
    if (leaseRecord.workerId) historicalLeaseWorkerIds.push(leaseRecord.workerId);
    inFlightMutatingRequestsCount = Math.max(0, Number(leaseRecord.inFlightMutatingRequests || 0));
    const activeTx = Array.isArray(leaseRecord.activeTransmissions) ? leaseRecord.activeTransmissions : [];
    unreconciledActiveTransmissionsCount = activeTx.filter(
      t => t && (t.status !== 'RECONCILED' || !t.operatorCleared)
    ).length;

    if (leaseRecord.status === 'released') {
      leaseStatus = 'released';
    } else if (leaseRecord.status === 'expired' || nowMs >= Number(leaseRecord.expiresAtMs || 0)) {
      leaseStatus = 'expired';
    } else {
      leaseStatus = 'active';
    }

    if (leaseStatus === 'active') {
      const msg = `ACTIVE_WORKER_LEASE_PRESENT: Worker ${leaseRecord.workerId} holds active lease #${highestObservedFencingToken} until ${new Date(leaseRecord.expiresAtMs).toISOString()}.`;
      blockers.push(msg);
      ambiguityItems.push({ domain: 'LEASE', refId: leaseRecord.workerId, reason: msg });
    }
    if (inFlightMutatingRequestsCount > 0 || unreconciledActiveTransmissionsCount > 0) {
      const msg = `ORPHANED_IN_FLIGHT_TRANSMISSIONS: Lease ${leaseRecord.workerId}#${highestObservedFencingToken} (status=${leaseStatus}) has inFlightMutatingRequests=${inFlightMutatingRequestsCount}, unreconciledActiveTransmissions=${unreconciledActiveTransmissionsCount}. Lease expiry does NOT prove broker non-execution.`;
      blockers.push(msg);
      ambiguityItems.push({ domain: 'LEASE', refId: leaseRecord.workerId, reason: msg });
    }
  }

  const recommendedNextFencingEpoch = Math.max(1, highestObservedFencingToken + 1);

  const evidence: PreBootstrapReconciliationEvidence | null =
    verifiedAccountId && accountEnvironment === 'LIVE'
      ? {
          schemaVersion: 1,
          atomicCrossSystemClaim: false,
          capitalEnvironment: 'LIVE',
          capitalAccountId: verifiedAccountId,
          collectedByOperatorId: operatorId,
          uncertaintyFlags,
          capitalPositions: {
            fetchedAtMs: posFetchedAtMs,
            accountId: verifiedAccountId,
            endpoint: '/api/v1/positions',
            httpStatus: posRes.status,
            openPositions,
            unreconciledCount: unreconciledPositionsCount,
          },
          capitalWorkingOrdersAndPartialFills: {
            fetchedAtMs: woFetchedAtMs,
            accountId: verifiedAccountId,
            endpoint: '/api/v1/workingorders',
            httpStatus: woRes.status,
            workingOrders,
            partialFillsReviewed: true,
            unresolvedPartialFillsCount,
            partialFillRecords,
          },
          capitalConfirmationsAndActivity: {
            fetchedAtMs: actFetchedAtMs,
            accountId: verifiedAccountId,
            confirmsEndpoint: '/api/v1/confirms',
            activityEndpoint: '/api/v1/history/activity',
            activityWindowFromIso: new Date(activityFromMs).toISOString(),
            activityWindowToIso: new Date(nowMs).toISOString(),
            checkedDealReferences,
            confirmedEventsCount,
            ambiguousOrUnmatchedEventsCount,
            missingConfirmationsCount,
          },
          firestoreExecutionIntents: {
            checkedAtMs: intentsCheckedAtMs,
            databaseId: input.firestoreDatabaseId,
            queriedStatuses: [...UNRESOLVED_INTENT_STATUSES],
            unresolvedIntentIds,
            resolvedHistoricalIntentsCount: recentIntents.filter(i => !UNRESOLVED_INTENT_STATUSES.includes(i.status)).length,
          },
          workerLeaseAndFencingHistory: {
            checkedAtMs: leaseCheckedAtMs,
            leaseDocPath: 'terminal_worker_lease/trading_engine_leader',
            leaseExists,
            leaseStatus,
            highestObservedFencingToken,
            inFlightMutatingRequestsCount,
            unreconciledActiveTransmissionsCount,
            historicalLeaseWorkerIds,
          },
        }
      : null;

  let safeToAuthorize = false;
  if (evidence && blockers.length === 0 && ambiguityItems.length === 0) {
    const evValidation = validatePreBootstrapReconciliationEvidence(evidence, {
      operatorId,
      verifiedHistoricalFencingEpoch: recommendedNextFencingEpoch,
      targetDatabaseId: input.firestoreDatabaseId,
      nowMs,
    });
    if (evValidation.ok) {
      safeToAuthorize = true;
    } else {
      blockers.push(evValidation.reason);
    }
  }

  return {
    ok: blockers.length === 0 && safeToAuthorize,
    safeToAuthorize,
    collectedAtIso,
    accountId: verifiedAccountId,
    accountEnvironment,
    recommendedNextFencingEpoch,
    blockers,
    ambiguityItems,
    evidence,
    summary: {
      openPositionsCount: openPositions.length,
      unreconciledPositionsCount,
      workingOrdersCount: workingOrders.length,
      unreconciledWorkingOrdersCount,
      partialFillsChecked: partialFillRecords.length,
      unresolvedPartialFillsCount,
      checkedDealReferencesCount: checkedDealReferences.length,
      confirmedEventsCount,
      ambiguousOrUnmatchedEventsCount,
      missingConfirmationsCount,
      unresolvedIntentsCount: unresolvedIntentIds.length,
      leaseExists,
      leaseStatus,
      highestObservedFencingToken,
      inFlightMutatingRequestsCount,
      unreconciledActiveTransmissionsCount,
    },
  };
}
