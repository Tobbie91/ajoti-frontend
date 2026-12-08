import {
  ApiError,
  BASE_URL,
  authRequest,
  parseJsonSafely,
  request,
} from "./client";
import type { CircleContribution } from "./community";
import type { CircleMember } from "./member-wallet";

export interface RoscaJoinTermsSnapshot {
  version: number;
  circle: {
    id: string;
    name: string;
    contributionAmountKobo: string;
    currency: string;
    frequency: string;
    durationCycles: number;
    firstContributionDeadline: string | null;
    contributionCutoffTime: string | null;
    payoutTime: string;
  };
  collateral: {
    ratioBps: number;
    amountKobo: string;
    reservation: string;
    beforeStart: string;
    afterStart: string;
    lateFeeShortfall: string;
    postStartExitPenaltyBps: number;
  };
  payoutFee: { flatFeeKobo: string; note: string };
  missedContribution: {
    afterCutoffBeforeMidnight: string;
    afterMidnight: string;
    bridge: string;
    repeatDefault: string;
  };
}

export interface RoscaJoinTerms {
  hash: string;
  snapshot: RoscaJoinTermsSnapshot;
}

export interface RoscaTermsAcceptance {
  accepted: boolean;
  termsHash: string;
  paymentMethod?: ContributionPaymentMethod;
}

export interface RoscaJoinResponse {
  message?: string;
  data: { id: string; paymentMethod: ContributionPaymentMethod; memberships?: { id: string; paymentMethod: ContributionPaymentMethod }[] };
}

export async function getRoscaJoinTerms(circleId: string): Promise<RoscaJoinTerms> {
  const response = await authRequest<{ data: RoscaJoinTerms }>(
    `/api/rosca/${circleId}/join-terms`,
    { method: "GET" },
  );
  return response.data;
}

// ── ROSCA (admin) ───────────────────────────────────────────────────────────

export interface RoscaMembershipSlot {
  membershipId: string;
  slotNumber: number;
  status: string;
  payoutPosition: number | null;
  autoContribute?: boolean;
}

export interface RoscaCircle {
  maxSlotsPerUser?: number;
  userMemberships?: RoscaMembershipSlot[];
  id: string;
  name: string;
  description: string;
  contributionAmount: number | string;
  frequency: string;
  durationCycles: number;
  currentCycle?: number;
  initialContributionDeadline?: string | null;
  payoutTime?: string | null;
  contributionCutoffTime?: string | null;
  nextContributionDeadline?: string | null;
  maxSlots: number;
  totalSlots: number;
  filledSlots: number;
  status: string;
  visibility: string;
  collateralPercentage: number;
  payoutLogic: string;
  autoStartOnFull: boolean;
  latePenaltyPercent: number;
  admin: {
    firstName: string;
    lastName: string;
    email?: string;
  };
  isRequestingUserAdmin?: boolean;
  previewOnly?: boolean;
  hasInvite?: boolean;
  canViewDetails?: boolean;
  discoveryAccess?: "OPEN" | "INVITE_ONLY";
  isReadyToStart?: boolean;
  members?: CircleMember[];
  [key: string]: unknown;
}

// GET /api/rosca - list circles the admin belongs to
export function listRoscaCircles(): Promise<RoscaCircle[]> {
  return authRequest<{ data?: RoscaCircle[] } | RoscaCircle[]>("/api/rosca", {
    method: "GET",
  }).then((res) => (Array.isArray(res) ? res : (res.data ?? [])));
}

export interface CircleRules {
  collateralRatioPercent: number;
  latePenaltyRatioPercent: number;
  minTrustScore: number;
  postStartExitPenaltyPercent: number;
}

export interface RoscaJoinEligibility {
  limit: number;
  ongoingMemberships: number;
  remaining: number;
  canJoin: boolean;
}

export async function getRoscaJoinEligibility(): Promise<RoscaJoinEligibility> {
  const response = await authRequest<{ data: RoscaJoinEligibility }>("/api/rosca/join-eligibility", { method: "GET" });
  return response.data;
}

