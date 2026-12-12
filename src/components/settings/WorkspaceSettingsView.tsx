import React, { useState } from 'react';
import {
  Sun,
  Moon,
  User,
  Landmark,
  Shield,
  SlidersHorizontal,
  CreditCard,
  ChevronRight,
  ExternalLink,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { SymbolMarket, PortfolioAccount, SupportedBrokerType } from '../../types/trading';
import { PublicAppUser } from '../../types/users';
import { RiskManagementModal } from './RiskManagementModal';
import { StrategySettingsModal } from './StrategySettingsModal';

interface WorkspaceSettingsViewProps {
  currentUser: PublicAppUser | null;
  activeSymbol: SymbolMarket | null;
  portfolios: PortfolioAccount[];
  activeBroker: SupportedBrokerType;
  onOpenBrokerAccounts: () => void;
  onOpenUserProfile: () => void;
  onOpenSubscriptionModal?: () => void;
  onUpdateSymbolConfig: (epic: string, cfg: any) => Promise<any>;
}

export const WorkspaceSettingsView: React.FC<WorkspaceSettingsViewProps> = ({
  currentUser,
  activeSymbol,
  portfolios,
  activeBroker,
  onOpenBrokerAccounts,
  onOpenUserProfile,
  onOpenSubscriptionModal,
  onUpdateSymbolConfig,
}) => {
  const { theme, toggleTheme, isLight } = useTheme();
  const [showRiskModal, setShowRiskModal] = useState<boolean>(false);
  const [showStrategyModal, setShowStrategyModal] = useState<boolean>(false);

  const activePort = portfolios.find(p => p.connected && !p.manuallyDisconnected) || portfolios[0];

  return (
    <div className="flex-1 min-w-0 flex flex-col space-y-4 max-w-7xl w-full mx-auto pb-8">
      {/* 1. Header Kicker & Title */}
      <div className="shrink-0 pt-1">
        <div className="text-[10.5px] font-bold tracking-[0.14em] uppercase text-indigo-500 dark:text-[#818CF8] flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse" />
          PORTFOLIO WORKSPACE
        </div>
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Workspace settings
          </h1>
          <p className="text-xs text-slate-500 dark:text-[#8B93B2]">
            Manage appearance, accounts, risk and strategy.
          </p>
        </div>
      </div>

      {/* 2. Appearance Card */}
      <div className="rounded-2xl bg-white dark:bg-[#131726] border border-slate-200/90 dark:border-[#242B42] p-5 shadow-xs flex items-center justify-between">
        <div>
          <div className="text-xs font-semibold text-slate-400 dark:text-[#7A83A2] uppercase tracking-wider">
            Appearance
          </div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
            Choose light or dark mode for this device.
          </div>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#0D101B] border border-slate-200 dark:border-[#242B42] flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:text-white transition cursor-pointer"
        >
          {isLight ? (
            <>
              <Sun className="w-4 h-4 text-amber-500" />
              <span>Light Mode</span>
            </>
          ) : (
            <>
              <Moon className="w-4 h-4 text-indigo-400" />
              <span>Dark Mode</span>
            </>
          )}
        </button>
      </div>

      {/* 3. Settings Tiles Grid (2-column on desktop, 1-column on mobile) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {/* Tile 1: Account & Security */}
        <button
          type="button"
          onClick={onOpenUserProfile}
          className="p-4 rounded-2xl bg-white dark:bg-[#131726] border border-slate-200/90 dark:border-[#242B42] hover:border-indigo-500/50 transition flex items-center justify-between text-left group cursor-pointer shadow-xs"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-[#818CF8] shrink-0">
              <User className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-indigo-400 transition">
                Account & security
              </div>
              <div className="text-xs text-slate-500 dark:text-[#8B93B2] mt-0.5">
                Profile, app appearance and sign-in preview.
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 dark:text-[#6B7494] group-hover:text-white group-hover:translate-x-0.5 transition" />
        </button>

        {/* Tile 2: Broker Accounts */}
        <button
          type="button"
          onClick={onOpenBrokerAccounts}
          className="p-4 rounded-2xl bg-white dark:bg-[#131726] border border-slate-200/90 dark:border-[#242B42] hover:border-indigo-500/50 transition flex items-center justify-between text-left group cursor-pointer shadow-xs"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-[#818CF8] shrink-0">
              <Landmark className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-indigo-400 transition">
                Broker accounts
              </div>
              <div className="text-xs text-slate-500 dark:text-[#8B93B2] mt-0.5">
                Exness, Capital.com and Dhan India.
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 dark:text-[#6B7494] group-hover:text-white group-hover:translate-x-0.5 transition" />
        </button>

        {/* Tile 3: Risk Management */}
        <button
          type="button"
          onClick={() => setShowRiskModal(true)}
          className="p-4 rounded-2xl bg-white dark:bg-[#131726] border border-slate-200/90 dark:border-[#242B42] hover:border-indigo-500/50 transition flex items-center justify-between text-left group cursor-pointer shadow-xs"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-[#818CF8] shrink-0">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-indigo-400 transition">
                Risk management
              </div>
              <div className="text-xs text-slate-500 dark:text-[#8B93B2] mt-0.5">
                Margin allocation, stop loss and reward settings.
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 dark:text-[#6B7494] group-hover:text-white group-hover:translate-x-0.5 transition" />
        </button>

        {/* Tile 4: Strategy Settings */}
        <button
          type="button"
          onClick={() => setShowStrategyModal(true)}
          className="p-4 rounded-2xl bg-white dark:bg-[#131726] border border-slate-200/90 dark:border-[#242B42] hover:border-indigo-500/50 transition flex items-center justify-between text-left group cursor-pointer shadow-xs"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-[#818CF8] shrink-0">
              <SlidersHorizontal className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-indigo-400 transition">
                Strategy settings
              </div>
              <div className="text-xs text-slate-500 dark:text-[#8B93B2] mt-0.5">
                Renko, ATR, Supertrend and Hilega-Milega.
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 dark:text-[#6B7494] group-hover:text-white group-hover:translate-x-0.5 transition" />
        </button>

        {/* Tile 5: Subscription */}
        <button
          type="button"
          onClick={() => {
            if (onOpenSubscriptionModal) onOpenSubscriptionModal();
          }}
          className="p-4 rounded-2xl bg-white dark:bg-[#131726] border border-slate-200/90 dark:border-[#242B42] hover:border-indigo-500/50 transition flex items-center justify-between text-left group cursor-pointer shadow-xs"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-[#818CF8] shrink-0">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-indigo-400 transition">
                Subscription
              </div>
              <div className="text-xs text-slate-500 dark:text-[#8B93B2] mt-0.5">
                Access details and sample payment proof.
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 dark:text-[#6B7494] group-hover:text-white group-hover:translate-x-0.5 transition" />
        </button>
      </div>

      {/* Modals */}
      <RiskManagementModal
        isOpen={showRiskModal}
        onClose={() => setShowRiskModal(false)}
        activeSymbol={activeSymbol}
        onSaveConfig={onUpdateSymbolConfig}
        maxMarginAllocationUsd={activePort?.maxMarginAllocationUsd || 10000}
      />

      <StrategySettingsModal
        isOpen={showStrategyModal}
        onClose={() => setShowStrategyModal(false)}
        activeSymbol={activeSymbol}
        onSaveConfig={onUpdateSymbolConfig}
      />
    </div>
  );
};
