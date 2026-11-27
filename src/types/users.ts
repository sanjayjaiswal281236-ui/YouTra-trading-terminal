export type AppUserRole = 'admin' | 'user';
export type EffectiveUserStatus = 'admin' | 'trial' | 'active' | 'expired' | 'deactivated';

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
}

export interface AdminUsersSummary {
  totalUsers: number;
  activeSubscribers: number;
  onTrial: number;
  expiredOrDeactivated: number;
  totalBrokerBalance: number;
  totalBrokerEquity: number;
  totalBrokerPnl: number;
}
