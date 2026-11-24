/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { ThemeProvider, NavTabId, useTheme } from './context/ThemeContext';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OfflineIndicator } from './components/PWAInstallButton';
import { RenkoMonitor } from './components/RenkoMonitor';
import { PositionsOrdersHistory } from './components/PositionsOrdersHistory';
import { ConnectedMembersPage } from './components/ConnectedMembersPage';
import { PortfolioManager } from './components/PortfolioManager';
import { RiskEngine } from './components/RiskEngine';
import { SettingsPanel } from './components/SettingsPanel';
import {
  PortfolioAccount,
  Position,
  SymbolMarket,
  LogEntry,
  SymbolEpic,
  SymbolStrategyConfig,
  ExternalManualPosition,
  PortfolioRiskSummary,
} from './types/trading';
import { AlertOctagon } from 'lucide-react';
import { NativeAppInstallerModal } from './components/NativeAppInstallerModal';
import {
  FailClosedStorageScreen,
  FirstTimeSetupScreen,
  FriendlyUnlockScreen,
  SetupStatusPayload,
} from './components/SetupAndStatusWizard';
import {
  apiFetch,
  setDeviceSessionToken,
  onApiUnauthorized,
} from './utils/nativeBridge';

function TerminalWorkspace({
  onLockSession,
  setupStatus,
  onRefreshSetup,
}: {
  onLockSession: () => void;
  setupStatus: SetupStatusPayload | null;
  onRefreshSetup: () => Promise<void>;
}) {
  const [running, setRunning] = useState<boolean>(false);
  const [globalPaused, setGlobalPaused] = useState<boolean>(false);
  const [emergencyStop, setEmergencyStop] = useState<boolean>(false);
  const [autoTradingEnabled, setAutoTradingEnabled] = useState<boolean>(false);
  const [workerEnabled, setWorkerEnabled] = useState<boolean>(false);
  const [workerLeaseIsLeader, setWorkerLeaseIsLeader] = useState<boolean>(false);
  const [workerLeaseDenialReason, setWorkerLeaseDenialReason] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<'CONNECTED' | 'REFRESHING' | 'EXPIRED' | 'DISCONNECTED'>('CONNECTED');
  const [lastAuthError, setLastAuthError] = useState<string | null>(null);
  const [lastBrokerReconciliationAt, setLastBrokerReconciliationAt] = useState<string | null>(null);
  const [connectionDegraded, setConnectionDegraded] = useState<boolean>(false);
  const [portfolios, setPortfolios] = useState<PortfolioAccount[]>([]);
  const [symbols, setSymbols] = useState<Record<string, SymbolMarket>>({});
  const [positions, setPositions] = useState<Position[]>([]);
  const [manualExternalPositions, setManualExternalPositions] = useState<ExternalManualPosition[]>([]);
  const [portfolioRiskSummary, setPortfolioRiskSummary] = useState<PortfolioRiskSummary | null>(null);
  const { isMobileLayout } = useTheme();
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const validTabs: NavTabId[] = [
    'overview',
    'terminal',
    'instruments',
    'positions',
    'orders',
    'history',
    'members',
    'portfolios',
    'risk',
    'settings',
  ];

  const [activeTab, setActiveTabState] = useState<NavTabId>(() => {
    try {
      const saved = window.localStorage.getItem('youtra_device_active_tab') as NavTabId | null;
      if (saved && validTabs.includes(saved)) {
        return saved === 'overview' || saved === 'instruments' ? 'terminal' : saved;
      }
    } catch {
      // Ignore storage access errors
    }
    return 'terminal';
  });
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
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);
  const initialSyncDone = useRef<boolean>(false);

  const fetchBotStatus = async () => {
    try {
      const res = await apiFetch('/api/bot/status', {
        headers: { Accept: 'application/json' },
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        setConnectionDegraded(false);
        setRunning(Boolean(data.running));
        setGlobalPaused(Boolean(data.globalPaused));
        setEmergencyStop(Boolean(data.emergencyStop));
        setAutoTradingEnabled(Boolean(data.autoTradingEnabled));
        setWorkerEnabled(Boolean(data.workerEnabled));
        setWorkerLeaseIsLeader(Boolean(data.workerLease?.isLeader));
        setWorkerLeaseDenialReason(data.workerLease?.lastDeniedReason ?? null);
        if (data.authStatus) setAuthStatus(data.authStatus);
        setLastAuthError(data.lastAuthError ?? null);
        setLastBrokerReconciliationAt(data.lastBrokerReconciliationAt ?? null);
        setPortfolios(data.portfolios || []);
        setSymbols(data.symbols || {});
        setPositions(data.positions || []);
        setManualExternalPositions(data.manualExternalPositions || []);
        if (data.portfolioRiskSummary) {
          setPortfolioRiskSummary(data.portfolioRiskSummary);
        }
        setLogs(data.logs || []);
        // Per-device display isolation: keep each device's selected instrument & tab independent
        if (!initialSyncDone.current) {
          initialSyncDone.current = true;
        }
        if (data.symbols && Object.keys(data.symbols).length > 0) {
          setSelectedEpicState(prev => {
            if (data.symbols[prev]) return prev;
            const fallback =
              data.selectedEpic && data.symbols[data.selectedEpic]
                ? (data.selectedEpic as SymbolEpic)
                : (Object.keys(data.symbols)[0] as SymbolEpic);
            try {
              window.localStorage.setItem('youtra_device_selected_epic', fallback);
            } catch {
              // Ignore
            }
            return fallback;
          });
        }
      } else {
        setConnectionDegraded(true);
      }
    } catch (err) {
      setConnectionDegraded(true);
      // Graceful warn during dev server startup or network hiccups
      console.warn('Backend sync paused, retrying next tick...', err);
    }
  };

  useEffect(() => {
    fetchBotStatus();
    const interval = setInterval(fetchBotStatus, 2500);
    return () => clearInterval(interval);
  }, []);

  const setActiveTab = async (tab: NavTabId) => {
    setActiveTabState(tab);
    try {
      window.localStorage.setItem('youtra_device_active_tab', tab);
    } catch {
      // Ignore storage access errors
    }
  };

  const handleSelectEpic = async (epic: SymbolEpic) => {
    setSelectedEpicState(epic);
    try {
      window.localStorage.setItem('youtra_device_selected_epic', epic);
    } catch {
      // Ignore storage access errors
    }
  };

  const handleSelectInstrumentForChart = async (epic: SymbolEpic) => {
    await handleSelectEpic(epic);
    await setActiveTab('terminal');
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
        if (typeof data.running === 'boolean') {
          setRunning(data.running);
        }
      }
      await fetchBotStatus();
    } catch (err) {
      console.warn(err);
      await fetchBotStatus();
    }
  };

  const handleToggleRun = async (newRunning: boolean) => {
    await handleToggleGlobalPause(!newRunning);
  };

  const handlePanicStop = async () => {
    setShowPanicModal(true);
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
      setRunning(false);
      // Preserve open positions in UI so operator can still perform risk-reducing closures during Emergency Stop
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
        if (typeof data.running === 'boolean') {
          setRunning(data.running);
        }
        const nowLeader = typeof data.workerLeaseIsLeader === 'boolean' ? data.workerLeaseIsLeader : workerLeaseIsLeader;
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

  const handleUpdateSymbolConfig = async (epic: SymbolEpic, config: Partial<SymbolStrategyConfig>) => {
    try {
      const res = await apiFetch('/api/bot/symbol-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ epic, config }),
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

  // Unified conflict-free MANUAL <-> AUTO slider handler:
  // Sliding to AUTO seamlessly clears Emergency Stop, authorizes running Cloud Run revision if mismatched,
  // clears Global Pause, and switches the instrument to AUTO in one step.
  // Sliding to MANUAL switches the instrument to MANUAL and clears Emergency Stop so manual orders execute immediately.
  const handleSwitchExecutionMode = async (epic: SymbolEpic, targetAuto: boolean) => {
    try {
      if (targetAuto) {
        if (emergencyStop) {
          const res = await apiFetch('/api/bot/resume-emergency', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ confirmed: true, reason: `Operator switched ${epic} to AUTO` }),
          });
          if (res.ok) {
            setEmergencyStop(false);
          }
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
          if (gpRes.ok) {
            setGlobalPaused(false);
            setRunning(true);
          }
        }
        await handleUpdateSymbolConfig(epic, { autoMode: true });
      } else {
        await handleUpdateSymbolConfig(epic, { autoMode: false });
        if (emergencyStop) {
          const res = await apiFetch('/api/bot/resume-emergency', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ confirmed: true, reason: `Operator switched ${epic} to MANUAL` }),
          });
          if (res.ok) {
            setEmergencyStop(false);
          }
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
        if (res.ok) {
          return data.brokerConfirmations || [];
        }
        // Surface exact backend/broker rejection reason instead of failing silently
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

  const handleClosePosition = async (id: string) => {
    try {
      const idempotencyKey = `close-${id}-${Date.now()}`;
      await apiFetch(`/api/bot/positions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ confirmed: true, riskReducing: true, idempotencyKey }),
      });
      fetchBotStatus();
    } catch (err) {
      console.error(err);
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

  const isChartWorkspace =
    activeTab === 'terminal' || activeTab === 'overview' || activeTab === 'instruments';

  return (
    <div className="h-terminal-viewport flex flex-col overflow-hidden theme-canvas">
      <OfflineIndicator />
      <Header
        running={running}
        globalPaused={globalPaused}
        emergencyStop={emergencyStop}
        autoTradingEnabled={autoTradingEnabled}
        workerEnabled={workerEnabled}
        workerLeaseIsLeader={workerLeaseIsLeader}
        workerLeaseDenialReason={workerLeaseDenialReason}
        authStatus={authStatus}
        lastAuthError={lastAuthError}
        onToggleRun={handleToggleRun}
        onToggleGlobalPause={handleToggleGlobalPause}
        onPanicStop={handlePanicStop}
        onResumeEmergency={handleResumeEmergency}
        onAuthorizeRevision={handleAuthorizeCurrentRevision}
        portfolios={portfolios}
        positions={positions}
        symbols={symbols}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onSelectSymbolForChart={handleSelectEpic}
        connectionDegraded={connectionDegraded}
        onOpenNativeApps={() => setShowNativeInstallerModal(true)}
        onLockSession={onLockSession}
        onOpenMobileMenu={() => setMobileSidebarOpen(true)}
      />

      <div className="flex-1 min-h-0 flex overflow-hidden">
        <Sidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          positionsCount={positions.length}
          portfoliosCount={portfolios.length}
          emergencyStop={emergencyStop}
          onPanicStop={handlePanicStop}
          onResumeEmergency={handleResumeEmergency}
          onOpenNativeApps={() => setShowNativeInstallerModal(true)}
          onLockSession={onLockSession}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
        />

        <main
          className={
            isChartWorkspace
              ? 'flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden p-1.5'
              : 'flex-1 min-w-0 min-h-0 overflow-y-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6'
          }
        >
        {isChartWorkspace && (
          <RenkoMonitor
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
            embedded={false}
          />
        )}

        {(activeTab === 'positions' || activeTab === 'orders' || activeTab === 'history') && (
          <PositionsOrdersHistory
            mode={activeTab}
            positions={positions}
            manualExternalPositions={manualExternalPositions}
            portfolioRiskSummary={portfolioRiskSummary}
            logs={logs}
            symbols={symbols}
            globalPaused={globalPaused}
            authStatus={authStatus}
            lastAuthError={lastAuthError}
            lastBrokerReconciliationAt={lastBrokerReconciliationAt}
            onClosePosition={handleClosePosition}
            onSelectInstrumentForChart={handleSelectInstrumentForChart}
          />
        )}

        {activeTab === 'members' && (
          <ConnectedMembersPage
            portfolios={portfolios}
            onRefresh={async () => {
              await fetchBotStatus();
              await onRefreshSetup();
            }}
          />
        )}

        {activeTab === 'portfolios' && (
          <PortfolioManager
            portfolios={portfolios}
            setupStatus={setupStatus}
            onRefreshStatus={onRefreshSetup}
            onSavePortfolio={handleSavePortfolio}
            onDeletePortfolio={handleDeletePortfolio}
            onRefresh={fetchBotStatus}
          />
        )}

        {activeTab === 'risk' && (
          <RiskEngine
            symbols={symbols}
            portfolios={portfolios}
            positions={positions}
            manualExternalPositions={manualExternalPositions}
            portfolioRiskSummary={portfolioRiskSummary}
            onDeployPackage={handleDeployPackage}
            onClosePosition={handleClosePosition}
            onSelectInstrumentForChart={handleSelectInstrumentForChart}
            onSwitchExecutionMode={handleSwitchExecutionMode}
            onUpdateSymbolConfig={handleUpdateSymbolConfig}
            onRefresh={fetchBotStatus}
          />
        )}

        {activeTab === 'settings' && <SettingsPanel />}
        </main>
      </div>

      {isMobileLayout && (
        <MobileBottomNav
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          positionsCount={positions.length}
          membersCount={portfolios.length}
        />
      )}

      {showPanicModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 dark:bg-black/80 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#0b0d11] border border-rose-300 dark:border-rose-500/50 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
              <div className="w-10 h-10 rounded-full bg-rose-100 dark:bg-rose-500/20 flex items-center justify-center shrink-0">
                <AlertOctagon className="w-6 h-6 text-rose-600 dark:text-rose-500" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">Trigger Emergency Kill Switch?</h3>
                <p className="text-xs text-gray-500 dark:text-slate-400">Immediate liquidation across all live portfolios</p>
              </div>
            </div>

            <p className="text-xs text-gray-700 dark:text-slate-300 leading-relaxed">Activating the Kill Switch will:</p>
            <ul className="text-xs text-gray-600 dark:text-slate-400 list-disc list-inside space-y-1">
              <li>
                Close all <strong className="text-rose-600 dark:text-rose-400">{positions.length} active 2-Lot deals</strong> at current market prices
              </li>
              <li>Cancel armed Breakout Stop and 50% Pullback Limit triggers</li>
              <li>
                Activate the <code className="text-gray-900 dark:text-white bg-gray-100 dark:bg-slate-800 px-1 rounded">STOP</code> lock, halting new entries
              </li>
            </ul>

            <div className="flex justify-end gap-3 pt-3 border-t border-gray-200 dark:border-[#1f242d]">
              <button
                type="button"
                onClick={() => setShowPanicModal(false)}
                className="px-3.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-300 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmPanicStop}
                className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-sm dark:shadow-md dark:shadow-rose-950/50"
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
  const [authChecked, setAuthChecked] = useState<boolean>(false);
  const [authenticated, setAuthenticated] = useState<boolean>(false);
  const [setupStatus, setSetupStatus] = useState<SetupStatusPayload | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadGateState = async (forceCheck: boolean = false) => {
    try {
      const statusUrl = forceCheck ? '/api/setup/status?force=1' : '/api/setup/status';
      const [setupRes, sessionRes] = await Promise.all([
        apiFetch(statusUrl, { headers: { Accept: 'application/json' } }),
        apiFetch('/api/auth/session', { headers: { Accept: 'application/json' } }),
      ]);
      if (setupRes.ok) {
        const sData: SetupStatusPayload = await setupRes.json();
        setSetupStatus(sData);
      }
      if (sessionRes.ok) {
        const data = await sessionRes.json();
        setAuthenticated(Boolean(data.authenticated));
      } else {
        setAuthenticated(false);
      }
    } catch {
      setAuthenticated(false);
    } finally {
      setAuthChecked(true);
    }
  };

  const refreshSetupStatus = async () => {
    try {
      const setupRes = await apiFetch('/api/setup/status', { headers: { Accept: 'application/json' } });
      if (setupRes.ok) {
        const sData: SetupStatusPayload = await setupRes.json();
        setSetupStatus(sData);
      }
    } catch {
      // Keep previous status if transient network error occurs
    }
  };

  useEffect(() => {
    loadGateState();
    const unsubscribe = onApiUnauthorized(() => {
      setAuthenticated(false);
      setAuthError('Your terminal session expired. Enter your unlock password to continue.');
      refreshSetupStatus();
    });
    return unsubscribe;
  }, []);

  const handleLockSession = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless
    } finally {
      setDeviceSessionToken(null);
      setAuthenticated(false);
      setAuthError(null);
      await refreshSetupStatus();
    }
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-white dark:bg-[#000000] text-gray-700 dark:text-slate-300 flex flex-col items-center justify-center p-4 gap-3">
        <img
          src="/app-icon.jpg"
          alt="Youtra Multi Portfolio Bot"
          className="w-12 h-12 rounded-xl border border-emerald-500/40 object-cover shadow-lg"
        />
        <div className="text-sm font-extrabold text-gray-900 dark:text-white tracking-tight">Youtra Multi Portfolio Bot</div>
        <div className="text-xs text-gray-500 dark:text-slate-400">Loading workspace &amp; checking security status...</div>
      </div>
    );
  }

  const isDevPreview =
    setupStatus?.hostingEnvironment?.stage === 'development_preview' ||
    setupStatus?.hostingEnvironment?.stage === 'local' ||
    (typeof window !== 'undefined' &&
      (window.location.hostname.includes('ais-dev-') ||
        window.location.hostname.includes('localhost') ||
        window.location.port === '3000'));

  const isDirectStandalone =
    setupStatus?.persistenceMode === 'local_direct' ||
    (setupStatus && !setupStatus.terminalLockedFailClosed && setupStatus.productionStorageReady && authenticated);

  // Only show FailClosedStorageScreen when explicitly running in legacy Firestore-locked mode
  if (
    !isDevPreview &&
    !isDirectStandalone &&
    (!setupStatus ||
      setupStatus.terminalLockedFailClosed ||
      !setupStatus.productionStorageReady)
  ) {
    return <FailClosedStorageScreen setupStatus={setupStatus} onRetryCheck={() => loadGateState(true)} />;
  }

  if (setupStatus?.needsSetup && !authenticated && !isDevPreview && !isDirectStandalone) {
    return (
      <FirstTimeSetupScreen
        setupStatus={setupStatus}
        onSetupSuccess={async () => {
          setAuthError(null);
          await loadGateState();
        }}
      />
    );
  }

  if (!authenticated && !isDevPreview && !isDirectStandalone) {
    return (
      <FriendlyUnlockScreen
        setupStatus={setupStatus}
        authError={authError}
        onUnlockSuccess={async () => {
          setAuthError(null);
          await loadGateState();
        }}
      />
    );
  }

  return (
    <TerminalWorkspace
      onLockSession={handleLockSession}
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

