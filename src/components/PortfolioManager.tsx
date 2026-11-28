import React, { useState, useMemo, useEffect, useRef } from 'react';
import { PortfolioAccount, SymbolMarket } from '../types/trading';
import {
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Unlink,
  Eye,
  EyeOff,
  Loader2,
  ChevronDown,
  Plus,
  X,
  Building2,
  ArrowLeft,
  ShieldCheck,
  Power,
  Trash2,
  ExternalLink,
  Copy,
  Check,
  KeyRound,
} from 'lucide-react';
import { apiFetch } from '../utils/nativeBridge';
import { formatDubaiDateTime } from '../utils/dubaiTime';
import { SetupStatusPayload } from './SetupAndStatusWizard';

interface PortfolioManagerProps {
  portfolios: PortfolioAccount[];
  symbols?: SymbolMarket[];
  isAdmin?: boolean;
  setupStatus?: SetupStatusPayload | null;
  onRefreshStatus?: () => Promise<void> | void;
  onSavePortfolio: (acct: Partial<PortfolioAccount>) => Promise<void>;
  onDeletePortfolio: (id: string) => Promise<void>;
  onRefresh: () => void;
}

type BrokerKey = 'capital' | 'exness' | 'dhan' | 'mt5' | 'ibkr' | 'pepperstone';

interface BrokerOption {
  id: BrokerKey;
  label: string;
  liveSupported: boolean;
  tagline: string;
}

const BROKER_OPTIONS: BrokerOption[] = [
  {
    id: 'capital',
    label: 'Capital.com',
    liveSupported: true,
    tagline: 'Isolated per-user connection · AES-256-GCM encrypted vault',
  },
  {
    id: 'exness',
    label: 'Exness',
    liveSupported: true,
    tagline: 'Official Exness Trader API · Ed25519 signed & AES-256-GCM encrypted',
  },
  {
    id: 'dhan',
    label: 'Dhan (Indian Market)',
    liveSupported: true,
    tagline: 'Official DhanHQ API v2 · NSE / BSE / F&O / MCX · AES-256-GCM encrypted',
  },
  {
    id: 'mt5',
    label: 'MetaTrader 5 (MT5)',
    liveSupported: false,
    tagline: 'Multi-broker bridge connector · Planned integration',
  },
  {
    id: 'ibkr',
    label: 'Interactive Brokers',
    liveSupported: false,
    tagline: 'Institutional API gateway · Planned integration',
  },
  {
    id: 'pepperstone',
    label: 'Pepperstone',
    liveSupported: false,
    tagline: 'Razor spread API adapter · Planned integration',
  },
];

interface CapitalSubAccount {
  accountId: string;
  accountName: string;
  accountType: string;
  currency: string;
  balance: number;
  available: number;
  active: boolean;
}

