/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { ThemeProvider, NavTabId } from './context/ThemeContext';
import { OfflineIndicator } from './components/PWAInstallButton';
import { RenkoMonitor } from './components/RenkoMonitor';
import { PortfolioManager } from './components/PortfolioManager';
import { UserProfilePage } from './components/UserProfilePage';
import { AdminPanelPage } from './components/AdminPanelPage';
import { UserAuthScreen } from './components/UserAuthScreen';
import {
  PortfolioAccount,
  Position,
  SymbolMarket,
  LogEntry,
  SymbolEpic,
  SupportedBrokerType,
  SymbolStrategyConfig,
  ExternalManualPosition,
  ClosedTradeRecord,
} from './types/trading';
import { getSymbolBroker, resolvePortfolioBroker } from './utils/brokerScope';
import { PublicAppUser, SubscriptionSettings } from './types/users';
import { AlertOctagon, ArrowLeft, X } from 'lucide-react';
import { WorkspaceShell } from './components/layout/WorkspaceShell';
import { TradingDashboardView } from './components/dashboard/TradingDashboardView';
import { TradeOperationsView } from './components/trades/TradeOperationsView';
import { WorkspaceSettingsView } from './components/settings/WorkspaceSettingsView';
import { AddInstrumentModal } from './components/chart/AddInstrumentModal';
import { SubscriptionPaymentGateway } from './components/SubscriptionPaymentGateway';
import { NativeAppInstallerModal } from './components/NativeAppInstallerModal';
import { AnimatedLogoIntro } from './components/AnimatedLogoIntro';
import { SetupStatusPayload } from './components/SetupAndStatusWizard';
import {
  apiFetch,
  setDeviceSessionToken,
  setUserAuthToken,
  onApiUnauthorized,
} from './utils/nativeBridge';
import { getCurrentFirebaseIdToken, signOutFirebase } from './firebase';

const DEFAULT_SUBSCRIPTION_SETTINGS: SubscriptionSettings = {
  monthlyFeeUsd: 49,
  trialDays: 3,
  subscriptionDays: 30,
  adminContactEmail: 'sanjayjaiswal281236@gmail.com',
  renewalInstructions:
    'Send your registered Email ID and payment receipt to confirm renewal. Your account unlocks immediately for 30 days once confirmed by Admin.',
};

