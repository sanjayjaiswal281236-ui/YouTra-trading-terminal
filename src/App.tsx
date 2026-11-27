/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { ThemeProvider, NavTabId } from './context/ThemeContext';
import { YouTraProHeader } from './components/YouTraProHeader';
import { YouTraBottomNav } from './components/YouTraBottomNav';
import { OfflineIndicator } from './components/PWAInstallButton';
import { TradeHub } from './components/TradeHub';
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
  SymbolStrategyConfig,
  ExternalManualPosition,
  ProtectionSettings,
  ProtectionStatusSnapshot,
} from './types/trading';
import { PublicAppUser, SubscriptionSettings } from './types/users';
import { AlertOctagon } from 'lucide-react';
import { NativeAppInstallerModal } from './components/NativeAppInstallerModal';
import { ProtectionSettingsModal } from './components/ProtectionSettingsModal';
import { AnimatedLogoIntro } from './components/AnimatedLogoIntro';
import { SetupStatusPayload } from './components/SetupAndStatusWizard';
import {
  apiFetch,
  setDeviceSessionToken,
  setUserAuthToken,
  onApiUnauthorized,
} from './utils/nativeBridge';
import { signOutFirebase } from './firebase';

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
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [protectionSettings, setProtectionSettings] = useState<ProtectionSettings | undefined>(undefined);
  const [protectionStatus, setProtectionStatus] = useState<ProtectionStatusSnapshot | null>(null);

  const isAdmin = currentUser.role === 'admin';
  const validTabs: NavTabId[] = isAdmin
    ? ['trade', 'chart', 'broker', 'profile', 'admin']
    : ['trade', 'chart', 'broker', 'profile'];

  const [activeTab, setActiveTabState] = useState<NavTabId>(() => {
    try {
      const saved = window.localStorage.getItem('youtra_pro_active_tab') as NavTabId | null;
      if (saved && validTabs.includes(saved)) {
        return saved;
      }
    } catch {
      // Ignore storage access errors
    }
    return 'trade';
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
  const [showProtectionModal, setShowProtectionModal] = useState<boolean>(false);
  const initialSyncDone = useRef<boolean>(false);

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
        setPortfolios(data.portfolios || []);
        setSymbols(data.symbols || {});
        setPositions(data.positions || []);
        setManualExternalPositions(data.manualExternalPositions || []);
        setLogs(data.logs || []);
        if (data.protectionSettings) setProtectionSettings(data.protectionSettings);
        if (data.protectionStatus) setProtectionStatus(data.protectionStatus);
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

  const handleSelectEpic = (epic: SymbolEpic) => {
    setSelectedEpicState(epic);
    try {
      window.localStorage.setItem('youtra_device_selected_epic', epic);
    } catch {
      // Ignore storage errors
    }
  };

  const handleSelectInstrumentForChart = (epic: SymbolEpic) => {
    handleSelectEpic(epic);
    setActiveTab('chart');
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

  const handleSaveProtectionSettings = async (
    next: Partial<ProtectionSettings>
  ): Promise<boolean> => {
    try {
      const res = await apiFetch('/api/bot/protection-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(next),
      });
      if (!res.ok) return false;
      const data = await res.json().catch(() => ({}));
      if (data.protectionSettings) setProtectionSettings(data.protectionSettings);
      if (data.protectionStatus) setProtectionStatus(data.protectionStatus);
      await fetchBotStatus();
      return true;
    } catch (err) {
      console.warn(err);
      return false;
    }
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
      if (isAdmin) {
        await handleSaveProtectionSettings({ weekendShieldEnabled: enabled });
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

  const isChartWorkspace = activeTab === 'chart';

  return (
    <div className="h-terminal-viewport flex flex-col overflow-hidden theme-canvas">
      <OfflineIndicator />

      <YouTraProHeader
        portfolios={portfolios}
        symbols={Object.values(symbols)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onLogoClick={() => setActiveTab('trade')}
        activeTab={activeTab}
        onInstrumentAdded={async (epic, openInChart) => {
          await fetchBotStatus();
          handleSelectEpic(epic);
          if (openInChart) {
            setActiveTab('chart');
          } else {
            setActiveTab('trade');
          }
        }}
        onOpenChartForEpic={epic => {
          handleSelectEpic(epic);
          setActiveTab('chart');
        }}
        onOpenWatchlistForEpic={epic => {
          handleSelectEpic(epic);
          setActiveTab('trade');
          setSearchQuery(epic);
        }}
        onOpenBrokerTab={() => setActiveTab('broker')}
        protectionSettings={protectionSettings}
        protectionStatus={protectionStatus}
        onOpenProtectionModal={() => setShowProtectionModal(true)}
        userTimerEnabled={currentUser.weekendTimerEnabled !== false}
        onToggleUserTimer={handleToggleUserTimer}
      />

      <main
        className={
          isChartWorkspace
            ? 'flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden max-w-5xl w-full mx-auto px-3.5 sm:px-5 py-2'
            : 'flex-1 min-w-0 min-h-0 overflow-y-auto'
        }
      >
        {activeTab === 'trade' && (
          <TradeHub
            currentUser={currentUser}
            symbols={symbols}
            portfolios={portfolios}
            positions={positions}
            manualExternalPositions={manualExternalPositions}
            logs={logs}
            searchQuery={searchQuery}
            onRefresh={fetchBotStatus}
            onSelectInstrumentForChart={handleSelectInstrumentForChart}
            onSwitchExecutionMode={async (epic, nextMode, brokerScope) => {
              await handleSwitchExecutionMode(epic, nextMode === 'AUTO', brokerScope);
              return { ok: true };
            }}
            onUpdateSymbolConfig={handleUpdateSymbolConfig}
            onDeployPackage={handleDeployPackage}
            onClosePosition={handleClosePosition}
            protectionSettings={protectionSettings}
          />
        )}

        {activeTab === 'chart' && (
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
            protectionSettings={protectionSettings}
            embedded={false}
          />
        )}

        {activeTab === 'broker' && (
          <PortfolioManager
            portfolios={portfolios}
            isAdmin={isAdmin}
            setupStatus={setupStatus}
            onRefreshStatus={onRefreshSetup}
            onSavePortfolio={handleSavePortfolio}
            onDeletePortfolio={handleDeletePortfolio}
            onRefresh={fetchBotStatus}
          />
        )}

        {activeTab === 'profile' && (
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
        )}

        {activeTab === 'admin' && isAdmin && (
          <AdminPanelPage portfolios={portfolios} onRefreshBot={fetchBotStatus} />
        )}
      </main>

      <YouTraBottomNav activeTab={activeTab} setActiveTab={setActiveTab} isAdmin={isAdmin} />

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

      <ProtectionSettingsModal
        isOpen={showProtectionModal}
        settings={protectionSettings}
        isAdmin={isAdmin}
        userTimerEnabled={currentUser.weekendTimerEnabled !== false}
        onToggleUserTimer={handleToggleUserTimer}
        onClose={() => setShowProtectionModal(false)}
        onSave={handleSaveProtectionSettings}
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

  const loadUserSession = async () => {
    try {
      const [meRes, setupRes] = await Promise.all([
        apiFetch('/api/users/me', { headers: { Accept: 'application/json' } }),
        apiFetch('/api/setup/status', { headers: { Accept: 'application/json' } }),
      ]);
      if (meRes.ok) {
        const meData = await meRes.json();
        setCurrentUser(meData.authenticated && meData.user ? meData.user : null);
        if (meData.adminEmail) setAdminEmail(meData.adminEmail);
        setAdminClaimRequired(Boolean(meData.adminClaimRequired));
        if (meData.settings) setSubscriptionSettings(meData.settings);
      } else {
        setCurrentUser(null);
      }
      if (setupRes.ok) {
        const sData: SetupStatusPayload = await setupRes.json();
        setSetupStatus(sData);
      }
    } catch {
      setCurrentUser(null);
    } finally {
      setChecked(true);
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
    loadUserSession();
    const unsubscribe = onApiUnauthorized(() => {
      setUserAuthToken(null);
      setCurrentUser(null);
    });
    return unsubscribe;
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