// GET /api/rosca/circle-rules - current platform-wide circle rules (member-facing).
// Always fetch this live for disclosure copy - never hardcode the rate, so the UI
// can't drift from whatever the superadmin has actually configured.
export function getCircleRules(): Promise<{
  success: boolean;
  data: CircleRules;
}> {
  return authRequest("/api/rosca/circle-rules", { method: "GET" });
}

export interface MyJoinRequest {
  membershipId: string;
  circleId: string;
  status: string;
  requestedAt?: string;
  collateralReserved?: string;
  originalCollateralKobo?: string;
  slotNumber?: number;
  payoutPosition?: number | null;
  circle?: {
    id?: string;
    name?: string;
    durationCycles?: number;
    currentCycle?: number;
    status?: string;
    filledSlots?: number;
    maxSlots?: number;
    maxSlotsPerUser?: number;
    frequency?: string;
    contributionAmount?: number | string;
    initialContributionDeadline?: string | null;
    nextContributionDeadline?: string | null;
    admin?: { firstName?: string; lastName?: string };
  };
  [key: string]: unknown;
}

// GET /api/rosca/my-join-requests - generic authenticated-user endpoint; admins
// are members too, so this reads the admin's own join requests (not the circles
// they administer - that's listAllRoscaCircles).
export async function getMyJoinRequests(): Promise<MyJoinRequest[]> {
  const res = await authRequest<{ data?: MyJoinRequest[] } | MyJoinRequest[]>(
    "/api/rosca/my-join-requests",
    { method: "GET" },
  );
  return Array.isArray(res)
    ? res
    : ((res as { data?: MyJoinRequest[] }).data ?? []);
}

// GET /api/rosca/my-participations - circles the admin (as a member) is actively
// participating in.
export async function getMyParticipations(): Promise<RoscaCircle[]> {
  const res = await authRequest<{ data?: RoscaCircle[] } | RoscaCircle[]>(
    "/api/rosca/my-participations",
    { method: "GET" },
  );
  return Array.isArray(res)
    ? res
    : ((res as { data?: RoscaCircle[] }).data ?? []);
}

// The circles the admin is actually a MEMBER of (participations + approved join
// requests), merged and deduped by circleId - distinct from listAllRoscaCircles,
// which is circles the admin ADMINISTERS. Anywhere that needs "my memberships"
// (e.g. the loan application's group selector) should use this.
export async function getMyActiveCircles(): Promise<RoscaCircle[]> {
  const [participations, joinRequests] = await Promise.all([
    getMyParticipations().catch(() => []),
    getMyJoinRequests().catch(() => []),
  ]);

  const approvedRequests = joinRequests.filter((r) =>
    ["ACTIVE", "STARTED"].includes((r.status ?? "").toUpperCase()),
  );

  const seenIds = new Set<string>();
  const merged: RoscaCircle[] = [];
  for (const c of participations) {
    if (!seenIds.has(c.id)) {
      seenIds.add(c.id);
      merged.push(c);
    }
  }
  for (const r of approvedRequests) {
    const c = r.circle;
    if (c?.id && !seenIds.has(c.id)) {
      seenIds.add(c.id);
      merged.push({
        id: c.id,
        name: c.name ?? `Circle ${c.id.slice(0, 6)}`,
        description: "",
        contributionAmount: Number(c.contributionAmount ?? 0),
        frequency: c.frequency ?? "",
        durationCycles: c.durationCycles ?? 0,
        maxSlots: c.maxSlots ?? 0,
        totalSlots: c.maxSlots ?? 0,
        filledSlots: c.filledSlots ?? 0,
        status: r.status,
        visibility: "",
        collateralPercentage: 0,
        payoutLogic: "",
        autoStartOnFull: false,
        latePenaltyPercent: 0,
        admin: {
          firstName: c.admin?.firstName ?? "",
          lastName: c.admin?.lastName ?? "",
        },
      });
    }
  }
  return merged;
}

// ── Debts ─────────────────────────────────────────────────────────────────────

export type DebtCategory = "MISSED_CONTRIBUTION" | "LATE_PENALTY" | "MIXED";