function fmtAmount(n: number): string {
  return (Number(n) || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export const PortfolioManager: React.FC<PortfolioManagerProps> = ({
  portfolios,
  symbols: propSymbols,
  isAdmin = false,
  setupStatus = null,
  onRefreshStatus,
  onDeletePortfolio,
  onRefresh,
}) => {
  const [selectedBroker, setSelectedBroker] = useState<BrokerKey>('capital');
  const userPickedBrokerRef = useRef(false);

  const [syncing, setSyncing] = useState(false);
  const [showCredsForm, setShowCredsForm] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [purging, setPurging] = useState(false);
  const [switchingAccountId, setSwitchingAccountId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Sub-accounts discovered from Capital.com connect/switch responses
  const [discoveredAccounts, setDiscoveredAccounts] = useState<CapitalSubAccount[]>([]);
  const [activeSubAccountId, setActiveSubAccountId] = useState<string | null>(null);

  // Capital.com Update Credentials form state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [preferredAccountId, setPreferredAccountId] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [savingCreds, setSavingCreds] = useState(false);

  // Optional Add Additional Capital.com Multi-Portfolio Member Account form (Admin)
  const [showAddMember, setShowAddMember] = useState(false);
  const [memberName, setMemberName] = useState('');
  const [memberIdentifier, setMemberIdentifier] = useState('');
  const [memberPassword, setMemberPassword] = useState('');
  const [memberApiKey, setMemberApiKey] = useState('');
  const [memberAccountId, setMemberAccountId] = useState('');
  const [memberLotMultiplier, setMemberLotMultiplier] = useState(1);
  const [addingMember, setAddingMember] = useState(false);

  // Exness Trader API state
  const [showExnessForm, setShowExnessForm] = useState(false);
  const [editingExnessPortfolioId, setEditingExnessPortfolioId] = useState<string | null>(null);
  const [exnessLabel, setExnessLabel] = useState('');
  const [exnessAccountId, setExnessAccountId] = useState('');
  const [exnessApiKey, setExnessApiKey] = useState('');
  const [exnessSecretKey, setExnessSecretKey] = useState('');
  const [exnessDiscoveryUrl, setExnessDiscoveryUrl] = useState('');
  const [exnessLotMultiplier, setExnessLotMultiplier] = useState(1);
  const [exnessAutoMirror, setExnessAutoMirror] = useState(true);
  const [showExnessApiKey, setShowExnessApiKey] = useState(false);
  const [showExnessSecret, setShowExnessSecret] = useState(false);
  const [savingExness, setSavingExness] = useState(false);
  const [busyExnessId, setBusyExnessId] = useState<string | null>(null);
  const [confirmRemoveExnessId, setConfirmRemoveExnessId] = useState<string | null>(null);
  const [togglingConnectionId, setTogglingConnectionId] = useState<string | null>(null);

  // Dhan (Indian Market) API v2 state
  const [showDhanForm, setShowDhanForm] = useState(false);
  const [editingDhanPortfolioId, setEditingDhanPortfolioId] = useState<string | null>(null);
  const [dhanAuthMethod, setDhanAuthMethod] = useState<'apikey' | 'token'>('apikey');
  const [dhanLabel, setDhanLabel] = useState('');
  const [dhanClientId, setDhanClientId] = useState('');
  const [dhanApiKey, setDhanApiKey] = useState('');
  const [dhanApiSecret, setDhanApiSecret] = useState('');
  const [dhanTokenId, setDhanTokenId] = useState('');
  const [dhanAccessToken, setDhanAccessToken] = useState('');
  const [dhanProductType, setDhanProductType] = useState<'INTRADAY' | 'CNC' | 'MARGIN'>('INTRADAY');
  const [dhanLotMultiplier, setDhanLotMultiplier] = useState(1);
  const [dhanAutoMirror, setDhanAutoMirror] = useState(true);
  const [showDhanApiKey, setShowDhanApiKey] = useState(false);
  const [showDhanApiSecret, setShowDhanApiSecret] = useState(false);
  const [showDhanAccessToken, setShowDhanAccessToken] = useState(false);
  const [dhanLoginUrl, setDhanLoginUrl] = useState<string | null>(null);
  const [generatingDhanConsent, setGeneratingDhanConsent] = useState(false);
  const [savingDhan, setSavingDhan] = useState(false);
  const [busyDhanId, setBusyDhanId] = useState<string | null>(null);
  const [renewingDhanId, setRenewingDhanId] = useState<string | null>(null);
  const [confirmRemoveDhanId, setConfirmRemoveDhanId] = useState<string | null>(null);
  const [copiedCallbackUrl, setCopiedCallbackUrl] = useState(false);

  const dhanCallbackUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/api/brokers/dhan/callback` : '/api/brokers/dhan/callback';

  const capitalPortfolios = useMemo(
    () => portfolios.filter(p => p.brokerType !== 'EXNESS' && p.brokerType !== 'DHAN'),
    [portfolios]
  );

  const exnessPortfolios = useMemo(
    () => portfolios.filter(p => p.brokerType === 'EXNESS'),
    [portfolios]
  );

  const dhanPortfolios = useMemo(
    () => portfolios.filter(p => p.brokerType === 'DHAN'),
    [portfolios]
  );

  // Auto-select connected broker on initial load if user only has Exness or Dhan connected
  useEffect(() => {
    if (userPickedBrokerRef.current) return;
    if (capitalPortfolios.length === 0 && exnessPortfolios.length === 0 && dhanPortfolios.length > 0) {
      setSelectedBroker('dhan');
    } else if (capitalPortfolios.length === 0 && dhanPortfolios.length === 0 && exnessPortfolios.length > 0) {
      setSelectedBroker('exness');
    }
  }, [capitalPortfolios.length, exnessPortfolios.length, dhanPortfolios.length]);

  const brokerMeta = useMemo(
    () => BROKER_OPTIONS.find(b => b.id === selectedBroker) || BROKER_OPTIONS[0],
    [selectedBroker]
  );

  const primaryCapitalPortfolio = useMemo(() => {
    return capitalPortfolios.find(p => p.role === 'ADMIN') || capitalPortfolios[0] || null;
  }, [capitalPortfolios]);

  const primaryExnessPortfolio = useMemo(() => {
    return exnessPortfolios[0] || null;
  }, [exnessPortfolios]);

  const isCapitalConnected = Boolean(primaryCapitalPortfolio?.connected);
  const isExnessConnected = exnessPortfolios.some(p => p.connected);
  const isDhanConnected = dhanPortfolios.some(p => p.connected);

  // Regular user policy: 1 connected broker account per login
  const regularUserHasCapital = !isAdmin && capitalPortfolios.length > 0;
  const regularUserHasExness = !isAdmin && exnessPortfolios.length > 0;
  const regularUserHasDhan = !isAdmin && dhanPortfolios.length > 0;
  const regularUserBlockedForCapital = regularUserHasExness || regularUserHasDhan;
  const regularUserBlockedForExness = regularUserHasCapital || regularUserHasDhan;
  const regularUserBlockedForDhan = regularUserHasCapital || regularUserHasExness;
  const canAddMultipleAccounts = isAdmin;

  const displayCurrency = primaryCapitalPortfolio?.currency || 'USD';
  const displayBalance = Number(primaryCapitalPortfolio?.balance ?? primaryCapitalPortfolio?.equity ?? 0);
  const displayAvail = Number(primaryCapitalPortfolio?.availableMargin ?? 0);
  const maskedAccount = primaryCapitalPortfolio?.emailHint || primaryCapitalPortfolio?.name || 'Not configured';
  const verifiedTimestamp =
    primaryCapitalPortfolio?.lastSyncAt ||
    (isCapitalConnected ? setupStatus?.lastSuccessfulBrokerConnectionAt : null) ||
    primaryCapitalPortfolio?.connectedAt ||
    null;

  const exnessTotalBalance = useMemo(
    () => exnessPortfolios.reduce((s, p) => s + Number(p.balance ?? p.equity ?? 0), 0),
    [exnessPortfolios]
  );
  const exnessTotalAvail = useMemo(
    () => exnessPortfolios.reduce((s, p) => s + Number(p.availableMargin ?? 0), 0),
    [exnessPortfolios]
  );
  const exnessDisplayCurrency = primaryExnessPortfolio?.currency || 'USD';

  const dhanTotalBalance = useMemo(
    () => dhanPortfolios.reduce((s, p) => s + Number(p.balance ?? p.equity ?? 0), 0),
    [dhanPortfolios]
  );

  // Build unified account list for the "Select Capital.com Account" card
  const accountRows = useMemo<CapitalSubAccount[]>(() => {
    if (discoveredAccounts.length > 0) {
      const currentId = activeSubAccountId || primaryCapitalPortfolio?.accountId || '';
      return discoveredAccounts.map(acc => ({
        ...acc,
        active: Boolean(currentId ? acc.accountId === currentId : acc.active),
      }));
    }

    if (capitalPortfolios.length > 0) {
      return capitalPortfolios.map((p, idx) => ({
        accountId: p.accountId || p.id,
        accountName: idx === 0 && p.role === 'ADMIN' ? 'Account' : p.name,
        accountType: 'CFD',
        currency: p.currency || 'USD',
        balance: Number(p.balance ?? p.equity ?? 0),
        available: Number(p.availableMargin ?? 0),
        active: idx === 0 || (Boolean(activeSubAccountId) && p.accountId === activeSubAccountId),
      }));
    }

    return [];
  }, [discoveredAccounts, capitalPortfolios, activeSubAccountId, primaryCapitalPortfolio]);

  const handleRefreshAll = async () => {
    setSyncing(true);
    setStatusNotice(null);
    try {
      await apiFetch('/api/members/sync-all', { method: 'POST' }).catch(() => {});
      await onRefreshStatus?.();
      onRefresh();
    } finally {
      setSyncing(false);
    }
  };

  const handleUpdateCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCreds(true);
    setStatusNotice(null);
    try {
      const res = await apiFetch('/api/setup/update-broker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          apiKey: apiKey.trim(),
          accountId: preferredAccountId.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusNotice({
          ok: false,
          text: data.message || 'Capital.com verification failed. Check your email, password, and API key.',
        });
        return;
      }

      if (Array.isArray(data.accounts) && data.accounts.length > 0) {
        const currentId = String(data.currentAccountId || '');
        setActiveSubAccountId(currentId || null);
        setDiscoveredAccounts(
          data.accounts.map((a: any) => ({
            accountId: String(a.accountId || a.id || ''),
            accountName: String(a.accountName || a.name || 'Account'),
            accountType: String(a.accountType || 'CFD'),
            currency: String(a.currency || data.currency || 'USD'),
            balance: Number(a.balance?.balance ?? a.balance ?? a.deposit ?? data.equity ?? 0),
            available: Number(a.balance?.available ?? a.available ?? data.availableMargin ?? 0),
            active: String(a.accountId || a.id || '') === currentId,
          }))
        );
      }

      setPassword('');
      setApiKey('');
      setShowCredsForm(false);
      setStatusNotice({
        ok: true,
        text: data.message || 'Capital.com LIVE credentials verified and updated.',
      });
      await onRefreshStatus?.();
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Unable to connect to server.' });
    } finally {
      setSavingCreds(false);
    }
  };

  const handleDisconnectAndPurge = async () => {
    if (!primaryCapitalPortfolio) {
      setConfirmPurge(false);
      return;
    }
    setPurging(true);
    setStatusNotice(null);
    try {
      await onDeletePortfolio(primaryCapitalPortfolio.id);
      setDiscoveredAccounts([]);
      setActiveSubAccountId(null);
      setConfirmPurge(false);
      setStatusNotice({
        ok: true,
        text: 'Broker credentials disconnected and purged from bot memory. Open positions on Capital.com were not touched.',
      });
      await onRefreshStatus?.();
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Could not disconnect broker.' });
    } finally {
      setPurging(false);
    }
  };

  const handleSelectAccount = async (accountId: string) => {
    if (!accountId || switchingAccountId) return;
    setSwitchingAccountId(accountId);
    setStatusNotice(null);
    try {
      const res = await apiFetch('/api/setup/select-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ accountId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusNotice({
          ok: false,
          text: data.message || 'Could not switch Capital.com account.',
        });
        return;
      }
      setActiveSubAccountId(String(data.currentAccountId || accountId));
      if (Array.isArray(data.accounts) && data.accounts.length > 0) {
        const currentId = String(data.currentAccountId || accountId);
        setDiscoveredAccounts(
          data.accounts.map((a: any) => ({
            accountId: String(a.accountId || a.id || ''),
            accountName: String(a.accountName || a.name || 'Account'),
            accountType: String(a.accountType || 'CFD'),
            currency: String(a.currency || data.currency || 'USD'),
            balance: Number(a.balance?.balance ?? a.balance ?? a.deposit ?? 0),
            available: Number(a.balance?.available ?? a.available ?? 0),
            active: String(a.accountId || a.id || '') === currentId,
          }))
        );
      }
      setStatusNotice({
        ok: true,
        text: data.message || 'Active Capital.com trading account switched.',
      });
      await onRefreshStatus?.();
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Network error while switching account.' });
    } finally {
      setSwitchingAccountId(null);
    }
  };

  const handleAddMemberAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const normNewCapId = memberAccountId.trim().toLowerCase();
    const normNewEmail = memberIdentifier.trim().toLowerCase();
    const dupCap = capitalPortfolios.find(
      p =>
        (normNewCapId && String(p.accountId || '').trim().toLowerCase() === normNewCapId) ||
        (!normNewCapId && normNewEmail && String(p.emailHint || '').trim().toLowerCase() === normNewEmail)
    );
    if (dupCap) {
      setStatusNotice({
        ok: false,
        text: `Capital.com account ${memberAccountId.trim() || dupCap.name} is already connected. Duplicate accounts are not allowed.`,
      });
      return;
    }

    setAddingMember(true);
    setStatusNotice(null);
    try {
      const res = await apiFetch('/api/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          name: memberName.trim() || 'Member Account',
          role: capitalPortfolios.length === 0 ? 'ADMIN' : 'MEMBER',
          identifier: memberIdentifier.trim(),
          password: memberPassword,
          apiKey: memberApiKey.trim(),
          accountId: memberAccountId.trim() || undefined,
          lotMultiplier: memberLotMultiplier,
          copyTradingEnabled: true,
          symbols: propSymbols && propSymbols.length > 0 ? propSymbols.map(s => s.epic) : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusNotice({
          ok: false,
          text: data.message || 'Failed to connect additional Capital.com account.',
        });
        return;
      }
      setShowAddMember(false);
      setMemberName('');
      setMemberIdentifier('');
      setMemberPassword('');
      setMemberApiKey('');
      setMemberAccountId('');
      setStatusNotice({
        ok: true,
        text: data.message || 'Connected additional Capital.com account.',
      });
      await onRefreshStatus?.();
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Unable to connect account.' });
    } finally {
      setAddingMember(false);
    }
  };

  // Exness Handlers
  const handleConnectExness = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedAcctId = exnessAccountId.trim();
    const isEditing = Boolean(editingExnessPortfolioId);
    const duplicateExisting = exnessPortfolios.find(
      p =>
        String(p.accountId || '').trim().toLowerCase() === trimmedAcctId.toLowerCase() &&
        (!isEditing || p.id !== editingExnessPortfolioId)
    );
    if (duplicateExisting && !isEditing) {
      setStatusNotice({
        ok: false,
        text: `Exness account #${trimmedAcctId} (${duplicateExisting.name}) is already connected. Duplicate accounts are not allowed. Use Edit on the existing account to update credentials.`,
      });
      return;
    }

    setSavingExness(true);
    setStatusNotice(null);
    try {
      const res = await apiFetch('/api/brokers/exness/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          name: exnessLabel.trim() || undefined,
          accountId: trimmedAcctId,
          apiKey: exnessApiKey.trim(),
          secretKey: exnessSecretKey.trim(),
          discoveryBaseUrl: exnessDiscoveryUrl.trim(),
          lotMultiplier: exnessLotMultiplier,
          copyTradingEnabled: exnessAutoMirror,
          allowUpdate: isEditing,
          portfolioId: editingExnessPortfolioId || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusNotice({
          ok: false,
          text: data.message || 'Exness verification failed. Check your Account ID, API Key, Secret Key, and Gateway Host.',
        });
        return;
      }

      setExnessApiKey('');
      setExnessSecretKey('');
      setEditingExnessPortfolioId(null);
      setShowExnessForm(false);
      setStatusNotice({
        ok: true,
        text: data.message || 'Exness LIVE account verified and connected.',
      });
      await onRefreshStatus?.();
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Unable to connect to Exness.' });
    } finally {
      setSavingExness(false);
    }
  };

  const handleToggleExnessAutoMirror = async (acct: PortfolioAccount) => {
    setBusyExnessId(acct.id);
    setStatusNotice(null);
    try {
      const nextEnabled = !(acct.copyTradingEnabled !== false);
      const res = await apiFetch(`/api/members/${encodeURIComponent(acct.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ copyTradingEnabled: nextEnabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusNotice({ ok: false, text: data.message || 'Could not update Exness Auto-Mirror setting.' });
        return;
      }
      setStatusNotice({
        ok: true,
        text: `${acct.name}: Auto-Mirror ${nextEnabled ? 'enabled' : 'paused'}.`,
      });
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Network error updating Exness account.' });
    } finally {
      setBusyExnessId(null);
    }
  };

  const handleSyncExnessAccount = async (acct: PortfolioAccount) => {
    setBusyExnessId(acct.id);
    setStatusNotice(null);
    try {
      const res = await apiFetch(`/api/members/${encodeURIComponent(acct.id)}/sync`, {
        method: 'POST',
        headers: { Accept: 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusNotice({ ok: false, text: data.message || 'Exness sync failed.' });
        return;
      }
      setStatusNotice({ ok: true, text: `Synced ${acct.name} balance & open positions.` });
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Network error syncing Exness.' });
    } finally {
      setBusyExnessId(null);
    }
  };

  const handleDisconnectExnessAccount = async (acct: PortfolioAccount) => {
    setBusyExnessId(acct.id);
    setStatusNotice(null);
    try {
      const res = await apiFetch(`/api/members/${encodeURIComponent(acct.id)}`, {
        method: 'DELETE',
        headers: { Accept: 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusNotice({ ok: false, text: data.message || 'Could not disconnect Exness account.' });
        return;
      }
      setConfirmRemoveExnessId(null);
      setStatusNotice({
        ok: true,
        text:
          data.message ||
          `Disconnected ${acct.name}. Existing open positions on Exness were not closed or modified.`,
      });
      await onRefreshStatus?.();
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Network error disconnecting Exness.' });
    } finally {
      setBusyExnessId(null);
    }
  };

  const handleToggleBrokerConnection = async (
    acct: PortfolioAccount,
    action: 'connect' | 'disconnect'
  ) => {
    setTogglingConnectionId(acct.id);
    setStatusNotice(null);
    try {
      const res = await apiFetch(`/api/bot/portfolios/${encodeURIComponent(acct.id)}/connection`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusNotice({
          ok: false,
          text: data.message || `Could not ${action} ${acct.name}.`,
        });
        return;
      }
      setStatusNotice({
        ok: true,
        text:
          data.message ||
          (action === 'disconnect'
            ? `${acct.name} disconnected (paused). Open broker positions and saved credentials were not touched.`
            : `${acct.name} reconnected to live trading.`),
      });
      await onRefreshStatus?.();
      onRefresh();
    } catch (err: any) {
      setStatusNotice({
        ok: false,
        text: err?.message || `Network error while trying to ${action} broker.`,
      });
    } finally {
      setTogglingConnectionId(null);
    }
  };

  // Dhan (Indian Market) Handlers
  const handleGenerateDhanConsent = async () => {
    const cId = dhanClientId.trim();
    const key = dhanApiKey.trim();
    const secret = dhanApiSecret.trim();
    if (!cId || !key || !secret) {
      setStatusNotice({
        ok: false,
        text: 'Enter your Dhan Client ID, API Key, and API Secret first to generate the Dhan login link.',
      });
      return;
    }
    setGeneratingDhanConsent(true);
    setStatusNotice(null);
    setDhanLoginUrl(null);
    try {
      const res = await apiFetch('/api/brokers/dhan/generate-consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ clientId: cId, apiKey: key, apiSecret: secret }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.loginUrl) {
        setStatusNotice({
          ok: false,
          text: data.message || 'Could not start Dhan OAuth consent. Check your Client ID, API Key, and API Secret.',
        });
        return;
      }
      setDhanLoginUrl(String(data.loginUrl));
      setStatusNotice({
        ok: true,
        text: 'Dhan login link ready! Click "Open Dhan Login", sign in with OTP/PIN, then paste the returned Token ID or redirect URL below.',
      });
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Network error generating Dhan login link.' });
    } finally {
      setGeneratingDhanConsent(false);
    }
  };

  const handleConnectDhan = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedClientId = dhanClientId.trim();
    const isEditing = Boolean(editingDhanPortfolioId);
    const duplicateExisting = dhanPortfolios.find(
      p =>
        String(p.accountId || '').trim().toLowerCase() === trimmedClientId.toLowerCase() &&
        (!isEditing || p.id !== editingDhanPortfolioId)
    );
    if (duplicateExisting && !isEditing) {
      setStatusNotice({
        ok: false,
        text: `Dhan account #${trimmedClientId} (${duplicateExisting.name}) is already connected. Duplicate accounts are not allowed. Use Edit on the existing account to update credentials.`,
      });
      return;
    }

    if (dhanAuthMethod === 'apikey' && !dhanTokenId.trim() && !dhanAccessToken.trim()) {
      setStatusNotice({
        ok: false,
        text: 'Complete Step 1 (Generate Dhan Login Link & sign in) and paste the returned Token ID (or redirect URL) in Step 2.',
      });
      return;
    }

    setSavingDhan(true);
    setStatusNotice(null);
    try {
      const res = await apiFetch('/api/brokers/dhan/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          name: dhanLabel.trim() || undefined,
          clientId: trimmedClientId,
          apiKey: dhanApiKey.trim() || undefined,
          apiSecret: dhanApiSecret.trim() || undefined,
          tokenId: dhanAuthMethod === 'apikey' ? dhanTokenId.trim() || undefined : undefined,
          accessToken: dhanAuthMethod === 'token' ? dhanAccessToken.trim() || undefined : undefined,
          productType: dhanProductType,
          lotMultiplier: dhanLotMultiplier,
          copyTradingEnabled: dhanAutoMirror,
          allowUpdate: isEditing,
          portfolioId: editingDhanPortfolioId || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusNotice({
          ok: false,
          text: data.message || 'Dhan verification failed. Check your Client ID, API Key/Secret, Token ID, or Access Token.',
        });
        return;
      }

      setDhanApiKey('');
      setDhanApiSecret('');
      setDhanTokenId('');
      setDhanAccessToken('');
      setDhanLoginUrl(null);
      setEditingDhanPortfolioId(null);
      setShowDhanForm(false);
      setStatusNotice({
        ok: true,
        text: data.message || 'Dhan Indian Market LIVE account verified and connected.',
      });
      await onRefreshStatus?.();
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Unable to connect to Dhan.' });
    } finally {
      setSavingDhan(false);
    }
  };

  const handleToggleDhanAutoMirror = async (acct: PortfolioAccount) => {
    setBusyDhanId(acct.id);
    setStatusNotice(null);
    try {
      const nextEnabled = !(acct.copyTradingEnabled !== false);
      const res = await apiFetch(`/api/members/${encodeURIComponent(acct.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ copyTradingEnabled: nextEnabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusNotice({ ok: false, text: data.message || 'Could not update Dhan Auto-Mirror setting.' });
        return;
      }
      setStatusNotice({
        ok: true,
        text: `${acct.name}: Auto-Mirror ${nextEnabled ? 'enabled' : 'paused'}.`,
      });
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Network error updating Dhan account.' });
    } finally {
      setBusyDhanId(null);
    }
  };

  const handleSyncDhanAccount = async (acct: PortfolioAccount) => {
    setBusyDhanId(acct.id);
    setStatusNotice(null);
    try {
      const res = await apiFetch(`/api/members/${encodeURIComponent(acct.id)}/sync`, {
        method: 'POST',
        headers: { Accept: 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusNotice({ ok: false, text: data.message || 'Dhan sync failed.' });
        return;
      }
      setStatusNotice({ ok: true, text: `Synced ${acct.name} INR funds & Indian market positions.` });
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Network error syncing Dhan.' });
    } finally {
      setBusyDhanId(null);
    }
  };

  const handleRenewDhanToken = async (acct: PortfolioAccount) => {
    setRenewingDhanId(acct.id);
    setStatusNotice(null);
    try {
      const res = await apiFetch(`/api/brokers/dhan/${encodeURIComponent(acct.id)}/renew-token`, {
        method: 'POST',
        headers: { Accept: 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusNotice({
          ok: false,
          text: data.message || 'Dhan token renewal failed. Use Edit to re-authenticate via Dhan login.',
        });
        return;
      }
      setStatusNotice({
        ok: true,
        text: data.message || `Renewed Dhan access token for ${acct.name} (+24h).`,
      });
      await onRefreshStatus?.();
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Network error renewing Dhan token.' });
    } finally {
      setRenewingDhanId(null);
    }
  };

  const handleRemoveDhanAccount = async (acct: PortfolioAccount) => {
    setBusyDhanId(acct.id);
    setStatusNotice(null);
    try {
      const res = await apiFetch(`/api/members/${encodeURIComponent(acct.id)}`, {
        method: 'DELETE',
        headers: { Accept: 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusNotice({ ok: false, text: data.message || 'Could not remove Dhan account.' });
        return;
      }
      setConfirmRemoveDhanId(null);
      setStatusNotice({
        ok: true,
        text:
          data.message ||
          `Removed ${acct.name}. Existing open positions on Dhan were not closed or modified.`,
      });
      await onRefreshStatus?.();
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Network error removing Dhan account.' });
    } finally {
      setBusyDhanId(null);
    }
  };

  const handleCopyCallbackUrl = async () => {
    try {
      await navigator.clipboard.writeText(dhanCallbackUrl);
      setCopiedCallbackUrl(true);
      setTimeout(() => setCopiedCallbackUrl(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div className="max-w-5xl w-full mx-auto px-3.5 sm:px-5 py-5 pb-10 space-y-4">
      {/* Top Page Title + Refresh Button */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[20px] font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
            {brokerMeta.label} Broker
          </h1>
          <p className="text-[12.5px] text-slate-500 dark:text-slate-400 mt-0.5">
            {brokerMeta.tagline}
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefreshAll}
          disabled={syncing}
          aria-label="Refresh broker balance and status"
          title="Refresh broker balance and status"
          className="w-10 h-10 shrink-0 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#131a26] dark:hover:bg-[#1a2333] border border-slate-200/80 dark:border-[#243043] flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin text-emerald-600 dark:text-emerald-400' : ''}`} />
        </button>
      </div>

      {/* Broker Selector Dropdown */}
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <label
          htmlFor="broker-select"
          className="flex items-center gap-2 text-[12.5px] font-semibold text-slate-700 dark:text-slate-200 shrink-0"
        >
          <Building2 className="w-4 h-4 text-slate-400 dark:text-slate-500" />
          <span>Broker</span>
        </label>
        <div className="relative flex-1 max-w-[240px]">
          <select
            id="broker-select"
            value={selectedBroker}
            onChange={e => {
              userPickedBrokerRef.current = true;
              setSelectedBroker(e.target.value as BrokerKey);
              setStatusNotice(null);
              setConfirmPurge(false);
              setConfirmRemoveExnessId(null);
              setConfirmRemoveDhanId(null);
            }}
            className="w-full h-9 pl-3 pr-8 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] font-semibold text-slate-900 dark:text-white appearance-none focus:outline-none focus:border-emerald-500 cursor-pointer"
          >
            {BROKER_OPTIONS.map(opt => (
              <option key={opt.id} value={opt.id}>
                {opt.liveSupported ? `${opt.label} (LIVE)` : `${opt.label} · Coming Soon`}
              </option>
            ))}
          </select>
          <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
        </div>
      </div>

      {/* Role Policy Line */}
      <div className="flex items-center justify-between gap-2 px-1 text-[11.5px] text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          {isAdmin
            ? 'Admin Multi-Broker Access · Connect Capital.com, Exness & Dhan simultaneously'
            : '1 live broker account per login (Capital.com, Exness, or Dhan)'}
        </span>
        {isAdmin && (capitalPortfolios.length > 0 || exnessPortfolios.length > 0 || dhanPortfolios.length > 0) && (
          <span className="tabular-nums font-semibold text-slate-600 dark:text-slate-300 shrink-0">
            {capitalPortfolios.length} Cap · {exnessPortfolios.length} Exn · {dhanPortfolios.length} Dhan
          </span>
        )}
      </div>

      {/* Status Notice Banner */}
      {statusNotice && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-start justify-between gap-2 border ${
            statusNotice.ok
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
          }`}
        >
          <span className="leading-relaxed">{statusNotice.text}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            aria-label="Dismiss notice"
            className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* =================================================================== */}
      {/* EXNESS (LIVE) BROKER VIEW                                           */}
      {/* =================================================================== */}
      {selectedBroker === 'exness' ? (
        <>
          {regularUserBlockedForExness && (
            <div className="rounded-2xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-500/35 p-4 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              Your login currently has <strong>{regularUserHasDhan ? 'Dhan' : 'Capital.com'}</strong> connected. Remove your existing broker account first to switch to Exness (1 live broker account per user login).
            </div>
          )}

          {/* UNIFIED EXNESS ACCOUNTS CARD (single clean entry per connected account) */}
          <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="px-5 py-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  {isExnessConnected ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                  )}
                  <h2 className="text-[14.5px] font-bold text-slate-900 dark:text-white">
                    Connected Exness Accounts
                  </h2>
                  {exnessPortfolios.length > 0 && (
                    <span className="text-[11px] font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {exnessPortfolios.filter(p => p.connected && !p.manuallyDisconnected).length}/{exnessPortfolios.length} LIVE
                    </span>
                  )}
                </div>
                <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  Forex, Metals (XAUUSD), Crypto &amp; Energies execute live via Exness Trader API. Duplicate account IDs are blocked automatically.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {exnessPortfolios.length > 1 && (
                  <div className="text-right hidden sm:block pr-1">
                    <div className="text-[10.5px] font-medium text-slate-400 dark:text-slate-500">Total Balance</div>
                    <div className="text-[13px] font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                      {exnessDisplayCurrency} {fmtAmount(exnessTotalBalance)}
                    </div>
                  </div>
                )}
                {(canAddMultipleAccounts || exnessPortfolios.length === 0) && !regularUserBlockedForExness && (
                  <button
                    type="button"
                    onClick={() => {
                      if (showExnessForm && !editingExnessPortfolioId) {
                        setShowExnessForm(false);
                      } else {
                        setEditingExnessPortfolioId(null);
                        setExnessLabel('');
                        setExnessAccountId('');
                        setExnessApiKey('');
                        setExnessSecretKey('');
                        setExnessDiscoveryUrl('');
                        setExnessLotMultiplier(1);
                        setExnessAutoMirror(true);
                        setShowExnessForm(true);
                      }
                    }}
                    title="Add a new Exness account"
                    className="h-9 px-3 rounded-xl border border-slate-200 dark:border-[#243043] bg-slate-50 hover:bg-slate-100 dark:bg-[#131a26] dark:hover:bg-[#1a2333] text-slate-800 dark:text-slate-100 text-[12px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    {showExnessForm && !editingExnessPortfolioId ? (
                      <>
                        <X className="w-3.5 h-3.5" />
                        <span>Close</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        <span>{exnessPortfolios.length === 0 ? 'Connect' : 'Add Account'}</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Connected Exness Accounts List (each unique account shown ONCE) */}
            {exnessPortfolios.length > 0 && (
              <div className="border-t border-slate-100 dark:border-[#1c2432] divide-y divide-slate-100 dark:divide-[#1c2432]">
                {exnessPortfolios.map(acct => {
                  const isBusy = busyExnessId === acct.id || togglingConnectionId === acct.id;
                  const mirrorOn = acct.copyTradingEnabled !== false;
                  const isLiveConnected = Boolean(acct.connected && !acct.manuallyDisconnected);
                  const isBeingEdited = showExnessForm && editingExnessPortfolioId === acct.id;
                  return (
                    <div key={acct.id} className="px-5 py-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[14.5px] font-bold text-slate-900 dark:text-white truncate">
                              {acct.name}
                            </span>
                            <span
                              className={`text-[10.5px] font-bold tracking-wide ${
                                isLiveConnected
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {isLiveConnected ? 'LIVE' : acct.manuallyDisconnected ? 'DISCONNECTED' : 'OFFLINE'}
                            </span>
                          </div>
                          <div className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums mt-1">
                            ID: #{acct.accountId} · {acct.currency} · {acct.lotMultiplier ?? 1}x Lot ·{' '}
                            {acct.openPositionsCount ?? 0} pos / {acct.workingOrdersCount ?? 0} ord
                            {acct.lastSyncAt ? ` · Synced ${formatDubaiDateTime(acct.lastSyncAt)}` : ''}
                          </div>
                          {acct.lastError && (
                            <div className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                              {acct.lastError}
                            </div>
                          )}
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-[16px] font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                            {acct.currency} {fmtAmount(acct.balance ?? acct.equity ?? 0)}
                          </div>
                          <div className="text-[11.5px] font-medium text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5 whitespace-nowrap">
                            Avail {fmtAmount(acct.availableMargin ?? 0)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void handleToggleBrokerConnection(acct, isLiveConnected ? 'disconnect' : 'connect')
                            }
                            className={`h-8 px-3 rounded-lg text-[11.5px] font-semibold border inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50 ${
                              isLiveConnected
                                ? 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/35 border-amber-200 dark:border-amber-500/40 text-amber-800 dark:text-amber-300'
                                : 'bg-emerald-600 hover:bg-emerald-700 border-emerald-600 text-white'
                            }`}
                          >
                            {togglingConnectionId === acct.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Power className="w-3 h-3" />
                            )}
                            <span>{isLiveConnected ? 'Disconnect' : 'Connect'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleExnessAutoMirror(acct)}
                            title="Same-Broker Copy Mirror: copies orders from your primary Exness account to this secondary Exness account. Independent Exness scripts execute directly from the Exness Watchlist & Chart."
                            className={`h-8 px-3 rounded-lg text-[11.5px] font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                              mirrorOn
                                ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-50 dark:bg-[#131a26] border-slate-200 dark:border-[#243043] text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            Same-Broker Mirror: {mirrorOn ? 'ON' : 'OFF'}
                          </button>

                          <button
                            type="button"
                            disabled={isBusy || !isLiveConnected}
                            onClick={() => handleSyncExnessAccount(acct)}
                            className="h-8 px-2.5 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-[#131a26] dark:hover:bg-[#1a2333] border border-slate-200 dark:border-[#243043] text-slate-700 dark:text-slate-200 text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3 h-3 ${busyExnessId === acct.id ? 'animate-spin' : ''}`} />
                            <span>Sync</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              if (isBeingEdited) {
                                setEditingExnessPortfolioId(null);
                                setShowExnessForm(false);
                              } else {
                                setEditingExnessPortfolioId(acct.id);
                                setExnessLabel(acct.name || '');
                                setExnessAccountId(acct.accountId || '');
                                setExnessDiscoveryUrl(acct.exnessDiscoveryUrl || '');
                                setExnessLotMultiplier(acct.lotMultiplier ?? 1);
                                setExnessAutoMirror(acct.copyTradingEnabled !== false);
                                setExnessApiKey('');
                                setExnessSecretKey('');
                                setShowExnessForm(true);
                              }
                            }}
                            className={`h-8 px-2.5 rounded-lg border text-[11.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                              isBeingEdited
                                ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                                : 'bg-slate-50 hover:bg-slate-100 dark:bg-[#131a26] dark:hover:bg-[#1a2333] border-slate-200 dark:border-[#243043] text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {isBeingEdited ? 'Close Edit' : 'Edit'}
                          </button>
                        </div>

                        {confirmRemoveExnessId === acct.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDisconnectExnessAccount(acct)}
                              className="h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11.5px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              Confirm Remove
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveExnessId(null)}
                              className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-[#131a26] text-slate-600 dark:text-slate-300 text-[11.5px] font-semibold cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmRemoveExnessId(acct.id)}
                            className="h-8 px-2.5 rounded-lg bg-rose-50/75 hover:bg-rose-100 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-400 text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Inline Exness Trader API Credentials Form (Add New OR Edit Existing) */}
            {(showExnessForm || (exnessPortfolios.length === 0 && !regularUserBlockedForExness)) && (
              <form
                onSubmit={handleConnectExness}
                className="px-5 py-4 border-t border-slate-100 dark:border-[#1c2432] bg-slate-50/50 dark:bg-[#090d14]/60 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    {editingExnessPortfolioId
                      ? `Update Exness Credentials (#${exnessAccountId})`
                      : 'Add New Exness LIVE Account'}
                  </div>
                  {exnessPortfolios.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowExnessForm(false);
                        setEditingExnessPortfolioId(null);
                      }}
                      className="text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label="Close Exness form"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Account Label
                    </label>
                    <input
                      type="text"
                      value={exnessLabel}
                      onChange={e => setExnessLabel(e.target.value)}
                      placeholder="e.g. Sanjay Exness"
                      className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Exness Account ID
                    </label>
                    <input
                      type="text"
                      required
                      readOnly={Boolean(editingExnessPortfolioId)}
                      inputMode="numeric"
                      value={exnessAccountId}
                      onChange={e => setExnessAccountId(e.target.value)}
                      placeholder="e.g. 16000769807"
                      className={`w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 ${
                        editingExnessPortfolioId ? 'opacity-70 cursor-not-allowed' : ''
                      }`}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    API Gateway Host (from Exness Key Management DNS Widget)
                  </label>
                  <input
                    type="text"
                    required
                    value={exnessDiscoveryUrl}
                    onChange={e => setExnessDiscoveryUrl(e.target.value)}
                    placeholder="https://api.exness-api.com (paste exact host from Exness portal)"
                    className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      API Key
                    </label>
                    <div className="relative">
                      <input
                        type={showExnessApiKey ? 'text' : 'password'}
                        required
                        value={exnessApiKey}
                        onChange={e => setExnessApiKey(e.target.value)}
                        placeholder="Exness API Key"
                        className="w-full h-10 pl-3 pr-9 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowExnessApiKey(p => !p)}
                        aria-label="Toggle Exness API key visibility"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showExnessApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Secret Key (Ed25519 Private Key)
                    </label>
                    <div className="relative">
                      <input
                        type={showExnessSecret ? 'text' : 'password'}
                        required
                        value={exnessSecretKey}
                        onChange={e => setExnessSecretKey(e.target.value)}
                        placeholder="Hex or PEM private key"
                        className="w-full h-10 pl-3 pr-9 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowExnessSecret(p => !p)}
                        aria-label="Toggle Exness secret key visibility"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showExnessSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                  <div>
                    <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Lot Multiplier (0.05 – 20)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      min="0.05"
                      max="20"
                      value={exnessLotMultiplier}
                      onChange={e => setExnessLotMultiplier(Number(e.target.value) || 1)}
                      className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <label
                    className="flex items-center gap-2.5 pt-4 sm:pt-5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none"
                    title="Copies orders only from your primary Exness account to additional Exness accounts."
                  >
                    <input
                      type="checkbox"
                      checked={exnessAutoMirror}
                      onChange={e => setExnessAutoMirror(e.target.checked)}
                      className="w-4 h-4 rounded accent-emerald-600 cursor-pointer"
                    />
                    <span>Mirror Primary Exness Orders (Same-Broker Copy)</span>
                  </label>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={savingExness || regularUserBlockedForExness}
                    className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {savingExness && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {savingExness
                      ? 'Verifying Exness LIVE...'
                      : editingExnessPortfolioId
                      ? 'Update Exness Credentials'
                      : 'Verify & Connect Exness'}
                  </button>
                  {exnessPortfolios.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowExnessForm(false);
                        setEditingExnessPortfolioId(null);
                      }}
                      className="h-10 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#141b26] text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        </>
      ) : selectedBroker === 'dhan' ? (
        /* ================================================================= */
        /* DHAN (INDIAN MARKET LIVE) BROKER VIEW                             */
        /* ================================================================= */
        <>
          {regularUserBlockedForDhan && (
            <div className="rounded-2xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-500/35 p-4 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              Your login currently has <strong>{regularUserHasExness ? 'Exness' : 'Capital.com'}</strong> connected. Remove your existing broker account first to switch to Dhan (1 live broker account per user login).
            </div>
          )}

          {/* UNIFIED DHAN ACCOUNTS CARD */}
          <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="px-5 py-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  {isDhanConnected ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                  )}
                  <h2 className="text-[14.5px] font-bold text-slate-900 dark:text-white">
                    Connected Dhan Accounts (Indian Market)
                  </h2>
                  {dhanPortfolios.length > 0 && (
                    <span className="text-[11px] font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {dhanPortfolios.filter(p => p.connected && !p.manuallyDisconnected).length}/{dhanPortfolios.length} LIVE
                    </span>
                  )}
                </div>
                <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  NSE Equity, BSE Equity, NSE F&amp;O &amp; MCX Commodities execute live via official DhanHQ API v2 with Renko &amp; Supertrend. Duplicate Client IDs are blocked automatically.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {dhanPortfolios.length > 1 && (
                  <div className="text-right hidden sm:block pr-1">
                    <div className="text-[10.5px] font-medium text-slate-400 dark:text-slate-500">Total Funds</div>
                    <div className="text-[13px] font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                      ₹ {fmtAmount(dhanTotalBalance)}
                    </div>
                  </div>
                )}
                {(canAddMultipleAccounts || dhanPortfolios.length === 0) && !regularUserBlockedForDhan && (
                  <button
                    type="button"
                    onClick={() => {
                      if (showDhanForm && !editingDhanPortfolioId) {
                        setShowDhanForm(false);
                      } else {
                        setEditingDhanPortfolioId(null);
                        setDhanLabel('');
                        setDhanClientId('');
                        setDhanApiKey('');
                        setDhanApiSecret('');
                        setDhanTokenId('');
                        setDhanAccessToken('');
                        setDhanLoginUrl(null);
                        setDhanProductType('INTRADAY');
                        setDhanLotMultiplier(1);
                        setDhanAutoMirror(true);
                        setShowDhanForm(true);
                      }
                    }}
                    title="Add a new Dhan account"
                    className="h-9 px-3 rounded-xl border border-slate-200 dark:border-[#243043] bg-slate-50 hover:bg-slate-100 dark:bg-[#131a26] dark:hover:bg-[#1a2333] text-slate-800 dark:text-slate-100 text-[12px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    {showDhanForm && !editingDhanPortfolioId ? (
                      <>
                        <X className="w-3.5 h-3.5" />
                        <span>Close</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        <span>{dhanPortfolios.length === 0 ? 'Connect' : 'Add Account'}</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Connected Dhan Accounts List */}
            {dhanPortfolios.length > 0 && (
              <div className="border-t border-slate-100 dark:border-[#1c2432] divide-y divide-slate-100 dark:divide-[#1c2432]">
                {dhanPortfolios.map(acct => {
                  const isBusy =
                    busyDhanId === acct.id ||
                    renewingDhanId === acct.id ||
                    togglingConnectionId === acct.id;
                  const mirrorOn = acct.copyTradingEnabled !== false;
                  const isLiveConnected = Boolean(acct.connected && !acct.manuallyDisconnected);
                  const isBeingEdited = showDhanForm && editingDhanPortfolioId === acct.id;
                  return (
                    <div key={acct.id} className="px-5 py-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[14.5px] font-bold text-slate-900 dark:text-white truncate">
                              {acct.name}
                            </span>
                            <span
                              className={`text-[10.5px] font-bold tracking-wide ${
                                isLiveConnected
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {isLiveConnected ? 'LIVE' : acct.manuallyDisconnected ? 'DISCONNECTED' : 'OFFLINE'}
                            </span>
                            <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                              {acct.dhanProductType || 'INTRADAY'}
                            </span>
                          </div>
                          <div className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums mt-1">
                            Client ID: #{acct.accountId} · INR · {acct.lotMultiplier ?? 1}x Qty ·{' '}
                            {acct.openPositionsCount ?? 0} pos / {acct.workingOrdersCount ?? 0} ord
                            {acct.lastSyncAt ? ` · Synced ${formatDubaiDateTime(acct.lastSyncAt)}` : ''}
                          </div>
                          {acct.dhanTokenExpiresAt && (
                            <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums">
                              Token Valid Until: {formatDubaiDateTime(acct.dhanTokenExpiresAt)}
                            </div>
                          )}
                          {acct.lastError && (
                            <div className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                              {acct.lastError}
                            </div>
                          )}
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-[16px] font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                            ₹ {fmtAmount(acct.balance ?? acct.equity ?? 0)}
                          </div>
                          <div className="text-[11.5px] font-medium text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5 whitespace-nowrap">
                            Avail ₹ {fmtAmount(acct.availableMargin ?? 0)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void handleToggleBrokerConnection(acct, isLiveConnected ? 'disconnect' : 'connect')
                            }
                            className={`h-8 px-3 rounded-lg text-[11.5px] font-semibold border inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50 ${
                              isLiveConnected
                                ? 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/35 border-amber-200 dark:border-amber-500/40 text-amber-800 dark:text-amber-300'
                                : 'bg-emerald-600 hover:bg-emerald-700 border-emerald-600 text-white'
                            }`}
                          >
                            {togglingConnectionId === acct.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Power className="w-3 h-3" />
                            )}
                            <span>{isLiveConnected ? 'Disconnect' : 'Connect'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleDhanAutoMirror(acct)}
                            title="Same-Broker Copy Mirror: copies orders from your primary Dhan account to this secondary Dhan account. Independent Dhan scripts execute directly from the Dhan Watchlist & Chart."
                            className={`h-8 px-3 rounded-lg text-[11.5px] font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                              mirrorOn
                                ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-50 dark:bg-[#131a26] border-slate-200 dark:border-[#243043] text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            Same-Broker Mirror: {mirrorOn ? 'ON' : 'OFF'}
                          </button>

                          <button
                            type="button"
                            disabled={isBusy || !isLiveConnected}
                            onClick={() => handleSyncDhanAccount(acct)}
                            className="h-8 px-2.5 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-[#131a26] dark:hover:bg-[#1a2333] border border-slate-200 dark:border-[#243043] text-slate-700 dark:text-slate-200 text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3 h-3 ${busyDhanId === acct.id ? 'animate-spin' : ''}`} />
                            <span>Sync</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy || !isLiveConnected}
                            onClick={() => handleRenewDhanToken(acct)}
                            title="Extend active Dhan session token by +24 hours"
                            className="h-8 px-2.5 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-[#131a26] dark:hover:bg-[#1a2333] border border-slate-200 dark:border-[#243043] text-slate-700 dark:text-slate-200 text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            {renewingDhanId === acct.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <KeyRound className="w-3 h-3" />
                            )}
                            <span>Renew +24h</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              if (isBeingEdited) {
                                setEditingDhanPortfolioId(null);
                                setShowDhanForm(false);
                              } else {
                                setEditingDhanPortfolioId(acct.id);
                                setDhanLabel(acct.name || '');
                                setDhanClientId(acct.accountId || '');
                                setDhanProductType(acct.dhanProductType || 'INTRADAY');
                                setDhanLotMultiplier(acct.lotMultiplier ?? 1);
                                setDhanAutoMirror(acct.copyTradingEnabled !== false);
                                setDhanApiKey('');
                                setDhanApiSecret('');
                                setDhanTokenId('');
                                setDhanAccessToken('');
                                setDhanLoginUrl(null);
                                setShowDhanForm(true);
                              }
                            }}
                            className={`h-8 px-2.5 rounded-lg border text-[11.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                              isBeingEdited
                                ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                                : 'bg-slate-50 hover:bg-slate-100 dark:bg-[#131a26] dark:hover:bg-[#1a2333] border-slate-200 dark:border-[#243043] text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {isBeingEdited ? 'Close Edit' : 'Edit'}
                          </button>
                        </div>

                        {confirmRemoveDhanId === acct.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRemoveDhanAccount(acct)}
                              className="h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11.5px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              Confirm Remove
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveDhanId(null)}
                              className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-[#131a26] text-slate-600 dark:text-slate-300 text-[11.5px] font-semibold cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmRemoveDhanId(acct.id)}
                            className="h-8 px-2.5 rounded-lg bg-rose-50/75 hover:bg-rose-100 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-400 text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Inline DhanHQ API v2 Credentials Form (API Key + Secret OAuth OR Direct Access Token) */}
            {(showDhanForm || (dhanPortfolios.length === 0 && !regularUserBlockedForDhan)) && (
              <form
                onSubmit={handleConnectDhan}
                className="px-5 py-4 border-t border-slate-100 dark:border-[#1c2432] bg-slate-50/50 dark:bg-[#090d14]/60 space-y-3.5"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    {editingDhanPortfolioId
                      ? `Update Dhan Credentials (#${dhanClientId})`
                      : 'Connect Dhan LIVE Account (Indian Market)'}
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="inline-flex p-0.5 rounded-lg bg-slate-200/70 dark:bg-[#131a26] border border-slate-200 dark:border-[#243043]">
                      <button
                        type="button"
                        onClick={() => setDhanAuthMethod('apikey')}
                        className={`h-7 px-2.5 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                          dhanAuthMethod === 'apikey'
                            ? 'bg-white dark:bg-[#1e293b] text-slate-900 dark:text-white shadow-2xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        API Key &amp; Secret
                      </button>
                      <button
                        type="button"
                        onClick={() => setDhanAuthMethod('token')}
                        className={`h-7 px-2.5 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                          dhanAuthMethod === 'token'
                            ? 'bg-white dark:bg-[#1e293b] text-slate-900 dark:text-white shadow-2xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        Direct Access Token
                      </button>
                    </div>
                    {dhanPortfolios.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowDhanForm(false);
                          setEditingDhanPortfolioId(null);
                        }}
                        className="text-slate-400 hover:text-slate-600 cursor-pointer"
                        aria-label="Close Dhan form"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Account Label
                    </label>
                    <input
                      type="text"
                      value={dhanLabel}
                      onChange={e => setDhanLabel(e.target.value)}
                      placeholder="e.g. Sanjay Dhan NSE"
                      className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Dhan Client ID
                    </label>
                    <input
                      type="text"
                      required
                      readOnly={Boolean(editingDhanPortfolioId)}
                      value={dhanClientId}
                      onChange={e => setDhanClientId(e.target.value)}
                      placeholder="e.g. 1100123456"
                      className={`w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 ${
                        editingDhanPortfolioId ? 'opacity-70 cursor-not-allowed' : ''
                      }`}
                    />
                  </div>
                </div>

                {dhanAuthMethod === 'apikey' ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                          Dhan API Key (App ID)
                        </label>
                        <div className="relative">
                          <input
                            type={showDhanApiKey ? 'text' : 'password'}
                            required
                            value={dhanApiKey}
                            onChange={e => setDhanApiKey(e.target.value)}
                            placeholder="Paste Dhan API Key"
                            className="w-full h-10 pl-3 pr-9 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                          />
                          <button
                            type="button"
                            onClick={() => setShowDhanApiKey(p => !p)}
                            aria-label="Toggle Dhan API key visibility"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            {showDhanApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                          Dhan API Secret
                        </label>
                        <div className="relative">
                          <input
                            type={showDhanApiSecret ? 'text' : 'password'}
                            required
                            value={dhanApiSecret}
                            onChange={e => setDhanApiSecret(e.target.value)}
                            placeholder="Paste Dhan API Secret"
                            className="w-full h-10 pl-3 pr-9 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                          />
                          <button
                            type="button"
                            onClick={() => setShowDhanApiSecret(p => !p)}
                            aria-label="Toggle Dhan API secret visibility"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            {showDhanApiSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Step 1: Generate official Dhan OAuth Login Link */}
                    <div className="rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#243043] p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="text-[11.5px] font-bold text-slate-800 dark:text-slate-100">
                          Step 1 · Authorize with Dhan Login (OTP / PIN)
                        </div>
                        <button
                          type="button"
                          disabled={generatingDhanConsent || regularUserBlockedForDhan}
                          onClick={handleGenerateDhanConsent}
                          className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-[11.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {generatingDhanConsent && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Generate Dhan Login Link</span>
                        </button>
                      </div>

                      {dhanLoginUrl && (
                        <div className="rounded-lg bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/35 p-2.5 flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-[11.5px] text-emerald-800 dark:text-emerald-200 font-medium">
                            Consent created! Sign in on official Dhan portal, then copy the Token ID back here.
                          </span>
                          <a
                            href={dhanLoginUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11.5px] font-bold inline-flex items-center gap-1.5 shrink-0"
                          >
                            <span>Open Dhan Login</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                        <span className="truncate">
                          Optional Redirect URL in Dhan Portal:{' '}
                          <code className="font-mono text-slate-700 dark:text-slate-300">{dhanCallbackUrl}</code>
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyCallbackUrl}
                          className="h-6 px-2 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-[#131a26] border border-slate-200 dark:border-[#243043] text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          {copiedCallbackUrl ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedCallbackUrl ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Step 2: Paste Token ID or Redirect URL */}
                    <div>
                      <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                        Step 2 · Paste Dhan Token ID (or full Redirect URL after login)
                      </label>
                      <input
                        type="text"
                        required
                        value={dhanTokenId}
                        onChange={e => setDhanTokenId(e.target.value)}
                        placeholder="Paste tokenId or redirected URL (e.g. ?tokenId=eyJ...)"
                        className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </>
                ) : (
                  <div>
                    <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Dhan 24-Hour Access Token (from web.dhan.co → My Profile → DhanHQ Trading APIs)
                    </label>
                    <div className="relative">
                      <input
                        type={showDhanAccessToken ? 'text' : 'password'}
                        required
                        value={dhanAccessToken}
                        onChange={e => setDhanAccessToken(e.target.value)}
                        placeholder="Paste Dhan JWT Access Token"
                        className="w-full h-10 pl-3 pr-9 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowDhanAccessToken(p => !p)}
                        aria-label="Toggle Dhan access token visibility"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showDhanAccessToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                  <div>
                    <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Order Product Type
                    </label>
                    <select
                      value={dhanProductType}
                      onChange={e => setDhanProductType(e.target.value as 'INTRADAY' | 'CNC' | 'MARGIN')}
                      className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 cursor-pointer"
                    >
                      <option value="INTRADAY">INTRADAY (MIS)</option>
                      <option value="CNC">CNC (Delivery)</option>
                      <option value="MARGIN">MARGIN (NRML / F&amp;O)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Quantity Multiplier (0.05 – 20)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      min="0.05"
                      max="20"
                      value={dhanLotMultiplier}
                      onChange={e => setDhanLotMultiplier(Number(e.target.value) || 1)}
                      className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <label
                    className="flex items-center gap-2.5 pt-2 sm:pt-5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none"
                    title="Copies orders only from your primary Dhan account to additional Dhan accounts."
                  >
                    <input
                      type="checkbox"
                      checked={dhanAutoMirror}
                      onChange={e => setDhanAutoMirror(e.target.checked)}
                      className="w-4 h-4 rounded accent-emerald-600 cursor-pointer"
                    />
                    <span>Mirror Primary Dhan Orders (Same-Broker Copy)</span>
                  </label>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={savingDhan || regularUserBlockedForDhan}
                    className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {savingDhan && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {savingDhan
                      ? 'Verifying Dhan LIVE...'
                      : editingDhanPortfolioId
                      ? 'Update Dhan Credentials'
                      : 'Verify & Connect Dhan'}
                  </button>
                  {dhanPortfolios.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowDhanForm(false);
                        setEditingDhanPortfolioId(null);
                      }}
                      className="h-10 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#141b26] text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        </>
      ) : selectedBroker !== 'capital' ? (
        /* ================================================================= */
        /* COMING SOON BROKERS (MT5 / IBKR / PEPPERSTONE)                    */
        /* ================================================================= */
        <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-[#131a26] border border-slate-200 dark:border-[#243043] flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5 text-slate-500 dark:text-slate-400" />
            </div>
            <div>
              <div className="text-[14.5px] font-bold text-slate-900 dark:text-white">
                {brokerMeta.label} Integration Coming Soon
              </div>
              <p className="text-[12.5px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Live autonomous execution is currently active on <strong>Capital.com</strong>, <strong>Exness</strong>, and <strong>Dhan (Indian Market)</strong>. Your existing open positions and AUTO/MANUAL status remain active and unaffected.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                userPickedBrokerRef.current = true;
                setSelectedBroker('capital');
              }}
              className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Capital.com (LIVE)
            </button>
            <button
              type="button"
              onClick={() => {
                userPickedBrokerRef.current = true;
                setSelectedBroker('exness');
              }}
              className="h-10 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#131a26] dark:hover:bg-[#1a2333] border border-slate-200 dark:border-[#243043] text-slate-800 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
            >
              Exness (LIVE)
            </button>
            <button
              type="button"
              onClick={() => {
                userPickedBrokerRef.current = true;
                setSelectedBroker('dhan');
              }}
              className="h-10 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#131a26] dark:hover:bg-[#1a2333] border border-slate-200 dark:border-[#243043] text-slate-800 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
            >
              Dhan India (LIVE)
            </button>
          </div>
        </div>
      ) : (
        /* ================================================================= */
        /* CAPITAL.COM (LIVE) BROKER VIEW                                    */
        /* ================================================================= */
        <>
          {regularUserBlockedForCapital && (
            <div className="rounded-2xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-500/35 p-4 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              Your login currently has <strong>{regularUserHasDhan ? 'Dhan' : 'Exness'}</strong> connected. Remove your existing broker account first to switch to Capital.com (1 live broker account per user login).
            </div>
          )}

          {/* CARD 1: Connection Status, Live Balance & Actions */}
          <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  {isCapitalConnected ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                  )}
                  <span className="text-[14.5px] font-bold text-slate-900 dark:text-white">
                    {isCapitalConnected
                      ? 'Connected (LIVE)'
                      : primaryCapitalPortfolio?.manuallyDisconnected
                      ? 'Disconnected (Paused)'
                      : 'Not Connected'}
                  </span>
                </div>
                <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed break-words">
                  Account: {maskedAccount}
                  {' · '}
                  {primaryCapitalPortfolio?.name && primaryCapitalPortfolio.name !== maskedAccount
                    ? primaryCapitalPortfolio.name
                    : 'Account'}
                  {verifiedTimestamp ? ` · Verified ${formatDubaiDateTime(verifiedTimestamp)}` : ''}
                </p>
              </div>

              <div className="text-right shrink-0">
                <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                  Balance
                </div>
                <div className="text-[18px] sm:text-[19px] font-bold tabular-nums text-slate-900 dark:text-white leading-tight mt-0.5 whitespace-nowrap">
                  {displayCurrency} {fmtAmount(displayBalance)}
                </div>
                <div className="text-[11.5px] font-medium tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5 whitespace-nowrap">
                  Avail: {fmtAmount(displayAvail)}
                </div>
              </div>
            </div>

            <div className="my-4 border-t border-slate-100 dark:border-[#1c2432]" />

            <div className="flex items-center gap-2.5 flex-wrap">
              {primaryCapitalPortfolio && (
                <button
                  type="button"
                  disabled={togglingConnectionId === primaryCapitalPortfolio.id}
                  onClick={() =>
                    void handleToggleBrokerConnection(
                      primaryCapitalPortfolio,
                      isCapitalConnected && !primaryCapitalPortfolio.manuallyDisconnected
                        ? 'disconnect'
                        : 'connect'
                    )
                  }
                  className={`h-10 px-4 rounded-xl text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 ${
                    isCapitalConnected && !primaryCapitalPortfolio.manuallyDisconnected
                      ? 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/35 dark:hover:bg-amber-950/55 border border-amber-200 dark:border-amber-500/40 text-amber-800 dark:text-amber-300'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  }`}
                >
                  {togglingConnectionId === primaryCapitalPortfolio.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Power className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isCapitalConnected && !primaryCapitalPortfolio.manuallyDisconnected
                      ? 'Disconnect'
                      : 'Connect'}
                  </span>
                </button>
              )}

              <button
                type="button"
                disabled={regularUserBlockedForCapital}
                onClick={() => {
                  setShowCredsForm(prev => !prev);
                  setConfirmPurge(false);
                }}
                className="h-10 px-4 rounded-xl bg-white hover:bg-slate-50 dark:bg-[#131a26] dark:hover:bg-[#1a2333] border border-slate-200 dark:border-[#2a364a] text-slate-900 dark:text-white text-[12.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {showCredsForm ? 'Close Form' : primaryCapitalPortfolio ? 'Update Credentials' : 'Connect Capital.com'}
              </button>

              {primaryCapitalPortfolio && (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmPurge(prev => !prev);
                    setShowCredsForm(false);
                  }}
                  className="h-10 px-4 rounded-xl bg-rose-50/75 hover:bg-rose-100/80 dark:bg-rose-950/30 dark:hover:bg-rose-950/50 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-400 text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Remove Credentials</span>
                </button>
              )}
            </div>

            {/* Inline Confirmation for Remove Credentials */}
            {confirmPurge && (
              <div className="mt-4 rounded-xl bg-rose-50/70 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-500/35 p-3.5 space-y-3">
                <p className="text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
                  Remove saved Capital.com credentials from YouTra Pro? Your existing open positions and working orders on Capital.com will <strong>not</strong> be closed or modified.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={purging}
                    onClick={handleDisconnectAndPurge}
                    className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {purging && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Confirm Remove
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmPurge(false)}
                    className="h-9 px-3 rounded-lg bg-white dark:bg-[#131a26] border border-slate-200 dark:border-[#2a364a] text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Inline Update / Connect Credentials Form */}
            {(showCredsForm || (!primaryCapitalPortfolio && !regularUserBlockedForCapital)) && (
              <form
                onSubmit={handleUpdateCredentials}
                className="mt-4 pt-4 border-t border-slate-100 dark:border-[#1c2432] space-y-3"
              >
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Capital.com LIVE API Credentials
                </div>

                <div>
                  <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Capital.com Login Email
                  </label>
                  <input
                    type="email"
                    required
                    value={identifier}
                    onChange={e => setIdentifier(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      API Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        placeholder="Capital.com password"
                        className="w-full h-10 pl-3 pr-9 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(p => !p)}
                        aria-label="Toggle password visibility"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      API Key
                    </label>
                    <div className="relative">
                      <input
                        type={showApiKey ? 'text' : 'password'}
                        required
                        value={apiKey}
                        onChange={e => setApiKey(e.target.value)}
                        placeholder="Capital.com API key"
                        className="w-full h-10 pl-3 pr-9 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey(p => !p)}
                        aria-label="Toggle API key visibility"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Preferred Sub-Account ID (optional)
                  </label>
                  <input
                    type="text"
                    value={preferredAccountId}
                    onChange={e => setPreferredAccountId(e.target.value)}
                    placeholder="Auto-detected if left blank"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={savingCreds || regularUserBlockedForCapital}
                    className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {savingCreds && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {savingCreds ? 'Verifying LIVE...' : 'Verify & Save Credentials'}
                  </button>
                  {isCapitalConnected && (
                    <button
                      type="button"
                      onClick={() => setShowCredsForm(false)}
                      className="h-10 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#141b26] text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>

          {/* CARD 2: Select Capital.com Account */}
          <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="px-5 py-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[14.5px] font-bold text-slate-900 dark:text-white">
                  Select Capital.com Account
                </h2>
                <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Switch the active account used for AUTO, MANUAL, and CHART execution.
                </p>
              </div>
              {canAddMultipleAccounts && (
                <button
                  type="button"
                  onClick={() => setShowAddMember(prev => !prev)}
                  title="Add another Capital.com account"
                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-[#243043] bg-slate-50 hover:bg-slate-100 dark:bg-[#131a26] dark:hover:bg-[#1a2333] text-slate-700 dark:text-slate-200 text-[11.5px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              )}
            </div>

            {accountRows.length === 0 ? (
              <div className="px-5 py-5 border-t border-slate-100 dark:border-[#1c2432] text-xs text-slate-500 dark:text-slate-400">
                No Capital.com accounts connected yet. Enter your credentials above to link your LIVE account.
              </div>
            ) : (
              <div className="border-t border-slate-100 dark:border-[#1c2432] divide-y divide-slate-100 dark:divide-[#1c2432]">
                {accountRows.map(acc => {
                  const isSwitching = switchingAccountId === acc.accountId;
                  return (
                    <button
                      key={acc.accountId}
                      type="button"
                      disabled={isSwitching}
                      onClick={() => {
                        if (!acc.active) {
                          void handleSelectAccount(acc.accountId);
                        }
                      }}
                      className={`w-full px-5 py-4 flex items-center justify-between gap-3 text-left transition-colors ${
                        acc.active
                          ? 'bg-emerald-50/75 dark:bg-emerald-950/25 cursor-default'
                          : 'hover:bg-slate-50 dark:hover:bg-[#131a26] cursor-pointer'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[14px] font-bold text-slate-900 dark:text-white truncate">
                            {acc.accountName}
                          </span>
                          {acc.active && (
                            <span className="text-[10.5px] font-bold tracking-wide text-emerald-600 dark:text-emerald-400">
                              ACTIVE
                            </span>
                          )}
                          {isSwitching && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />
                          )}
                        </div>
                        <div className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums mt-1 truncate">
                          ID: {acc.accountId} · {acc.accountType} · {acc.currency}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-[14px] font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                          {acc.currency} {fmtAmount(acc.balance)}
                        </div>
                        <div className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 whitespace-nowrap">
                          Avail {fmtAmount(acc.available)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Collapsible Add Additional Portfolio Form (Admin) */}
            {showAddMember && canAddMultipleAccounts && (
              <form
                onSubmit={handleAddMemberAccount}
                className="px-5 py-4 border-t border-slate-100 dark:border-[#1c2432] bg-slate-50/60 dark:bg-[#090d14]/70 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    Connect Additional Capital.com Account
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddMember(false)}
                    className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={memberName}
                    onChange={e => setMemberName(e.target.value)}
                    placeholder="Account Label (e.g. Portfolio 2)"
                    className="h-9 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="email"
                    required
                    value={memberIdentifier}
                    onChange={e => setMemberIdentifier(e.target.value)}
                    placeholder="Capital.com Login Email"
                    className="h-9 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="password"
                    required
                    value={memberPassword}
                    onChange={e => setMemberPassword(e.target.value)}
                    placeholder="Capital.com Password"
                    className="h-9 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="password"
                    required
                    value={memberApiKey}
                    onChange={e => setMemberApiKey(e.target.value)}
                    placeholder="Capital.com API Key"
                    className="h-9 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="text"
                    value={memberAccountId}
                    onChange={e => setMemberAccountId(e.target.value)}
                    placeholder="Sub-Account ID (optional)"
                    className="h-9 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="10"
                    value={memberLotMultiplier}
                    onChange={e => setMemberLotMultiplier(Number(e.target.value) || 1)}
                    placeholder="Lot Multiplier (1.0)"
                    className="h-9 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={addingMember}
                    className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {addingMember && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Connect Account
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddMember(false)}
                    className="h-9 px-3 rounded-xl bg-white dark:bg-[#131a26] border border-slate-200 dark:border-[#243043] text-slate-600 dark:text-slate-300 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        </>
      )}
    </div>
  );
};
