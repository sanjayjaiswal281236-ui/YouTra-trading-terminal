import React, { useState } from 'react';
import { Download, Share, Smartphone, X, WifiOff } from 'lucide-react';
import { usePWAInstall, useOnlineStatus } from '../hooks/usePWAInstall';
import { useTheme } from '../context/ThemeContext';

interface PWAInstallButtonProps {
  compact?: boolean;
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false, className = '' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { isLight } = useTheme();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title="Add YouTra to your Mobile or Desktop Home Screen"
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg border font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'h-8 px-2.5 text-[11px]' : 'h-9 px-3 text-xs'
        } ${
          isLight
            ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-800'
            : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/35 text-emerald-300'
        } ${className}`}
      >
        {isInstallable ? <Download className="w-3.5 h-3.5 shrink-0" /> : <Smartphone className="w-3.5 h-3.5 shrink-0" />}
        <span>{isInstallable ? 'Install App' : isIOS ? 'Add to Home' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-2xl border border-gray-200 dark:border-[#1f242d] bg-white dark:bg-[#0b0d11] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <img
                  src="/pwa-192x192.png?v=3"
                  alt="YouTra Pro"
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-lg bg-[#04101f] object-cover"
                />
                <div>
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                    {isIOS ? 'Add YouTra Pro to iPhone / iPad' : 'Install YouTra Pro App'}
                  </h3>
                  <p className="text-[11px] text-gray-500 dark:text-slate-400">
                    Opens full-screen like a native mobile app
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 dark:text-slate-400 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-xs text-gray-700 dark:text-slate-300 space-y-2.5 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">1.</span>
                  <span>
                    Open this exact link in <strong>Safari</strong> on your iPhone or iPad.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">2.</span>
                  <span className="inline-flex items-center gap-1 flex-wrap">
                    Tap the <strong>Share</strong> button <Share className="w-3.5 h-3.5 inline text-blue-500" /> at the bottom of Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">3.</span>
                  <span>
                    Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="text-xs text-gray-700 dark:text-slate-300 space-y-2.5 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">1.</span>
                  <span>
                    In <strong>Chrome</strong> (Android or Desktop), open the browser menu (<strong>⋮</strong>) or click the install icon in the address bar.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">2.</span>
                  <span>
                    Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">3.</span>
                  <span>
                    When launched from your phone, YouTra automatically opens in <strong>Mobile App Mode</strong> (and you can switch between Mobile &amp; Desktop Mode anytime).
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline — Waiting for internet connection</span>
    </div>
  );
};