export interface Debt {
  id: string;
  circleId: string;
  circleName?: string;
  cycleNumber: number;
  status: string;
  category: DebtCategory;
  categoryLabel: string;
  outstandingTotal: string;
  outstandingPrincipal?: string;
  outstandingPenalty?: string;
  outstandingBreakdown: {
    contribution: string;
    interest: string;
    bridge: string;
    collateral: string;
    penalty: string;
  };
  lateFeeRateBps?: number | null;
  blocksLoanEligibility: boolean;
  createdAt: string;
  settledAt: string | null;
}

export async function getMyDebts(): Promise<Debt[]> {
  const res = await authRequest<{ success: boolean; data: Debt[] }>(
    "/api/debts/mine",
    { method: "GET" },
  );
  return res.data;
}

export async function repayDebt(
  debtId: string,
  idempotencyKey: string,
  amountKobo?: number,
): Promise<Debt> {
  const res = await authRequest<{
    success: boolean;
    message: string;
    data: Debt;
  }>(`/api/debts/${debtId}/repay`, {
    method: "POST",
    body: JSON.stringify({
      ...(amountKobo !== undefined ? { amountKobo } : {}),
      idempotencyKey,
    }),
  });
  return res.data;
}

// GET /api/admin/rosca/my-circles - view admin's own circles
export function listAllRoscaCircles(): Promise<RoscaCircle[]> {
  return authRequest("/api/admin/rosca/my-circles", { method: "GET" });
}

// GET /api/admin/rosca/{circleId} - get circle details
export async function getAdminCircleDetail(
  circleId: string,
): Promise<RoscaCircle> {
  const res = await authRequest<{ data?: RoscaCircle } | RoscaCircle>(
    `/api/admin/rosca/${circleId}`,
    { method: "GET" },
  );
  return ("data" in res && res.data ? res.data : res) as RoscaCircle;
}

// POST /api/admin/rosca - create a new ROSCA circle
export interface CreateRoscaPayload {
  name: string;
  description: string;
  contributionAmount: string;
  frequency: "MONTHLY" | "WEEKLY" | "BI_WEEKLY";
  durationCycles: number;
  maxSlots: number;
  maxSlotsPerUser?: number;
  payoutLogic: string;
  contributionCutoffTime?: string;
  visibility: string;
}

