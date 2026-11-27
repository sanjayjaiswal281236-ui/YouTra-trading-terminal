export type AppUserRole = 'admin' | 'user';
export type EffectiveUserStatus = 'admin' | 'trial' | 'active' | 'expired' | 'deactivated';
export type PaymentReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface BankTransferDetails {
  accountHolderName: string;
  bankName: string;
  accountNumber: string;
  ibanOrRouting: string;
  swiftOrIfsc: string;
  currency: string;
  paymentNote: string;
  updatedAt?: string | null;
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

export interface SubscriptionPaymentRecord extends SubscriptionPaymentSummary {
  screenshotDataUrl: string;
}

export interface PublicAppUser {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  role: AppUserRole;
  status: EffectiveUserStatus;
  rawStatus: 'trial' | 'active' | 'deactivated';
  hasPin: boolean;
  isLocked: boolean;
  lockReason: 'EXPIRED' | 'DEACTIVATED' | null;
  createdAt: string;
  lastLoginAt: string | null;
  trialEndsAt: string | null;
  subscriptionStartedAt: string | null;
  expiresAt: string | null;
  expiresAtMs: number | null;
  remainingMs: number | null;
  lastPaymentConfirmedAt: string | null;
  linkedPortfolioId: string | null;
  weekendTimerEnabled?: boolean;
}

export interface SubscriptionSettings {
  monthlyFeeUsd: number;
  trialDays: number;
  subscriptionDays: number;
  adminContactEmail: string;
  renewalInstructions: string;
  bankTransfer?: BankTransferDetails;
}

export interface AdminUserRow extends PublicAppUser {
  brokerConnected: boolean;
  brokerLabel: string;
  brokerAccountName: string | null;
  availableBalance: number;
  equity: number;
  pnl: number;
  unrealizedPnl: number;
  realizedPnl: number;
  latestPayment: SubscriptionPaymentSummary | null;
  pendingPaymentsCount: number;
  approvedPaymentsCount: number;
  totalPaymentsCount: number;
  recentPayments: SubscriptionPaymentSummary[];
}

export interface AdminUsersSummary {
  totalUsers: number;
  activeSubscribers: number;
  onTrial: number;
  expiredOrDeactivated: number;
  pendingPaymentsCount: number;
  totalBrokerBalance: number;
  totalBrokerEquity: number;
  totalBrokerPnl: number;
}