function TerminalWorkspace({
  currentUser,
  subscriptionSettings,
  onUserUpdated,
  onSignOut,
  setupStatus,
  onRefreshSetup,
}: {
  currentUser: PublicAppUser;
  subscriptionSettings: SubscriptionSettings;
  onUserUpdated: (user: PublicAppUser) => void;
  onSignOut: () => Promise<void>;
  setupStatus: SetupStatusPayload | null;
  onRefreshSetup: () => Promise<void>;
}) {
  const [globalPaused, setGlobalPaused] = useState<boolean>(false);
  const [emergencyStop, setEmergencyStop] = useState<boolean>(false);
  const [workerEnabled, setWorkerEnabled] = useState<boolean>(false);
  const [workerLeaseIsLeader, setWorkerLeaseIsLeader] = useState<boolean>(false);
  const [workerLeaseDenialReason, setWorkerLeaseDenialReason] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<'CONNECTED' | 'REFRESHING' | 'EXPIRED' | 'DISCONNECTED'>('CONNECTED');
  const [portfolios, setPortfolios] = useState<PortfolioAccount[]>([]);
  const [symbols, setSymbols] = useState<Record<string, SymbolMarket>>({});
  const [positions, setPositions] = useState<Position[]>([]);
  const [manualExternalPositions, setManualExternalPositions] = useState<ExternalManualPosition[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [closedTradesHistory, setClosedTradesHistory] = useState<ClosedTradeRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showSearchModal, setShowSearchModal] = useState<boolean>(false);
  const [showSubscriptionModal, setShowSubscriptionModal] = useState<boolean>(false);

  const isAdmin = currentUser.role === 'admin';
  const validTabs: NavTabId[] = isAdmin
    ? ['dashboard', 'chart', 'trades', 'settings', 'watchlist', 'trade', 'broker', 'profile', 'admin']
    : ['dashboard', 'chart', 'trades', 'settings', 'watchlist', 'trade', 'broker', 'profile'];

  const [activeTab, setActiveTabState] = useState<NavTabId>(() => {
    try {
      const saved = window.localStorage.getItem('youtra_pro_active_tab') as NavTabId | null;
      if (saved && validTabs.includes(saved)) {
        return saved;
      }
    } catch {
      // Ignore storage access errors
    }
    return 'dashboard';
  });

  const [activeBroker, setActiveBrokerState] = useState<SupportedBrokerType>(() => {
    try {
      const saved = window.localStorage.getItem('youtra_active_broker');
      if (saved === 'CAPITAL_COM' || saved === 'EXNESS' || saved === 'DHAN') {
        return saved;
      }
    } catch {
      // Ignore storage access errors
    }
    return 'CAPITAL_COM';
  });
  const activeBrokerRef = useRef<SupportedBrokerType>(activeBroker);
  activeBrokerRef.current = activeBroker;
  const userPickedBrokerRef = useRef<boolean>(false);

  const [selectedEpic, setSelectedEpicState] = useState<SymbolEpic>(() => {
    try {
      const saved = window.localStorage.getItem('youtra_device_selected_epic');
      if (saved && saved.trim().length > 0) {
        return saved.trim();
      }
    } catch {
      // Ignore storage access errors
    }
    return 'XAUUSD';
  });

  const [showPanicModal, setShowPanicModal] = useState<boolean>(false);
  const [showNativeInstallerModal, setShowNativeInstallerModal] = useState<boolean>(false);
  const [lastSweepAt, setLastSweepAt] = useState<string | null>(null);
  const [snapshotAt, setSnapshotAt] = useState<string | null>(null);
  const initialSyncDone = useRef<boolean>(false);

  const persistActiveBroker = (next: SupportedBrokerType) => {
    activeBrokerRef.current = next;
    setActiveBrokerState(next);
    try {
      window.localStorage.setItem('youtra_active_broker', next);
    } catch {
      // Ignore storage errors
    }
  };

  const fetchBotStatus = async () => {
    try {
      const res = await apiFetch('/api/bot/status', {
        headers: { Accept: 'application/json' },
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        setGlobalPaused(Boolean(data.globalPaused));
        setEmergencyStop(Boolean(data.emergencyStop));
        setWorkerEnabled(Boolean(data.workerEnabled));
        setWorkerLeaseIsLeader(Boolean(data.workerLease?.isLeader));
        setWorkerLeaseDenialReason(data.workerLease?.lastDeniedReason ?? null);
        if (data.authStatus) setAuthStatus(data.authStatus);
        const nextPortfolios: PortfolioAccount[] = data.portfolios || [];
        const nextSymbols: Record<string, SymbolMarket> = data.symbols || {};
        setPortfolios(nextPortfolios);
        setSymbols(nextSymbols);
        setPositions(data.positions || []);
        setManualExternalPositions(data.manualExternalPositions || []);
        setClosedTradesHistory(data.closedTradesHistory || []);
        setLogs(data.logs || []);
        if (data.lastSweepAt !== undefined) setLastSweepAt(data.lastSweepAt || null);
        setSnapshotAt(data.snapshotAt || new Date().toISOString());

        let effectiveBroker = activeBrokerRef.current;
        if (!initialSyncDone.current) {
          initialSyncDone.current = true;
          if (!userPickedBrokerRef.current && nextPortfolios.length > 0) {
            const connectedBrokers = new Set(
              nextPortfolios
                .filter(p => p.connected && !p.manuallyDisconnected)
                .map(p => resolvePortfolioBroker(p.brokerType))
            );
            if (connectedBrokers.size > 0 && !connectedBrokers.has(effectiveBroker)) {
              const autoPick: SupportedBrokerType = connectedBrokers.has('CAPITAL_COM')
                ? 'CAPITAL_COM'
                : connectedBrokers.has('EXNESS')
                ? 'EXNESS'
                : 'DHAN';
              effectiveBroker = autoPick;
              persistActiveBroker(autoPick);
            }
          }
        }

        if (Object.keys(nextSymbols).length > 0) {
          const brokerEpics = Object.values(nextSymbols)
            .filter(s => getSymbolBroker(s) === effectiveBroker)
            .map(s => s.epic);
          setSelectedEpicState(prev => {
            if (nextSymbols[prev] && getSymbolBroker(nextSymbols[prev]) === effectiveBroker) {
              return prev;
            }
            if (brokerEpics.length > 0) {
              const fallback = brokerEpics[0];
              try {
                window.localStorage.setItem('youtra_device_selected_epic', fallback);
              } catch {
                // Ignore
              }
              return fallback;
            }
            if (nextSymbols[prev]) return prev;
            const fallback =
              data.selectedEpic && nextSymbols[data.selectedEpic]
                ? (data.selectedEpic as SymbolEpic)
                : (Object.keys(nextSymbols)[0] as SymbolEpic);
            try {
              window.localStorage.setItem('youtra_device_selected_epic', fallback);
            } catch {
              // Ignore
            }
            return fallback;
          });
        }
      }
    } catch (err) {
      console.warn('Backend sync paused, retrying next tick...', err);
    }
  };

  useEffect(() => {
    fetchBotStatus();
    const interval = setInterval(fetchBotStatus, 2500);
    return () => clearInterval(interval);
  }, []);

  const setActiveTab = (tab: NavTabId) => {
    if (tab === 'admin' && !isAdmin) return;
    setActiveTabState(tab);
    try {
      window.localStorage.setItem('youtra_pro_active_tab', tab);
    } catch {
      // Ignore storage errors
    }
  };

  const handleChangeActiveBroker = (nextBroker: SupportedBrokerType) => {
    userPickedBrokerRef.current = true;
    persistActiveBroker(nextBroker);
    const currentSym = symbols[selectedEpic];
    if (!currentSym || getSymbolBroker(currentSym) !== nextBroker) {
      const firstMatch = Object.values(symbols).find(s => getSymbolBroker(s) === nextBroker);
      if (firstMatch) {
        setSelectedEpicState(firstMatch.epic);
        try {
          window.localStorage.setItem('youtra_device_selected_epic', firstMatch.epic);
        } catch {
          // Ignore
        }
      }
    }
  };

  const handleSelectEpic = (epic: SymbolEpic) => {
    setSelectedEpicState(epic);
    const sym = symbols[epic];
    if (sym) {
      const symBroker = getSymbolBroker(sym);
      if (symBroker !== activeBrokerRef.current) {
        userPickedBrokerRef.current = true;
        persistActiveBroker(symBroker);
      }
    }
    try {
      window.localStorage.setItem('youtra_device_selected_epic', epic);
    } catch {
      // Ignore storage errors
    }
  };

  const handleToggleGlobalPause = async (paused: boolean) => {
    try {
      const res = await apiFetch('/api/bot/global-pause', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ paused }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (typeof data.globalPaused === 'boolean') {
          setGlobalPaused(data.globalPaused);
        }
      }
      await fetchBotStatus();
    } catch (err) {
      console.warn(err);
      await fetchBotStatus();
    }
  };

  const confirmPanicStop = async () => {
    setShowPanicModal(false);
    try {
      await apiFetch('/api/bot/panic-stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ confirmed: true, reason: 'Operator UI Emergency Stop' }),
      });
      setEmergencyStop(true);
      setGlobalPaused(true);
      fetchBotStatus();
    } catch (err) {
      console.warn(err);
    }
  };

  const handleAuthorizeCurrentRevision = async (): Promise<boolean> => {
    try {
      const res = await apiFetch('/api/bot/authorize-current-revision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ confirmed: true }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (typeof data.workerLeaseIsLeader === 'boolean') {
          setWorkerLeaseIsLeader(data.workerLeaseIsLeader);
        }
        setWorkerLeaseDenialReason(data.workerLeaseDenialReason ?? null);
        await fetchBotStatus();
        return true;
      }
      await fetchBotStatus();
      return false;
    } catch (err) {
      console.warn(err);
      await fetchBotStatus();
      return false;
    }
  };

  const handleResumeEmergency = async () => {
    try {
      const res = await apiFetch('/api/bot/resume-emergency', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ confirmed: true, reason: 'Operator UI emergency release' }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        setEmergencyStop(Boolean(data.emergencyStop ?? false));
        if (typeof data.globalPaused === 'boolean') {
          setGlobalPaused(data.globalPaused);
        }
        const nowLeader =
          typeof data.workerLeaseIsLeader === 'boolean' ? data.workerLeaseIsLeader : workerLeaseIsLeader;
        setWorkerLeaseIsLeader(nowLeader);
        if (!nowLeader && workerEnabled) {
          await handleAuthorizeCurrentRevision();
        }
      }
      await fetchBotStatus();
    } catch (err) {
      console.warn(err);
    }
  };

  const handleUpdateSymbolConfig = async (
    epic: SymbolEpic,
    config: Partial<SymbolStrategyConfig>,
    brokerScope?: 'ALL' | 'CAPITAL_COM' | 'EXNESS' | 'DHAN'
  ) => {
    try {
      const res = await apiFetch('/api/bot/symbol-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ epic, config, ...(brokerScope ? { brokerScope } : {}) }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (data.symbol) {
          setSymbols(prev => ({ ...prev, [epic]: data.symbol }));
        }
      }
    } catch (err) {
      console.warn(err);
    }
  };

  const handleUpdateMaxMarginUsd = async (nextCapUsd: number) => {
    const res = await apiFetch('/api/bot/sizing-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ maxMarginAllocationUsd: nextCapUsd }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to save max margin cap.');
    }
    await fetchBotStatus();
  };

  const handleToggleUserTimer = async (enabled: boolean) => {
    onUserUpdated({ ...currentUser, weekendTimerEnabled: enabled });
    try {
      const res = await apiFetch('/api/users/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ weekendTimerEnabled: enabled }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.user) {
          onUserUpdated(data.user);
        }
      }
    } catch (err) {
      console.warn(err);
    }
  };

  const handleSwitchExecutionMode = async (
    epic: SymbolEpic,
    targetAuto: boolean,
    brokerScope?: 'ALL' | 'CAPITAL_COM' | 'EXNESS' | 'DHAN'
  ) => {
    try {
      if (targetAuto) {
        if (emergencyStop) {
          const res = await apiFetch('/api/bot/resume-emergency', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ confirmed: true, reason: `Operator switched ${epic} to AUTO` }),
          });
          if (res.ok) setEmergencyStop(false);
        }
        if (!workerLeaseIsLeader) {
          await handleAuthorizeCurrentRevision();
        }
        if (globalPaused) {
          const gpRes = await apiFetch('/api/bot/global-pause', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ paused: false }),
          });
          if (gpRes.ok) setGlobalPaused(false);
        }
        await handleUpdateSymbolConfig(epic, { autoMode: true }, brokerScope);
      } else {
        await handleUpdateSymbolConfig(epic, { autoMode: false }, brokerScope);
        if (emergencyStop) {
          const res = await apiFetch('/api/bot/resume-emergency', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ confirmed: true, reason: `Operator switched ${epic} to MANUAL` }),
          });
          if (res.ok) setEmergencyStop(false);
        }
      }
      await fetchBotStatus();
    } catch (err) {
      console.warn(err);
      await fetchBotStatus();
    }
  };

  const handleDeployPackage = async (
    epic: SymbolEpic,
    direction: 'BUY' | 'SELL',
    lot1MarginPct?: number,
    lot2MarginPct?: number,
    initiationMode: 'MANUAL' | 'CHART' = 'MANUAL'
  ): Promise<any> => {
    try {
      const idempotencyKey = `pkg-${epic}-${direction}-${Date.now()}`;
      const symCfg = symbols[epic]?.config;
      const res = await apiFetch('/api/bot/deploy-package', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          epic,
          direction,
          lot1Size: symCfg?.lot1Size && symCfg.lot1Size > 0 ? symCfg.lot1Size : undefined,
          lot2Size: symCfg?.lot2Size && symCfg.lot2Size > 0 ? symCfg.lot2Size : undefined,
          lot1MarginPct,
          lot2MarginPct,
          initiationMode,
          confirmed: true,
          idempotencyKey,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await res.json();
        await fetchBotStatus();
        if (res.ok) return data.brokerConfirmations || [];
        if (Array.isArray(data.brokerConfirmations) && data.brokerConfirmations.length > 0) {
          return data.brokerConfirmations;
        }
        return [
          {
            epic,
            direction,
            lot1: { status: 'REJECTED', reason: data.error || `Order rejected (HTTP ${res.status})` },
            lot2: { status: 'REJECTED', reason: data.error || '' },
          },
        ];
      }
    } catch (err: any) {
      console.warn(err);
      return [
        {
          epic,
          direction,
          lot1: { status: 'REJECTED', reason: err?.message || 'Network error placing 2-leg package' },
          lot2: { status: 'REJECTED', reason: '' },
        },
      ];
    }
    return [];
  };

  const handleClosePosition = async (id: string, portfolioId?: string) => {
    try {
      const idempotencyKey = `close-${id}-${Date.now()}`;
      await apiFetch(`/api/bot/positions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          confirmed: true,
          riskReducing: true,
          idempotencyKey,
          ...(portfolioId ? { portfolioId } : {}),
        }),
      });
      fetchBotStatus();
    } catch (err) {
      console.error(err);
    }
  };

  const handleCloseAllPositions = async (): Promise<{
    ok: boolean;
    closedCount: number;
    failedCount: number;
    resetToManualEpics: string[];
    error?: string;
  }> => {
    try {
      const idempotencyKey = `close-all-${Date.now()}`;
      const res = await apiFetch('/api/bot/close-all-positions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          confirmed: true,
          riskReducing: true,
          idempotencyKey,
        }),
      });
      const data = await res.json().catch(() => ({}));
      await fetchBotStatus();
      return {
        ok: Boolean(res.ok && data.success),
        closedCount: Number(data.closedCount || 0),
        failedCount: Number(data.failedCount || 0),
        resetToManualEpics: Array.isArray(data.resetToManualEpics) ? data.resetToManualEpics : [],
        error:
          data.error ||
          (Array.isArray(data.errors) && data.errors.length > 0 ? data.errors[0] : undefined),
      };
    } catch (err: any) {
      await fetchBotStatus();
      return {
        ok: false,
        closedCount: 0,
        failedCount: 1,
        resetToManualEpics: [],
        error: err?.message || 'Network error closing positions.',
      };
    }
  };

  const handleRemoveInstrument = async (
    epic: SymbolEpic
  ): Promise<{ ok: boolean; error?: string; nextSelected?: SymbolEpic }> => {
    try {
      const res = await apiFetch('/api/instruments/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ epic }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error || `Could not remove ${epic}.` };
      }
      await fetchBotStatus();
      const remainingOnBroker = Object.values(symbols)
        .filter(s => s.epic !== epic && getSymbolBroker(s) === activeBroker)
        .map(s => s.epic);
      const nextSelected =
        remainingOnBroker[0] ||
        (typeof data.selectedEpic === 'string' && data.selectedEpic !== epic
          ? data.selectedEpic
          : undefined);
      if (selectedEpic === epic && nextSelected) {
        handleSelectEpic(nextSelected);
      }
      return { ok: true, nextSelected };
    } catch (err: any) {
      return { ok: false, error: err?.message || `Network error removing ${epic}.` };
    }
  };

  const handleSavePortfolio = async (acct: Partial<PortfolioAccount>) => {
    try {
      await apiFetch('/api/bot/portfolios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(acct),
      });
      fetchBotStatus();
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeletePortfolio = async (id: string) => {
    try {
      await apiFetch(`/api/bot/portfolios/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await Promise.all([fetchBotStatus(), onRefreshSetup()]);
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="h-terminal-viewport flex flex-col overflow-hidden theme-canvas">
      <WorkspaceShell
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        activeBroker={activeBroker}
        onChangeActiveBroker={handleChangeActiveBroker}
        portfolios={portfolios}
        symbols={symbols}
        isAdmin={isAdmin}
        onPanicStop={() => setShowPanicModal(true)}
        onOpenSearchModal={() => setShowSearchModal(true)}
      >
        <OfflineIndicator />

        {(activeTab === 'dashboard' || activeTab === 'trade' || activeTab === 'watchlist') && (
          <TradingDashboardView
            portfolios={portfolios}
            symbols={symbols}
            positions={positions}
            closedTradesHistory={closedTradesHistory}
            logs={logs}
            activeBroker={activeBroker}
            onChangeActiveBroker={handleChangeActiveBroker}
            selectedEpic={selectedEpic}
            onSelectEpic={handleSelectEpic}
            onOpenChartTab={() => setActiveTab('chart')}
            onOpenTradesTab={() => setActiveTab('trades')}
            onOpenSearchModal={() => setShowSearchModal(true)}
            onSwitchExecutionMode={async (epic, nextAuto, brokerScope) => {
              await handleSwitchExecutionMode(epic, nextAuto, brokerScope);
            }}
            onUpdateSymbolConfig={handleUpdateSymbolConfig}
            onSaveMaxMarginUsd={handleUpdateMaxMarginUsd}
            onDeployPackage={handleDeployPackage}
            onClosePosition={handleClosePosition}
            onRefresh={fetchBotStatus}
            globalPaused={globalPaused}
            emergencyStop={emergencyStop}
            workerEnabled={workerEnabled}
            workerLeaseIsLeader={workerLeaseIsLeader}
            workerLeaseDenialReason={workerLeaseDenialReason}
            authStatus={authStatus}
            onToggleGlobalPause={handleToggleGlobalPause}
            onResumeEmergency={handleResumeEmergency}
            onAuthorizeRevision={handleAuthorizeCurrentRevision}
          />
        )}

        {activeTab === 'chart' && (
          <div className="max-w-7xl w-full mx-auto flex-1 min-h-0 flex flex-col">
            <RenkoMonitor
              activeBroker={activeBroker}
              onChangeActiveBroker={handleChangeActiveBroker}
              symbols={symbols}
              portfolios={portfolios}
              positions={positions}
              logs={logs}
              selectedEpic={selectedEpic}
              globalPaused={globalPaused}
              emergencyStop={emergencyStop}
              workerEnabled={workerEnabled}
              workerLeaseIsLeader={workerLeaseIsLeader}
              workerLeaseDenialReason={workerLeaseDenialReason}
              authStatus={authStatus}
              onToggleGlobalPause={handleToggleGlobalPause}
              onResumeEmergency={handleResumeEmergency}
              onSwitchExecutionMode={handleSwitchExecutionMode}
              onAuthorizeRevision={handleAuthorizeCurrentRevision}
              onSelectEpic={handleSelectEpic}
              onRefresh={fetchBotStatus}
              onUpdateSymbolConfig={handleUpdateSymbolConfig}
              onDeployPackage={handleDeployPackage}
              onClosePosition={handleClosePosition}
              onRemoveInstrument={handleRemoveInstrument}
              embedded={false}
            />
          </div>
        )}

        {activeTab === 'trades' && (
          <TradeOperationsView
            positions={positions}
            manualExternalPositions={manualExternalPositions}
            closedTradesHistory={closedTradesHistory}
            logs={logs}
            portfolios={portfolios}
            symbols={symbols}
            activeBroker={activeBroker}
            onChangeActiveBroker={handleChangeActiveBroker}
            onClosePosition={handleClosePosition}
            onCloseAllPositions={async () => {
              await handleCloseAllPositions();
            }}
            onRefresh={fetchBotStatus}
          />
        )}

        {activeTab === 'settings' && (
          <WorkspaceSettingsView
            currentUser={currentUser}
            activeSymbol={symbols[selectedEpic] || null}
            portfolios={portfolios}
            activeBroker={activeBroker}
            isAdmin={isAdmin}
            onOpenBrokerAccounts={() => setActiveTab('broker')}
            onOpenUserProfile={() => setActiveTab('profile')}
            onOpenAdminPanel={() => setActiveTab('admin')}
            onOpenSubscriptionModal={() => setShowSubscriptionModal(true)}
            onUpdateSymbolConfig={handleUpdateSymbolConfig}
            onSaveMaxMarginUsd={handleUpdateMaxMarginUsd}
          />
        )}

        {activeTab === 'broker' && (
          <div className="max-w-5xl w-full mx-auto space-y-3 pb-8">
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-[#818CF8] hover:underline cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Settings</span>
            </button>
            <PortfolioManager
              portfolios={portfolios}
              symbols={Object.values(symbols)}
              isAdmin={isAdmin}
              setupStatus={setupStatus}
              onRefreshStatus={onRefreshSetup}
              onSavePortfolio={handleSavePortfolio}
              onDeletePortfolio={handleDeletePortfolio}
              onRefresh={fetchBotStatus}
            />
          </div>
        )}

        {activeTab === 'profile' && (
          <div className="max-w-4xl w-full mx-auto space-y-3 pb-8">
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-[#818CF8] hover:underline cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Settings</span>
            </button>
            <UserProfilePage
              user={currentUser}
              settings={subscriptionSettings}
              emergencyStop={emergencyStop}
              onUserUpdated={onUserUpdated}
              onPanicStop={() => setShowPanicModal(true)}
              onResumeEmergency={handleResumeEmergency}
              onOpenNativeApps={() => setShowNativeInstallerModal(true)}
              onSignOut={onSignOut}
            />
          </div>
        )}

        {activeTab === 'admin' && isAdmin && (
          <div className="max-w-5xl w-full mx-auto space-y-3 pb-8">
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-[#818CF8] hover:underline cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Settings</span>
            </button>
            <AdminPanelPage portfolios={portfolios} onRefreshBot={fetchBotStatus} />
          </div>
        )}
      </WorkspaceShell>

      <AddInstrumentModal
        open={showSearchModal}
        onClose={() => setShowSearchModal(false)}
        activeBroker={activeBroker}
        onChangeActiveBroker={handleChangeActiveBroker}
        symbols={symbols}
        positions={positions}
        portfolios={portfolios}
        onInstrumentAdded={async (epic, addedBroker) => {
          if (addedBroker) {
            userPickedBrokerRef.current = true;
            persistActiveBroker(addedBroker);
          }
          await fetchBotStatus();
          setSelectedEpicState(epic);
          try {
            window.localStorage.setItem('youtra_device_selected_epic', epic);
          } catch {
            // Ignore
          }
          setShowSearchModal(false);
        }}
        onInstrumentRemoved={handleRemoveInstrument}
        onSelectEpic={epic => {
          handleSelectEpic(epic);
          setShowSearchModal(false);
        }}
      />

      {showSubscriptionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#131726] border border-slate-200 dark:border-[#242B42] rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#242B42] pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Subscription & Billing</h3>
              <button
                type="button"
                onClick={() => setShowSubscriptionModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <SubscriptionPaymentGateway
              userEmail={currentUser.email}
              settings={subscriptionSettings}
              onPaymentSubmitted={() => setShowSubscriptionModal(false)}
            />
          </div>
        </div>
      )}

      {showPanicModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 dark:bg-black/80 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#0e131b] border border-rose-300 dark:border-rose-500/50 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
              <div className="w-10 h-10 rounded-full bg-rose-100 dark:bg-rose-500/20 flex items-center justify-center shrink-0">
                <AlertOctagon className="w-6 h-6 text-rose-600 dark:text-rose-500" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Trigger Emergency Kill Switch?</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Immediate liquidation across all live portfolios</p>
              </div>
            </div>

            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              Activating the Kill Switch will close all active positions, cancel working limit orders, and pause new entries.
            </p>

            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-[#1f2937]">
              <button
                type="button"
                onClick={() => setShowPanicModal(false)}
                className="h-9 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmPanicStop}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                Confirm Emergency Halt
              </button>
            </div>
          </div>
        </div>
      )}

      <NativeAppInstallerModal
        isOpen={showNativeInstallerModal}
        onClose={() => setShowNativeInstallerModal(false)}
        symbols={symbols}
        positions={positions}
        portfolios={portfolios}
      />
    </div>
  );
}

function TerminalAuthGate() {
  const [showLogoIntro, setShowLogoIntro] = useState<boolean>(true);
  const [checked, setChecked] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<PublicAppUser | null>(null);
  const [adminEmail, setAdminEmail] = useState<string>('sanjayjaiswal281236@gmail.com');
  const [adminClaimRequired, setAdminClaimRequired] = useState<boolean>(false);
  const [subscriptionSettings, setSubscriptionSettings] = useState<SubscriptionSettings>(
    DEFAULT_SUBSCRIPTION_SETTINGS
  );
  const [setupStatus, setSetupStatus] = useState<SetupStatusPayload | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const checkedRef = useRef<boolean>(false);
  const lastSessionRefreshMsRef = useRef<number>(0);

  const trySilentFirebaseRestore = async (): Promise<boolean> => {
    try {
      const idToken = await getCurrentFirebaseIdToken();
      if (!idToken) return false;
      const gRes = await apiFetch('/api/users/google-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      if (!gRes.ok) return false;
      const gData = await gRes.json();
      if (gData.token) setUserAuthToken(gData.token);
      if (gData.user) {
        setCurrentUser(gData.user);
        if (gData.settings) setSubscriptionSettings(gData.settings);
        setAdminClaimRequired(false);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const loadUserSession = async (isBackgroundRefresh = false) => {
    lastSessionRefreshMsRef.current = Date.now();
    const maxAttempts = isBackgroundRefresh ? 1 : 3;
    const retryDelaysMs = [600, 1500];

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const [meRes, setupRes] = await Promise.all([
          apiFetch('/api/users/me', { headers: { Accept: 'application/json' } }),
          apiFetch('/api/setup/status', { headers: { Accept: 'application/json' } }),
        ]);

        if (setupRes.ok) {
          const sData: SetupStatusPayload = await setupRes.json();
          setSetupStatus(sData);
        }

        if (meRes.ok) {
          const meData = await meRes.json();
          if (meData.adminEmail) setAdminEmail(meData.adminEmail);
          setAdminClaimRequired(Boolean(meData.adminClaimRequired));
          if (meData.settings) setSubscriptionSettings(meData.settings);

          if (meData.authenticated && meData.user) {
            setCurrentUser(meData.user);
          } else {
            const restored = await trySilentFirebaseRestore();
            if (!restored) {
              setCurrentUser(null);
            }
          }
          checkedRef.current = true;
          setChecked(true);
          return;
        }

        // Preserve existing logged-in session on transient 5xx responses (e.g. Cloud Run cold start/restart)
        if (meRes.status >= 500) {
          if (attempt < maxAttempts - 1) {
            await new Promise(resolve => setTimeout(resolve, retryDelaysMs[attempt] || 1000));
            continue;
          }
          if (!isBackgroundRefresh && !checkedRef.current) {
            await trySilentFirebaseRestore();
          }
          checkedRef.current = true;
          setChecked(true);
          return;
        }

        // 401/403 from /api/users/me -> try silent Firebase restore before clearing user
        const restored = await trySilentFirebaseRestore();
        if (!restored) {
          setCurrentUser(null);
        }
        checkedRef.current = true;
        setChecked(true);
        return;
      } catch {
        if (attempt < maxAttempts - 1) {
          await new Promise(resolve => setTimeout(resolve, retryDelaysMs[attempt] || 1000));
          continue;
        }
        // Preserve existing currentUser on network timeout/disconnect; on cold boot try Firebase restore
        if (!isBackgroundRefresh && !checkedRef.current) {
          await trySilentFirebaseRestore();
        }
        checkedRef.current = true;
        setChecked(true);
        return;
      }
    }
  };

  const refreshSetupStatus = async () => {
    try {
      const res = await apiFetch('/api/setup/status', { headers: { Accept: 'application/json' } });
      if (res.ok) {
        setSetupStatus(await res.json());
      }
    } catch {
      // Ignore transient errors
    }
  };

  useEffect(() => {
    void loadUserSession(false);

    const handleResumeRefresh = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (Date.now() - lastSessionRefreshMsRef.current < 5000) return;
      void loadUserSession(true);
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleResumeRefresh);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleResumeRefresh);
    }

    const unsubscribe = onApiUnauthorized(info => {
      const code = info?.code || '';
      const path = info?.path || '';
      const isAppAuthPath =
        path.startsWith('/api/users/') ||
        path.startsWith('/api/admin/') ||
        path.startsWith('/api/payments/');
      if (code === 'USER_AUTH_REQUIRED' || isAppAuthPath) {
        setUserAuthToken(null);
        setCurrentUser(null);
      }
    });

    return () => {
      unsubscribe();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleResumeRefresh);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleResumeRefresh);
      }
    };
  }, []);

  // Re-check timer every 5 seconds so expired trial/subscription locks automatically
  useEffect(() => {
    if (!currentUser || currentUser.role === 'admin') return;
    const t = setInterval(() => {
      setNowMs(Date.now());
    }, 5000);
    return () => clearInterval(t);
  }, [currentUser]);

  const handleSignOut = async () => {
    try {
      await Promise.allSettled([
        apiFetch('/api/users/logout', { method: 'POST' }),
        signOutFirebase(),
      ]);
    } catch {
      // Clear client token regardless
    } finally {
      setUserAuthToken(null);
      setDeviceSessionToken(null);
      setCurrentUser(null);
      await loadUserSession();
    }
  };

  if (!checked && !showLogoIntro) {
    return (
      <div className="min-h-terminal-viewport bg-slate-50 dark:bg-[#070a0f] text-slate-700 dark:text-slate-300 flex flex-col items-center justify-center p-4 gap-3">
        <img
          src="/pwa-192x192.png?v=3"
          alt="YouTra Pro"
          referrerPolicy="no-referrer"
          className="w-12 h-12 rounded-xl border border-slate-700/60 bg-[#04101f] object-cover shadow-md"
        />
        <div className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">YouTra Pro</div>
        <div className="text-xs text-slate-500 dark:text-slate-400">Loading workspace…</div>
      </div>
    );
  }

  if (showLogoIntro) {
    return <AnimatedLogoIntro onComplete={() => setShowLogoIntro(false)} />;
  }

  if (!currentUser) {
    return (
      <UserAuthScreen
        mode="auth"
        adminEmail={adminEmail}
        adminClaimRequired={adminClaimRequired}
        settings={subscriptionSettings}
        onAuthSuccess={(user, settings) => {
          setCurrentUser(user);
          setSubscriptionSettings(settings);
          setAdminClaimRequired(false);
        }}
      />
    );
  }

  const timerExpiredLocally =
    currentUser.role !== 'admin' &&
    currentUser.expiresAtMs !== null &&
    nowMs >= currentUser.expiresAtMs;

  if (currentUser.role !== 'admin' && (currentUser.isLocked || timerExpiredLocally)) {
    return (
      <UserAuthScreen
        mode="locked"
        adminEmail={adminEmail}
        adminClaimRequired={false}
        lockedUser={{
          ...currentUser,
          isLocked: true,
          lockReason: currentUser.lockReason || 'EXPIRED',
        }}
        settings={subscriptionSettings}
        onAuthSuccess={(user, settings) => {
          setCurrentUser(user);
          setSubscriptionSettings(settings);
        }}
        onRefreshStatus={loadUserSession}
        onLogout={handleSignOut}
      />
    );
  }

  return (
    <TerminalWorkspace
      currentUser={currentUser}
      subscriptionSettings={subscriptionSettings}
      onUserUpdated={setCurrentUser}
      onSignOut={handleSignOut}
      setupStatus={setupStatus}
      onRefreshSetup={refreshSetupStatus}
    />
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <TerminalAuthGate />
    </ThemeProvider>
  );
}