export function createRoscaCircle(
  payload: CreateRoscaPayload,
): Promise<RoscaCircle> {
  return authRequest("/api/admin/rosca", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// PATCH /api/admin/rosca/{circleId} - update a DRAFT circle's configuration.
// payoutLogic is deliberately NOT here - use updatePayoutConfig instead, the
// dedicated endpoint (backend rejects payoutLogic on this DTO entirely).
export interface UpdateRoscaPayload {
  contributionCutoffTime?: string;
  name?: string;
  description?: string;
  contributionAmount?: string;
  maxSlots?: number;
  maxSlotsPerUser?: number;
  frequency?: "MONTHLY" | "WEEKLY" | "BI_WEEKLY";
  visibility?: string;
  initialContributionDeadline?: string;
}

export function updateRoscaCircle(
  circleId: string,
  payload: UpdateRoscaPayload,
): Promise<RoscaCircle> {
  return authRequest(`/api/admin/rosca/${circleId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

// PATCH /api/admin/rosca/{circleId}/activate - activate a circle
export function activateRoscaCircle(
  circleId: string,
  startDate: string,
): Promise<{ message: string }> {
  return authRequest(`/api/admin/rosca/${circleId}/activate`, {
    method: "PATCH",
    body: JSON.stringify({ initialContributionDeadline: startDate }),
  });
}

// PATCH /api/admin/rosca/{circleId}/close - close (cancel) a circle
export function closeRoscaCircle(
  circleId: string,
): Promise<{ message: string }> {
  return authRequest(`/api/admin/rosca/${circleId}/close`, { method: "PATCH" });
}

// GET /api/admin/rosca/dashboard - admin dashboard stats
export interface DashboardCircle {
  id: string; name: string; status: string; filledSlots: number;
  maxSlots: number; durationCycles: number; createdAt: string;
}

export async function getMyContributionsSummary(): Promise<{ activeAjosContributionsKobo: string }> {
  const result = await authRequest<{ data: { activeAjosContributionsKobo: string } }>(
    '/api/rosca/my-contributions-summary', { method: 'GET' },
  );
  return result.data;
}

export interface AdminDashboard {
  totalGroups: number;
  memberGroupCount?: number;
  groupCounts?: { active: number; ready: number; notReady: number; completed: number };
  categories?: {
    activeGroups: DashboardCircle[];
    readyGroups: DashboardCircle[];
    notReadyGroups: DashboardCircle[];
    completedGroups: DashboardCircle[];
    targetSavings: { id: string; name: string; status: string; targetAmount: string; createdAt: string }[];
  };
  nextDeadline: { groupName: string; deadline: string } | null;
  pendingJoinRequests: {
    total: number;
    breakdown: { groupName: string; pendingCount: number }[];
  };
}

export async function getAdminDashboard(): Promise<AdminDashboard> {
  const res = await authRequest<{ data?: AdminDashboard } | AdminDashboard>(
    "/api/admin/rosca/dashboard",
    { method: "GET" },
  );
  return ("data" in res && res.data ? res.data : res) as AdminDashboard;
}

// GET /api/admin/rosca/join-requests - list circles with pending join requests
export interface CirclePendingRequests {
  circleId: string;
  name: string;
  pendingCount: number;
  oldestRequestAt: string;
}

export async function getJoinRequests(): Promise<CirclePendingRequests[]> {
  const res = await authRequest<
    { data?: CirclePendingRequests[] } | CirclePendingRequests[]
  >("/api/admin/rosca/join-requests", { method: "GET" });
  return Array.isArray(res)
    ? res
    : ((res as { data?: CirclePendingRequests[] }).data ?? []);
}

export interface JoinRequesterDossier {
  slotNumber?: number;
  userId: string;
  membershipId: string;
  name: string;
  requestedAt: string;
  trustScore: number;
  onTimePaymentRate: number | null;
  completedCycles: number;
}

export async function getCircleJoinRequests(
  circleId: string,
): Promise<JoinRequesterDossier[]> {
  const res = await authRequest<
    { data?: JoinRequesterDossier[] } | JoinRequesterDossier[]
  >(`/api/admin/rosca/${circleId}/join-requests`, { method: "GET" });
  return Array.isArray(res)
    ? res
    : ((res as { data?: JoinRequesterDossier[] }).data ?? []);
}

// Approve one membership slot.
export function approveMember(
  circleId: string,
  membershipId: string,
): Promise<{ message: string }> {
  return authRequest(`/api/admin/rosca/${circleId}/slots/${encodeURIComponent(membershipId)}/approve`, {
    method: "PATCH",
  });
}

// Reject one membership slot.
export function rejectMember(
  circleId: string,
  membershipId: string,
): Promise<{ message: string }> {
  return authRequest(`/api/admin/rosca/${circleId}/slots/${encodeURIComponent(membershipId)}/reject`, {
    method: "PATCH",
  });
}

// GET /api/admin/rosca/{circleId}/payout-config - get current payout config
export interface PayoutAssignment {
  membershipId?: string;
  slotNumber?: number;
  userId: string;
  name: string;
  position: number | null;
}

export interface PayoutConfig {
  payoutLogic: string;
  allAssigned: boolean;
  assignments: PayoutAssignment[];
}

export async function getPayoutConfig(circleId: string): Promise<PayoutConfig> {
  const res = await authRequest<{ data?: PayoutConfig } | PayoutConfig>(
    `/api/admin/rosca/${circleId}/payout-config`,
    { method: "GET" },
  );
  return ("data" in res && res.data ? res.data : res) as PayoutConfig;
}

// PATCH /api/admin/rosca/{circleId}/payout-config - update payout config
export function updatePayoutConfig(
  circleId: string,
  config: {
    payoutLogic?: string;
    assignments: { userId: string; membershipId?: string; position: number }[];
  },
): Promise<{ message: string }> {
  return authRequest(`/api/admin/rosca/${circleId}/payout-config`, {
    method: "PATCH",
    body: JSON.stringify(config),
  });
}

export interface RoscaSchedule {
  recipientMembershipId?: string | null;
  id?: string;
  cycleNumber?: number;
  contributionDeadline?: string;
  payoutDate?: string;
  recipientId?: string | null;
  recipientName?: string;
  month?: string;
  recipient?: string;
  status: string;
  [key: string]: unknown;
}

export function getRoscaSchedules(circleId: string): Promise<RoscaSchedule[]> {
  return authRequest<{ data?: RoscaSchedule[] } | RoscaSchedule[]>(
    `/api/rosca/${circleId}/schedules`,
    { method: "GET" },
  ).then((res) => (Array.isArray(res) ? res : (res.data ?? [])));
}

// ── Per-group contribution payment preference ────────────────────────────────
export type ContributionPaymentMethod = "MANUAL" | "AUTOMATIC";

export async function getContributionPaymentPreference(circleId: string, membershipId?: string): Promise<ContributionPaymentMethod> {
  const response = await authRequest<{ data?: { paymentMethod?: unknown }; paymentMethod?: unknown }>(
    `/api/rosca/${circleId}/contributions/payment-preference${membershipId ? `?membershipId=${encodeURIComponent(membershipId)}` : ""}`,
    { method: "GET" },
  );
  const method = response.data?.paymentMethod ?? response.paymentMethod;
  if (method !== "MANUAL" && method !== "AUTOMATIC") throw new Error("Payment preference is unavailable.");
  return method;
}

export async function setContributionPaymentPreference(
  circleId: string,
  paymentMethod: ContributionPaymentMethod,
  membershipId?: string,
): Promise<ContributionPaymentMethod> {
  const response = await authRequest<{ data?: { paymentMethod?: unknown }; paymentMethod?: unknown }>(
    `/api/rosca/${circleId}/contributions/payment-preference`,
    { method: "PATCH", body: JSON.stringify({ paymentMethod, membershipId }) },
  );
  const method = response.data?.paymentMethod ?? response.paymentMethod;
  if (method !== "MANUAL" && method !== "AUTOMATIC") throw new Error("The server returned an invalid payment preference.");
  return method;
}

export interface CircleEarlyPayout {
  circleId: string; totalLoans: number; activeCount: number; repaidCount: number; defaultedCount: number; cancelledCount: number;
}
export async function getCircleEarlyPayouts(circleId: string): Promise<CircleEarlyPayout> {
  const result = await authRequest<{ data: CircleEarlyPayout }>(`/api/admin/rosca/${circleId}/early-payouts`, { method: 'GET' });
  return result.data;
}

// ── Payouts ──────────────────────────────────────────────────────────────────

export interface Payout {
  cycleNumber: number | null; recipientName: string | null; amount: string; amountPaidOut: string | null;
  settlementStatus: string | null; status: string;
  processedAt: string | null; payoutDate: string | null;
}

export async function getPayoutHistory(circleId: string): Promise<Payout[]> {
  const res = await authRequest<{ data?: Payout[] } | Payout[]>(
    `/api/rosca/${circleId}/payouts`,
    { method: "GET" },
  );
  const rows = Array.isArray(res) ? res : res.data;
  if (!Array.isArray(rows)) throw new Error('Payout history is unavailable.');
  if (rows.some((row) => !row || typeof row !== 'object'
    || typeof row.amount !== 'string' || !/^\d+$/.test(row.amount)
    || !('amountPaidOut' in row) || !('settlementStatus' in row)
    || !(row.amountPaidOut == null || (typeof row.amountPaidOut === 'string' && /^\d+$/.test(row.amountPaidOut)))
    || !(row.settlementStatus == null || typeof row.settlementStatus === 'string'))) {
    throw new Error('Payout history is incomplete. Please try again.');
  }
  return rows;
}

export function processPayout(
  circleId: string,
  cycleNumber: number,
): Promise<{ message: string }> {
  return authRequest(`/api/rosca/${circleId}/payouts/process/${cycleNumber}`, {
    method: "POST",
  });
}

export function retryPayout(payoutId: string): Promise<{ message: string }> {
  return authRequest(`/api/admin/payouts/${payoutId}/retry`, {
    method: "POST",
  });
}

export interface ReversePayoutPayload {
  originalPayoutId: string;
  recipientId: string;
  scheduleId: string;
  amount: string;
  reason: string;
}

export function reversePayout(
  payload: ReversePayoutPayload,
): Promise<{ message: string }> {
  return authRequest("/api/admin/payouts/reverse", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function triggerPayoutScheduler(): Promise<{ message: string }> {
  return authRequest("/api/admin/payouts/trigger-scheduler", {
    method: "POST",
  });
}

// ── Contributions ─────────────────────────────────────────────────────────────

/** Member-safe roster: names are not identifiers; never join these records to users. */
export interface Contribution {
  memberName: string; cycleNumber: number; amount: string; paidAt: string | null;
}
export async function getAllCircleContributions(circleId: string, cycleNumber?: number): Promise<Contribution[]> {
  const result = await authRequest<{ data: Contribution[] }>(
    `/api/rosca/${circleId}/contributions/roster${cycleNumber == null ? '' : `?cycleNumber=${cycleNumber}`}`, { method: 'GET' });
  if (!Array.isArray(result.data)) throw new Error('Contribution history is unavailable.');
  return result.data;
}

// GET /api/admin/rosca/{circleId}/disbursements - admin view of disbursements
export interface Disbursement {
  cycleNumber: number;
  recipientId: string;
  recipientName: string;
  payoutDate: string;
  contributionDeadline: string;
  scheduleStatus: string;
  payoutStatus: string | null;
  settlementStatus: string | null;
  amountPaidOut: string | null;
  processedAt: string | null;
  [key: string]: unknown;
}

export async function getAdminDisbursements(
  circleId: string,
): Promise<Disbursement[]> {
  const res = await authRequest<{ data?: { schedules?: Disbursement[] } }>(
    `/api/admin/rosca/${circleId}/disbursements`,
    { method: "GET" },
  );
  const schedules = res.data?.schedules;
  if (!Array.isArray(schedules)) throw new Error('Disbursement schedules are unavailable.');
  return schedules;
}

export function extendCycleDeadline(
  circleId: string,
  cycleNumber: number,
  newContributionDeadline: string,
): Promise<{ message: string }> {
  return authRequest(
    `/api/admin/rosca/${circleId}/schedules/${cycleNumber}/extend`,
    {
      method: "PATCH",
      body: JSON.stringify({ newContributionDeadline }),
    },
  );
}

// GET /api/admin/rosca/{circleId}/contributions - admin view of contributions
export interface AdminContribution {
  contributionId: string;
  userId: string;
  memberName: string;
  amount: string;
  penaltyAmount: string;
  isLate: boolean;
  paidAt: string;
}

export interface AdminContributionsResponse {
  cycleNumber: number;
  contributions: AdminContribution[];
  totalCollected: string;
  totalPenalties: string;
}

export async function getAdminCircleContributions(
  circleId: string,
  cycleNumber?: number,
): Promise<AdminContributionsResponse> {
  const url =
    cycleNumber != null
      ? `/api/admin/rosca/${circleId}/contributions?round=${cycleNumber}`
      : `/api/admin/rosca/${circleId}/contributions`;
  const res = await authRequest<{ data?: AdminContributionsResponse }>(url, {
    method: "GET",
  });
  const data = res.data;
  if (!data || !Array.isArray(data.contributions)) throw new Error('Contribution oversight is unavailable.');
  return data;
}

export interface DebtRecoverySummary {
  repaidAmount: string;
  remainingDebt: string;
  repayments: unknown[];
  blockedReason?: string;
}

export type ContributionPaymentResult =
  | (CircleContribution & { status?: string; debtRecovery?: DebtRecoverySummary })
  | { status: 'DEBT_REPAYMENT'; amount: '0'; cycleNumber: number; debtRecovery: DebtRecoverySummary };

export async function makeContribution(
  circleId: string,
  cycleNumber: number,
  membershipId?: string,
): Promise<ContributionPaymentResult> {
  const res = await authRequest<
    { data?: ContributionPaymentResult } | ContributionPaymentResult
  >(`/api/rosca/${circleId}/contributions`, {
    method: "POST",
    body: JSON.stringify({ cycleNumber, membershipId }),
  });
  return ("data" in res && res.data ? res.data : res) as ContributionPaymentResult;
}
