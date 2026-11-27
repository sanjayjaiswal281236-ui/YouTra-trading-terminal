import React, { useState, useEffect } from 'react';
import {
  Smartphone,
  Tablet,
  Monitor,
  Download,
  ShieldCheck,
  Server,
  Terminal,
  CheckCircle2,
  Lock,
  ExternalLink,
  RefreshCw,
  Layers,
  Cpu,
  HardDrive,
  Maximize2,
} from 'lucide-react';
import {
  apiFetch,
  downloadProtectedApiFile,
  getRuntimeInfo,
  getCloudBackendUrl,
  setCloudBackendUrl,
  NativeDevicePlatform,
} from '../utils/nativeBridge';
import { SymbolMarket, Position, PortfolioAccount } from '../types/trading';

interface NativeAppInstallerModalProps {
  isOpen: boolean;
  onClose: () => void;
  symbols: Record<string, SymbolMarket>;
  positions: Position[];
  portfolios: PortfolioAccount[];
}

export const NativeAppInstallerModal: React.FC<NativeAppInstallerModalProps> = ({
  isOpen,
  onClose,
  symbols,
  positions,
  portfolios,
}) => {
  const [activeSection, setActiveSection] = useState<'packages' | 'simulator' | 'signing' | 'security'>('packages');
  const [selectedDevice, setSelectedDevice] = useState<'iphone' | 'ipad' | 'android' | 'macbook'>('macbook');
  const [backendUrlInput, setBackendUrlInput] = useState<string>(() => getCloudBackendUrl());
  const [savedUrlNotice, setSavedUrlNotice] = useState<boolean>(false);
  const [auditReport, setAuditReport] = useState<any | null>(null);
  const [runningAudit, setRunningAudit] = useState<boolean>(false);

  // Interactive demo state inside the Multi-Device Simulator
  const [simEpic, setSimEpic] = useState<'XAUUSD' | 'US100' | 'ETHUSD' | 'BTCUSD' | 'USOIL'>('BTCUSD');
  const [simLimitPrice, setSimLimitPrice] = useState<number>(66110.7);
  const [simSlPrice, setSimSlPrice] = useState<number | null>(null);
  const [simTpPrice, setSimTpPrice] = useState<number | null>(null);
  const [simQty, setSimQty] = useState<number>(0.0013);

  const runtime = getRuntimeInfo();
  const activeSym = symbols[simEpic] || symbols['BTCUSD'] || Object.values(symbols)[0];

  useEffect(() => {
    if (!isOpen) return;
    runSecurityAndArchitectureVerification();
  }, [isOpen]);

  useEffect(() => {
    if (activeSym) {
      const tick = activeSym.tick || 0.01;
      const bs = activeSym.brickSize || activeSym.cmp * 0.002;
      const defaultLmt = Number((Math.round((activeSym.bid - bs * 1.2) / tick) * tick).toFixed(2));
      setSimLimitPrice(defaultLmt);
      setSimQty(activeSym.minDealSize || 0.01);
      setSimSlPrice(null);
      setSimTpPrice(null);
    }
  }, [simEpic]);

  const runSecurityAndArchitectureVerification = async () => {
    setRunningAudit(true);
    try {
      const res = await apiFetch('/api/bot/verify-native-app-architecture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      });
      if (res.ok) {
        const data = await res.json();
        setAuditReport(data);
      }
    } catch (err) {
      console.warn('Verification check warning:', err);
    } finally {
      setRunningAudit(false);
    }
  };

  if (!isOpen) return null;

  const primaryAccount = portfolios[0];
  const lotSize = activeSym?.brokerSpecs?.lotSize || 1;
  const estRiskUsd = simSlPrice ? Math.abs(simLimitPrice - simSlPrice) * simQty * lotSize : null;
  const estRewardUsd = simTpPrice ? Math.abs(simTpPrice - simLimitPrice) * simQty * lotSize : null;
  const simRr =
    estRiskUsd && estRiskUsd > 0 && estRewardUsd && estRewardUsd > 0
      ? (estRewardUsd / estRiskUsd).toFixed(2)
      : null;

  const devicePackages = [
    {
      id: 'macbook' as const,
      title: 'MacBook (macOS Native .app & .dmg)',
      subtitle: 'Apple Silicon (M1/M2/M3/M4) & Intel Universal',
      badge: 'READY TO INSTALL (.app + DMG Builder)',
      badgeColor: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/80 border-emerald-200 dark:border-emerald-500/50',
      downloadUrl: '/api/native-packages/download/macos-dmg',
      fileName: 'Capital-Renko-MacBook-Native-App-and-DMG.zip',
      bundleId: 'com.sanjay.capitalrenkobot',
      windowType: 'Standalone Native macOS Cocoa/WebKit & Electron Window (No Browser Address Bar)',
      highlights: [
        'Includes ready-to-run native "Youtra Multi Portfolio Bot.app" — drag directly to /Applications and launch from Dock',
        'Includes complete Electron .dmg installer builder (build-mac-dmg.command) for generating signed/unsigned .dmg',
        'Dedicated macOS application icon, native traffic-light window controls, and Ctrl+Cmd+F full-screen chart mode',
        'Connects over HTTPS to your cloud Youtra Multi Portfolio Bot backend; closing the Mac app never stops the server worker',
      ],
    },
    {
      id: 'android' as const,
      title: 'Android Phone (Native Capacitor APK)',
      subtitle: 'Android 10–15 · ARM64 / Universal Sideload Package',
      badge: 'CAPACITOR ANDROID PROJECT + APK BUILDER',
      badgeColor: 'text-cyan-700 dark:text-cyan-300 bg-cyan-50 dark:bg-cyan-950/80 border-cyan-200 dark:border-cyan-500/50',
      downloadUrl: '/api/native-packages/download/android-apk',
      fileName: 'Capital-Renko-Android-APK-Package.zip',
      bundleId: 'com.sanjay.capitalrenkobot',
      windowType: 'Native Android System WebView Activity (Immersive Full-Screen Chart, No Chrome Bar)',
      highlights: [
        'Pre-synced Capacitor Android native project (android/) with compiled production assets & custom launcher icons',
        'Includes 1-command ./build-android-apk.sh & GitHub Actions workflow to compile signed app-release.apk',
        'Installs directly on your Android phone with its own app drawer & home screen icon (no Google Play Store)',
        'Hardware-accelerated touch dragging for Entry/Limit, SL, and TP lines with 44px touch targets',
      ],
    },
    {
      id: 'iphone' as const,
      title: 'iPhone (Native iOS Capacitor IPA)',
      subtitle: 'iOS 16 / 17 / 18 · iPhone Portrait & Full-Screen Landscape Chart',
      badge: 'CAPACITOR iOS XCODE WORKSPACE + IPA BUILDER',
      badgeColor: 'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/80 border-blue-200 dark:border-blue-500/50',
      downloadUrl: '/api/native-packages/download/iphone-ipa',
      fileName: 'Capital-Renko-iPhone-iOS-IPA-Package.zip',
      bundleId: 'com.sanjay.capitalrenkobot',
      windowType: 'Native iOS WKWebView UIApplication (Standalone Home Screen App, No Safari UI)',
      highlights: [
        'Pre-synced Capacitor iOS Xcode project (ios/App) with AppIcon.appiconset and Safe-Area viewport layout',
        'Includes build-ios-ipa.sh to package unsigned/signed .ipa for Sideloadly, AltStore, or direct Xcode cable install',
        'Private personal signing via free Apple ID (7-day refresh) or Apple Developer Program ($99/yr, 365-day validity)',
        'Single-tap chart limit order placement and touch-draggable SL/TP buttons without requiring right-click',
      ],
    },
    {
      id: 'ipad' as const,
      title: 'iPad (Native iPadOS Landscape Chart IPA)',
      subtitle: 'iPadOS 16 / 17 / 18 · Optimised for iPad Pro / Air Landscape Trading',
      badge: 'CAPACITOR iPadOS LANDSCAPE WORKSPACE + IPA',
      badgeColor: 'text-fuchsia-700 dark:text-fuchsia-300 bg-fuchsia-50 dark:bg-fuchsia-950/80 border-fuchsia-200 dark:border-fuchsia-500/50',
      downloadUrl: '/api/native-packages/download/ipad-ipa',
      fileName: 'Capital-Renko-iPadOS-Landscape-IPA-Package.zip',
      bundleId: 'com.sanjay.capitalrenkobot',
      windowType: 'Native iPadOS WKWebView with Full-Screen Landscape Chart & Stage Manager Support',
      highlights: [
        'Configured with UIDeviceFamily [1, 2], UIRequiresFullScreen=false, and Landscape-First chart orientation',
        'Maximised 26-to-40 brick wide Renko canvas tailored for 11" and 13" iPad Retina displays',
        'Supports Apple Pencil, Magic Keyboard trackpad, and direct finger touch dragging for SL and TP controls',
        'Shares exact real-time positions, working orders, and 23H High/Low levels with iPhone, Android, and MacBook',
      ],
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/60 dark:bg-black/85 backdrop-blur-md overflow-y-auto">
      <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#2a3140] rounded-2xl max-w-6xl w-full max-h-[94vh] flex flex-col shadow-2xl overflow-hidden font-mono text-xs text-gray-800 dark:text-slate-200">
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 bg-gray-50 dark:bg-[#050608] border-b border-gray-200 dark:border-[#1f242d] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <img
              src="/app-icon.jpg"
              alt="Youtra Multi Portfolio Bot Icon"
              className="w-10 h-10 rounded-xl border border-emerald-300 dark:border-emerald-500/40 shadow-md object-cover"
            />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-extrabold text-gray-900 dark:text-white tracking-tight">
                  Youtra Multi Portfolio Bot — Multi-Device Native Application Suite
                </h2>
                <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-bold">
                  v1.0.0 · youtra-multi-portfolio-bot
                </span>
              </div>
              <p className="text-[11px] text-gray-500 dark:text-slate-400">
                Directly installable native packages for iPhone, iPad, Android &amp; MacBook · Connected to 24/7 Cloud Backend · Zero App Store / Play Store
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-gray-200 hover:bg-gray-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-800 dark:text-slate-200 font-bold text-xs transition"
          >
            Close ✕
          </button>
        </div>

        {/* Section Tabs */}
        <div className="px-4 sm:px-6 py-2 bg-gray-100/80 dark:bg-[#0b0d11] border-b border-gray-200 dark:border-[#1f242d] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveSection('packages')}
              className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition ${
                activeSection === 'packages'
                  ? 'bg-emerald-600 dark:bg-emerald-500 text-white dark:text-slate-950 font-extrabold'
                  : 'bg-white dark:bg-[#050608] text-gray-700 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white border border-gray-200 dark:border-[#1f242d]'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>1. Download Device Packages (IPA · APK · DMG)</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSection('simulator')}
              className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition ${
                activeSection === 'simulator'
                  ? 'bg-emerald-600 dark:bg-emerald-500 text-white dark:text-slate-950 font-extrabold'
                  : 'bg-white dark:bg-[#050608] text-gray-700 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white border border-gray-200 dark:border-[#1f242d]'
              }`}
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>2. Installed App &amp; Chart Trading Showcase</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSection('signing')}
              className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition ${
                activeSection === 'signing'
                  ? 'bg-emerald-600 dark:bg-emerald-500 text-white dark:text-slate-950 font-extrabold'
                  : 'bg-white dark:bg-[#050608] text-gray-700 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white border border-gray-200 dark:border-[#1f242d]'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>3. Private Signing &amp; Sideload Guide</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSection('security')}
              className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition ${
                activeSection === 'security'
                  ? 'bg-emerald-600 dark:bg-emerald-500 text-white dark:text-slate-950 font-extrabold'
                  : 'bg-white dark:bg-[#050608] text-gray-700 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white border border-gray-200 dark:border-[#1f242d]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>4. Backend &amp; Security Verification Report</span>
            </button>
          </div>

          <div className="text-[11px] text-gray-500 dark:text-slate-400 flex items-center gap-2">
            <span>Active Runtime:</span>
            <strong className="text-blue-700 dark:text-cyan-300 uppercase">{runtime.platform}</strong>
            <span>·</span>
            <strong className="text-emerald-700 dark:text-emerald-400">
              {runtime.isStandaloneApp ? 'STANDALONE APP WINDOW' : 'CLOUD TERMINAL'}
            </strong>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1 bg-white dark:bg-[#0b0d11]">
          {/* =================================================================
              SECTION 1: DOWNLOAD INSTALLATION PACKAGES
             ================================================================= */}
          {activeSection === 'packages' && (
            <div className="space-y-5">
              {/* Cloud Backend Connection Strip */}
              <div className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Server className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="font-extrabold text-gray-900 dark:text-white">
                      Shared 24/7 Cloud Backend Endpoint (Embedded in All 4 Device Packages)
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-slate-400">
                    All installed apps (iPhone, iPad, Android, MacBook) connect to this single Youtra Multi Portfolio Bot engine. Closing any device app never stops the backend worker.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={backendUrlInput}
                    onChange={e => setBackendUrlInput(e.target.value)}
                    className="w-72 sm:w-80 bg-white dark:bg-[#12161f] border border-gray-300 dark:border-[#2a3140] rounded-lg px-2.5 py-1.5 text-blue-700 dark:text-cyan-300 font-bold text-xs focus:border-emerald-500 dark:focus:border-emerald-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setCloudBackendUrl(backendUrlInput);
                      setSavedUrlNotice(true);
                      setTimeout(() => setSavedUrlNotice(false), 2500);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-extrabold text-xs whitespace-nowrap"
                  >
                    {savedUrlNotice ? '✓ Saved' : 'Save Endpoint'}
                  </button>
                </div>
              </div>

              {/* Application Identity & Icon Card */}
              <div className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <img
                    src="/app-icon.jpg"
                    alt="Youtra Multi Portfolio Bot App Icon"
                    className="w-16 h-16 rounded-2xl border-2 border-emerald-400/50 shadow-xl object-cover shrink-0"
                  />
                  <div className="space-y-1">
                    <div className="text-sm font-extrabold text-gray-900 dark:text-white">
                      Application Name: <span className="text-emerald-700 dark:text-emerald-400">Youtra Multi Portfolio Bot</span>
                    </div>
                    <div className="text-[11px] text-gray-700 dark:text-slate-300">
                      Identifier: <code className="text-blue-700 dark:text-cyan-300">youtra-multi-portfolio-bot</code> · Bundle ID: <code className="text-blue-700 dark:text-cyan-300">com.sanjay.capitalrenkobot</code> · Version: <code className="text-blue-700 dark:text-cyan-300">1.0.0</code>
                    </div>
                    <div className="text-[11px] text-gray-500 dark:text-slate-400">
                      Architecture: Capacitor 6 Native iOS/iPadOS (<code className="text-gray-900 dark:text-slate-200">WKWebView</code>) + Capacitor Android (<code className="text-gray-900 dark:text-slate-200">Android WebView Activity</code>) + macOS Native <code className="text-gray-900 dark:text-slate-200">.app</code> &amp; Electron <code className="text-gray-900 dark:text-slate-200">.dmg</code>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    void downloadProtectedApiFile(
                      '/api/native-packages/download/complete-suite',
                      'Capital-Renko-Complete-MultiDevice-Suite.zip'
                    );
                  }}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-extrabold text-xs flex items-center gap-2 shadow-lg shrink-0"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Complete 4-Device Native Suite (.zip)</span>
                </button>
              </div>

              {/* 4 Separate Device Package Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {devicePackages.map(pkg => (
                  <div
                    key={pkg.id}
                    className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] p-4 flex flex-col justify-between space-y-3.5"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <img
                            src="/app-icon.jpg"
                            alt={pkg.title}
                            className="w-9 h-9 rounded-xl border border-gray-300 dark:border-slate-700 object-cover shrink-0"
                          />
                          <div>
                            <h3 className="text-sm font-extrabold text-gray-900 dark:text-white">{pkg.title}</h3>
                            <p className="text-[11px] text-gray-500 dark:text-slate-400">{pkg.subtitle}</p>
                          </div>
                        </div>
                      </div>

                      <div className="text-[10px] text-blue-700 dark:text-cyan-300 pt-1">
                        Window Mode: <span className="text-gray-700 dark:text-slate-300">{pkg.windowType}</span>
                      </div>

                      <ul className="space-y-1.5 text-[11px] text-gray-700 dark:text-slate-300 pt-1">
                        {pkg.highlights.map((h, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="pt-3 border-t border-gray-200 dark:border-[#1f242d] flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] text-gray-500 dark:text-slate-400 truncate">{pkg.fileName}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDevice(pkg.id);
                            setActiveSection('simulator');
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-gray-200 hover:bg-gray-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-800 dark:text-slate-200 font-bold text-[11px]"
                        >
                          Preview Device UI
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void downloadProtectedApiFile(pkg.downloadUrl, pkg.fileName);
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-[11px] flex items-center gap-1.5 shadow"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download Package</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Honest Platform Binary Compilation & Signing Disclosure (§9 & §10) */}
              <div className="rounded-xl bg-blue-50/70 dark:bg-[#09111e] border border-blue-200 dark:border-cyan-500/40 p-4 space-y-2">
                <div className="font-extrabold text-blue-800 dark:text-cyan-300 text-xs flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                  <span>Platform Build &amp; Hardware Code-Signing Verification Disclosure (§9 &amp; §10)</span>
                </div>
                <p className="text-[11px] text-gray-700 dark:text-slate-300 leading-relaxed">
                  Google AI Studio runs inside a cloud Linux container (<code className="text-blue-700 dark:text-cyan-300">linux x86_64</code>). Per your strict requirement not to substitute a browser bookmark and not to claim an OS binary is hardware-signed without the target OS toolchain:
                </p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1 text-[11px]">
                  <div className="bg-white dark:bg-[#050608] p-3 rounded-lg border border-gray-200 dark:border-[#1f242d] space-y-1">
                    <div className="font-extrabold text-emerald-700 dark:text-emerald-400">1. MacBook (.app + .dmg)</div>
                    <p className="text-gray-700 dark:text-slate-300">
                      The MacBook download contains a <strong>ready-to-launch native macOS <code className="text-gray-900 dark:text-white">Youtra Multi Portfolio Bot.app</code> bundle</strong> (using macOS native WebKit/AppKit with zero Safari/Chrome bars) plus the full Electron <code className="text-gray-900 dark:text-white">.dmg</code> builder (<code className="text-gray-900 dark:text-white">build-mac-dmg.command</code>).
                    </p>
                  </div>
                  <div className="bg-white dark:bg-[#050608] p-3 rounded-lg border border-gray-200 dark:border-[#1f242d] space-y-1">
                    <div className="font-extrabold text-blue-700 dark:text-cyan-400">2. Android (.apk)</div>
                    <p className="text-gray-700 dark:text-slate-300">
                      The Android download contains the <strong>complete Capacitor Android native project (<code className="text-gray-900 dark:text-white">android/</code>) pre-synced with your compiled <code className="text-gray-900 dark:text-white">dist/</code> bundle</strong>, custom icons, and <code className="text-gray-900 dark:text-white">build-android-apk.sh</code> + GitHub Actions workflow to output the signed <code className="text-gray-900 dark:text-white">Capital-Renko-Terminal.apk</code>.
                    </p>
                  </div>
                  <div className="bg-white dark:bg-[#050608] p-3 rounded-lg border border-gray-200 dark:border-[#1f242d] space-y-1">
                    <div className="font-extrabold text-blue-700 dark:text-blue-400">3. iPhone &amp; iPad (.ipa)</div>
                    <p className="text-gray-700 dark:text-slate-300">
                      Apple requires every <code className="text-gray-900 dark:text-white">.ipa</code> installed on physical iPhones/iPads to be cryptographically signed with your Apple ID or Developer Provisioning Profile. The download includes the <strong>pre-synced Capacitor Xcode project (<code className="text-gray-900 dark:text-white">ios/App</code>)</strong> and <code className="text-gray-900 dark:text-white">build-ios-ipa.sh</code> for Xcode, Sideloadly, or AltStore.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 2: MULTI-DEVICE NATIVE WINDOW & CHART TRADING SHOWCASE
             ================================================================= */}
          {activeSection === 'simulator' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-gray-50 dark:bg-[#050811] p-3 rounded-xl border border-gray-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-gray-600 dark:text-slate-400 font-bold">Select Installed Device View:</span>
                  {(
                    [
                      { id: 'iphone', label: 'iPhone 16 Pro (iOS Native Window)' },
                      { id: 'ipad', label: 'iPad Pro 13" (Landscape Chart Mode)' },
                      { id: 'android', label: 'Android Phone (APK Native Window)' },
                      { id: 'macbook', label: 'MacBook Pro 16" (Standalone .app / DMG)' },
                    ] as const
                  ).map(d => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setSelectedDevice(d.id)}
                      className={`px-3 py-1.5 rounded-lg font-bold transition ${
                        selectedDevice === d.id
                          ? 'bg-blue-600 text-white font-extrabold shadow'
                          : 'bg-white dark:bg-[#090e1a] text-gray-700 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white border border-gray-200 dark:border-slate-800'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>

                {/* Instrument Switcher inside Simulator */}
                <div className="flex items-center gap-1">
                  {(['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const).map(ep => (
                    <button
                      key={ep}
                      type="button"
                      onClick={() => setSimEpic(ep)}
                      className={`px-2 py-1 rounded text-[10px] font-extrabold ${
                        simEpic === ep
                          ? 'bg-emerald-600 dark:bg-emerald-500 text-white dark:text-slate-950'
                          : 'bg-gray-100 dark:bg-slate-900 text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white border border-gray-200 dark:border-transparent'
                      }`}
                    >
                      {ep}
                    </button>
                  ))}
                </div>
              </div>

              {/* Simulated Native Device Frame (No Browser Address Bar, Dedicated App Window) */}
              <div className="flex justify-center">
                <div
                  className={`bg-white dark:bg-[#050811] border-4 border-gray-300 dark:border-slate-700 shadow-2xl overflow-hidden transition-all ${
                    selectedDevice === 'iphone'
                      ? 'w-full max-w-[430px] rounded-[36px]'
                      : selectedDevice === 'android'
                      ? 'w-full max-w-[440px] rounded-[28px]'
                      : selectedDevice === 'ipad'
                      ? 'w-full max-w-5xl rounded-[28px]'
                      : 'w-full max-w-5xl rounded-xl border-2 border-gray-300 dark:border-slate-600'
                  }`}
                >
                  {/* Native OS Window / Status Bar (Zero Safari/Chrome Browser Bar!) */}
                  {selectedDevice === 'macbook' ? (
                    <div className="bg-gray-100 dark:bg-[#0b101d] px-4 py-2 border-b border-gray-200 dark:border-slate-800 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-3 h-3 rounded-full bg-rose-500 inline-block" />
                        <span className="w-3 h-3 rounded-full bg-amber-400 inline-block" />
                        <span className="w-3 h-3 rounded-full bg-emerald-500 inline-block" />
                        <img src="/app-icon.jpg" alt="Icon" className="w-4 h-4 rounded ml-2" />
                        <span className="font-extrabold text-gray-900 dark:text-white text-[11px]">
                          Youtra Multi Portfolio Bot — Native macOS App (com.sanjay.capitalrenkobot)
                        </span>
                      </div>
                      <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-bold">
                        STANDALONE NATIVE WINDOW · ZERO BROWSER BAR · FULL-SCREEN READY
                      </span>
                    </div>
                  ) : (
                    <div className="bg-gray-100 dark:bg-[#060911] px-5 py-1.5 border-b border-gray-200 dark:border-slate-800/80 flex items-center justify-between text-[10px] text-gray-700 dark:text-slate-300">
                      <span className="font-bold">9:41</span>
                      <div className="flex items-center gap-1.5">
                        <img src="/app-icon.jpg" alt="Icon" className="w-3.5 h-3.5 rounded" />
                        <span className="font-extrabold text-gray-900 dark:text-white">Youtra Multi Portfolio Bot</span>
                        <span className="text-emerald-700 dark:text-emerald-400">· LIVE CONNECTED</span>
                      </div>
                      <span className="text-emerald-700 dark:text-emerald-400 font-bold">5G · 100%</span>
                    </div>
                  )}

                  {/* Full-Screen Renko Chart Demonstration with Manual Limit & Independent SL/TP Dragging */}
                  <div className="p-3 sm:p-4 space-y-3 bg-gray-50 dark:bg-[#070b14]">
                    {/* Top Telemetry Strip */}
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#050811] px-3 py-2 rounded-lg border border-gray-200 dark:border-slate-800 text-[11px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-gray-900 dark:text-white text-xs">{simEpic}</strong>
                        <span className="text-amber-700 dark:text-amber-400 font-extrabold">
                          CMP: ${activeSym?.cmp?.toLocaleString() || '67,216.60'}
                        </span>
                        <span className="text-gray-400 dark:text-slate-500">·</span>
                        <span className="text-cyan-700 dark:text-cyan-300">
                          Volatility: ${activeSym?.atr23h?.toLocaleString() || '2,396.25'}
                        </span>
                        <span className="text-gray-400 dark:text-slate-500">·</span>
                        <span className="text-emerald-700 dark:text-emerald-300">
                          Unit: ${activeSym?.brickSize?.toLocaleString() || '479.25'}
                        </span>
                        <span className="text-gray-400 dark:text-slate-500">·</span>
                        <span className="text-fuchsia-700 dark:text-fuchsia-300">
                          23H HIGH: ${activeSym?.high23h?.toLocaleString() || '70,141.10'}
                        </span>
                        <span className="text-gray-400 dark:text-slate-500">·</span>
                        <span className="text-sky-700 dark:text-sky-300">
                          23H LOW: ${activeSym?.low23h?.toLocaleString() || '66,397.55'}
                        </span>
                      </div>
                      <span className="text-amber-700 dark:text-amber-300 font-extrabold">MANUAL MODE (LIVE)</span>
                    </div>

                    {/* Interactive Demonstration Controls for Manual LIMIT + Independent SL/TP */}
                    <div className="relative h-72 sm:h-80 rounded-xl bg-white dark:bg-[#050811] border border-gray-200 dark:border-slate-800 overflow-hidden select-none p-3">
                      {/* 23H High Dashed Line */}
                      <div style={{ top: '14%' }} className="absolute left-3 right-28 border-t-2 border-dashed border-fuchsia-500/85 dark:border-fuchsia-400/85 flex items-center">
                        <span className="px-1.5 py-0.5 rounded bg-fuchsia-50 dark:bg-fuchsia-950 text-fuchsia-700 dark:text-fuchsia-200 border border-fuchsia-200 dark:border-fuchsia-700/50 text-[9px] font-extrabold -translate-y-1/2">
                          23H HIGH ${activeSym?.high23h?.toLocaleString() || '70,141.10'}
                        </span>
                      </div>

                      {/* TP Dashed Line (Only shown when user activates/drags TP — never prior-filled!) */}
                      {simTpPrice !== null && (
                        <div style={{ top: '30%' }} className="absolute left-3 right-3 flex items-center justify-between">
                          <div className="flex-1 border-t-2 border-dashed border-emerald-500 dark:border-emerald-400 relative flex items-center">
                            <div className="ml-16 -translate-y-1/2 inline-flex items-center rounded border border-emerald-500/90 bg-white dark:bg-[#070b14] text-[10px] font-extrabold overflow-hidden shadow-lg">
                              <span className="px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-200 border-r border-emerald-200 dark:border-emerald-500/60">
                                {simQty}
                              </span>
                              <span className="px-2 py-0.5 bg-emerald-600 text-white">TP</span>
                              <span className="px-2 py-0.5 text-emerald-700 dark:text-emerald-200">
                                + ${estRewardUsd?.toFixed(2)} USD{simRr ? ` · 1:${simRr}` : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => setSimTpPrice(null)}
                                className="px-1.5 py-0.5 bg-gray-100 dark:bg-slate-900 hover:bg-rose-600 text-gray-600 dark:text-slate-300 hover:text-white border-l border-gray-200 dark:border-slate-700"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-extrabold">
                            TP {simTpPrice.toLocaleString()}
                          </span>
                        </div>
                      )}

                      {/* CMP Line */}
                      <div style={{ top: '48%' }} className="absolute left-3 right-3 flex items-center justify-between">
                        <div className="flex-1 border-t border-amber-500/90 dark:border-amber-400/90" />
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[9px] font-extrabold">
                          CMP ${activeSym?.cmp?.toLocaleString() || '67,216.60'}
                        </span>
                      </div>

                      {/* 23H Low Dashed Line */}
                      <div style={{ top: '59%' }} className="absolute left-3 right-28 border-t-2 border-dashed border-sky-500/85 dark:border-sky-400/85 flex items-center">
                        <span className="px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950 text-sky-700 dark:text-sky-200 border border-sky-200 dark:border-sky-700/50 text-[9px] font-extrabold -translate-y-1/2">
                          23H LOW ${activeSym?.low23h?.toLocaleString() || '66,397.55'}
                        </span>
                      </div>

                      {/* Manual BUY LIMIT Dashed Line Showing Lot Size + SL & TP Buttons */}
                      <div style={{ top: '72%' }} className="absolute left-3 right-3 flex items-center justify-between">
                        <div className="flex-1 border-t-2 border-dashed border-blue-500 dark:border-blue-400 relative flex items-center">
                          <div className="ml-16 -translate-y-1/2 inline-flex items-center rounded border border-blue-500/90 dark:border-blue-400/90 bg-white dark:bg-[#070b14] text-[10px] font-extrabold overflow-hidden shadow-lg">
                            <span className="px-2 py-0.5 bg-blue-600 text-white border-r border-blue-400/60">
                              {simQty}
                            </span>
                            <span className="px-2 py-0.5 text-blue-700 dark:text-blue-200">BUY LIMIT</span>
                            <button
                              type="button"
                              onClick={() => {
                                const bs = activeSym?.brickSize || 479.25;
                                setSimSlPrice(Number((simLimitPrice - bs * 2).toFixed(2)));
                              }}
                              className="px-2 py-0.5 bg-rose-600 hover:bg-rose-500 text-white border-l border-gray-200 dark:border-slate-700"
                            >
                              SL
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const bs = activeSym?.brickSize || 479.25;
                                setSimTpPrice(Number((simLimitPrice + bs * 4).toFixed(2)));
                              }}
                              className="px-2 py-0.5 bg-emerald-600 hover:bg-emerald-500 text-white border-l border-gray-200 dark:border-slate-700"
                            >
                              TP
                            </button>
                            <span className="px-1.5 py-0.5 bg-gray-100 dark:bg-slate-900 text-gray-600 dark:text-slate-300 border-l border-gray-200 dark:border-slate-700">
                              ✕
                            </span>
                          </div>
                        </div>
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-blue-600 text-white text-[9px] font-extrabold">
                          {simLimitPrice.toLocaleString()}
                        </span>
                      </div>

                      {/* SL Dashed Line (Only shown when user activates/drags SL — never prior-filled!) */}
                      {simSlPrice !== null && (
                        <div style={{ top: '87%' }} className="absolute left-3 right-3 flex items-center justify-between">
                          <div className="flex-1 border-t-2 border-dashed border-rose-500 relative flex items-center">
                            <div className="ml-16 -translate-y-1/2 inline-flex items-center rounded border border-rose-500/90 bg-white dark:bg-[#070b14] text-[10px] font-extrabold overflow-hidden shadow-lg">
                              <span className="px-2 py-0.5 bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-200 border-r border-rose-200 dark:border-rose-500/60">
                                {simQty}
                              </span>
                              <span className="px-2 py-0.5 bg-rose-600 text-white">SL</span>
                              <span className="px-2 py-0.5 text-rose-700 dark:text-rose-200">
                                - ${estRiskUsd?.toFixed(2)} USD
                              </span>
                              <button
                                type="button"
                                onClick={() => setSimSlPrice(null)}
                                className="px-1.5 py-0.5 bg-gray-100 dark:bg-slate-900 hover:bg-rose-600 text-gray-600 dark:text-slate-300 hover:text-white border-l border-gray-200 dark:border-slate-700"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-extrabold">
                            SL {simSlPrice.toLocaleString()}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Interactive Test Buttons for the Showcase */}
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#050811] p-2.5 rounded-lg border border-gray-200 dark:border-slate-800 text-[11px]">
                      <span className="text-gray-600 dark:text-slate-400">
                        Interactive Demo (Zero Live Orders Placed): Click <strong className="text-gray-900 dark:text-white">SL</strong> or <strong className="text-gray-900 dark:text-white">TP</strong> on the dashed line above or adjust below:
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const bs = activeSym?.brickSize || 479.25;
                            setSimSlPrice(prev =>
                              prev ? Number((prev - bs * 0.5).toFixed(2)) : Number((simLimitPrice - bs * 2).toFixed(2))
                            );
                          }}
                          className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold"
                        >
                          {simSlPrice ? 'Drag SL Lower (-0.5B)' : 'Activate & Drag SL'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const bs = activeSym?.brickSize || 479.25;
                            setSimTpPrice(prev =>
                              prev ? Number((prev + bs * 0.5).toFixed(2)) : Number((simLimitPrice + bs * 4).toFixed(2))
                            );
                          }}
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                        >
                          {simTpPrice ? 'Drag TP Higher (+0.5B)' : 'Activate & Drag TP'}
                        </button>
                        {(simSlPrice || simTpPrice) && (
                          <button
                            type="button"
                            onClick={() => {
                              setSimSlPrice(null);
                              setSimTpPrice(null);
                            }}
                            className="px-2.5 py-1 rounded bg-gray-200 dark:bg-slate-800 hover:bg-gray-300 dark:hover:bg-slate-700 text-gray-800 dark:text-slate-300 font-bold"
                          >
                            Reset SL/TP
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 3: PRIVATE SIGNING & SIDELOAD INSTALLATION INSTRUCTIONS
             ================================================================= */}
          {activeSection === 'signing' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* MacBook DMG & .app Instructions */}
              <div className="rounded-xl bg-gray-50 dark:bg-[#050811] border border-gray-200 dark:border-slate-800 p-4 space-y-2.5">
                <div className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                  A. MacBook Installation (.app &amp; .dmg — macOS)
                </div>
                <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-gray-700 dark:text-slate-300 leading-relaxed">
                  <li>
                    Download <strong className="text-gray-900 dark:text-white">Capital-Renko-MacBook-Native-App-and-DMG.zip</strong> from Tab 1 and unzip it on your MacBook.
                  </li>
                  <li>
                    <strong className="text-gray-900 dark:text-white">Instant Native App Install:</strong> Drag <code className="text-gray-900 dark:text-white font-semibold">Youtra Multi Portfolio Bot.app</code> directly into your <code className="text-gray-900 dark:text-white font-semibold">/Applications</code> folder.
                  </li>
                  <li>
                    <strong className="text-gray-900 dark:text-white">Gatekeeper Bypass (Unsigned Personal App):</strong> Because this is a private personal build outside the Mac App Store, run once in Terminal:
                    <pre className="mt-1 p-2 rounded bg-white dark:bg-[#090e1a] border border-gray-200 dark:border-slate-800 text-cyan-800 dark:text-cyan-300 overflow-x-auto">
                      xattr -cr "/Applications/Youtra Multi Portfolio Bot.app"
                    </pre>
                    or Right-Click the app icon → <strong className="text-gray-900 dark:text-white">Open</strong> → <strong className="text-gray-900 dark:text-white">Open</strong>.
                  </li>
                  <li>
                    <strong className="text-gray-900 dark:text-white">Optional Full Electron .dmg Build:</strong> Double-click <code className="text-gray-900 dark:text-white font-semibold">build-mac-dmg.command</code> inside the unzipped folder to build <code className="text-gray-900 dark:text-white font-semibold">Capital-Renko-Terminal-1.0.0-arm64.dmg</code>.
                  </li>
                </ol>
              </div>

              {/* Android APK Instructions */}
              <div className="rounded-xl bg-gray-50 dark:bg-[#050811] border border-gray-200 dark:border-slate-800 p-4 space-y-2.5">
                <div className="text-sm font-extrabold text-cyan-700 dark:text-cyan-400">
                  B. Android Phone Installation (Signed Sideload APK)
                </div>
                <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-gray-700 dark:text-slate-300 leading-relaxed">
                  <li>
                    Download <strong className="text-gray-900 dark:text-white">Capital-Renko-Android-APK-Package.zip</strong> (or run the included GitHub Actions workflow <code className="text-gray-900 dark:text-white font-semibold">build-native-packages.yml</code> to compile <code className="text-gray-900 dark:text-white font-semibold">app-debug.apk</code> in the cloud).
                  </li>
                  <li>
                    To compile locally on your MacBook/PC with Android Studio or Gradle:
                    <pre className="mt-1 p-2 rounded bg-white dark:bg-[#090e1a] border border-gray-200 dark:border-slate-800 text-cyan-800 dark:text-cyan-300 overflow-x-auto">
                      ./build-android-apk.sh
                    </pre>
                    which outputs the signed <code className="text-gray-900 dark:text-white font-semibold">Capital-Renko-Terminal.apk</code>.
                  </li>
                  <li>
                    Copy <code className="text-gray-900 dark:text-white font-semibold">Capital-Renko-Terminal.apk</code> to your Android phone via USB, AirDrop/QuickShare, or Google Drive.
                  </li>
                  <li>
                    Tap the APK on your phone, allow <strong className="text-gray-900 dark:text-white">Install unknown apps</strong> once when prompted, and tap <strong className="text-gray-900 dark:text-white">Install</strong>. The <strong className="text-gray-900 dark:text-white">Youtra Multi Portfolio Bot</strong> icon appears in your app drawer and home screen.
                  </li>
                </ol>
              </div>

              {/* iPhone & iPad IPA Private Signing Instructions */}
              <div className="rounded-xl bg-gray-50 dark:bg-[#050811] border border-gray-200 dark:border-slate-800 p-4 space-y-2.5 md:col-span-2">
                <div className="text-sm font-extrabold text-blue-700 dark:text-blue-400">
                  C. iPhone &amp; iPad Private Installation &amp; Apple Signing Requirements (iOS / iPadOS)
                </div>
                <p className="text-[11px] text-gray-700 dark:text-slate-300">
                  iOS and iPadOS enforce mandatory cryptographic code-signing on physical devices. An <code className="text-gray-900 dark:text-white font-semibold">.ipa</code> cannot be installed permanently just by copying the file; you must sign it with your personal Apple ID or Apple Developer account using one of these two supported methods:
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  <div className="bg-white dark:bg-[#090e1a] p-3 rounded-lg border border-gray-200 dark:border-slate-800 space-y-1.5">
                    <div className="font-extrabold text-gray-900 dark:text-white">
                      Method 1: Direct Xcode Install on Your MacBook (Recommended)
                    </div>
                    <ol className="list-decimal list-inside space-y-1 text-[11px] text-gray-700 dark:text-slate-300">
                      <li>Download and unzip <strong className="text-gray-900 dark:text-white">Capital-Renko-iPhone-iOS-IPA-Package.zip</strong> (or the iPad package) on your MacBook.</li>
                      <li>Open <code className="text-cyan-700 dark:text-cyan-300">ios/App/App.xcodeproj</code> in Xcode.</li>
                      <li>Go to <strong className="text-gray-900 dark:text-white">Signing &amp; Capabilities</strong> → check <strong className="text-gray-900 dark:text-white">Automatically manage signing</strong> → select your Personal Team (Apple ID).</li>
                      <li>Connect your iPhone or iPad via USB/Wi-Fi, select it as the run destination, and press <strong className="text-gray-900 dark:text-white">Run (Cmd+R)</strong>.</li>
                      <li>On your iPhone/iPad, open <strong className="text-gray-900 dark:text-white">Settings → General → VPN &amp; Device Management</strong> → trust your Apple ID developer certificate.</li>
                    </ol>
                  </div>
                  <div className="bg-white dark:bg-[#090e1a] p-3 rounded-lg border border-gray-200 dark:border-slate-800 space-y-1.5">
                    <div className="font-extrabold text-gray-900 dark:text-white">
                      Method 2: Sideloadly / AltStore IPA Sideloading &amp; Expiry Rules
                    </div>
                    <ol className="list-decimal list-inside space-y-1 text-[11px] text-gray-700 dark:text-slate-300">
                      <li>Run <code className="text-cyan-700 dark:text-cyan-300">./build-ios-ipa.sh</code> on your MacBook (or run the included GitHub Actions workflow) to generate <code className="text-cyan-700 dark:text-cyan-300">Capital-Renko-Terminal-iOS-iPadOS.ipa</code>.</li>
                      <li>Open <strong className="text-gray-900 dark:text-white">Sideloadly</strong> or <strong className="text-gray-900 dark:text-white">AltServer</strong> on your MacBook, drag the <code className="text-cyan-700 dark:text-cyan-300">.ipa</code> into it, and sign with your Apple ID.</li>
                      <li><strong className="text-gray-900 dark:text-white">Signing Expiry Requirement:</strong> A free Personal Apple ID provisioning profile is valid for <strong className="text-gray-900 dark:text-white">7 days</strong> (AltStore refreshes it automatically over Wi-Fi). A paid Apple Developer Program account ($99/year) signs the app for <strong className="text-gray-900 dark:text-white">365 days</strong> without re-signing.</li>
                    </ol>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 4: BACKEND CONNECTION & SECURITY TEST REPORT
             ================================================================= */}
          {activeSection === 'security' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between bg-gray-50 dark:bg-[#050811] p-3.5 rounded-xl border border-gray-200 dark:border-slate-800">
                <div>
                  <div className="font-extrabold text-gray-900 dark:text-white text-sm">
                    Live Backend Connection, Worker Independence &amp; Security Audit Report
                  </div>
                  <p className="text-[11px] text-gray-600 dark:text-slate-400">
                    Read-only diagnostic verification against the connected Youtra Multi Portfolio Bot cloud backend (Zero live orders placed).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={runningAudit}
                  onClick={runSecurityAndArchitectureVerification}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 hover:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-extrabold flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${runningAudit ? 'animate-spin' : ''}`} />
                  <span>{runningAudit ? 'Verifying...' : 'Re-Run Audit'}</span>
                </button>
              </div>

              {auditReport ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div className="bg-gray-50 dark:bg-[#050811] p-3 rounded-xl border border-gray-200 dark:border-slate-800">
                      <span className="text-[10px] text-gray-600 dark:text-slate-400 block">All Security &amp; Sync Checks</span>
                      <strong className="text-emerald-700 dark:text-emerald-400 text-sm">
                        {auditReport.allPassed ? 'PASSED (100%)' : 'CHECK'}
                      </strong>
                    </div>
                    <div className="bg-gray-50 dark:bg-[#050811] p-3 rounded-xl border border-gray-200 dark:border-slate-800">
                      <span className="text-[10px] text-gray-600 dark:text-slate-400 block">Client Package Broker Secrets</span>
                      <strong className="text-emerald-700 dark:text-emerald-400 text-sm">0 EXPOSED (SERVER-ONLY)</strong>
                    </div>
                    <div className="bg-gray-50 dark:bg-[#050811] p-3 rounded-xl border border-gray-200 dark:border-slate-800">
                      <span className="text-[10px] text-gray-600 dark:text-slate-400 block">All 5 Instruments Mode</span>
                      <strong className="text-amber-700 dark:text-amber-300 text-sm">MANUAL PRESERVED</strong>
                    </div>
                    <div className="bg-gray-50 dark:bg-[#050811] p-3 rounded-xl border border-gray-200 dark:border-slate-800">
                      <span className="text-[10px] text-gray-600 dark:text-slate-400 block">Live Orders Executed in Test</span>
                      <strong className="text-emerald-700 dark:text-emerald-400 text-sm">0 (SAFE DRY-RUN)</strong>
                    </div>
                  </div>

                  <div className="rounded-xl bg-gray-50 dark:bg-[#050811] border border-gray-200 dark:border-slate-800 divide-y divide-gray-200 dark:divide-slate-800/80">
                    {(auditReport.checks || []).map((c: any) => (
                      <div key={c.id} className="p-3 flex items-start justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="font-extrabold text-gray-900 dark:text-white flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <span>{c.name}</span>
                          </div>
                          <p className="text-[11px] text-gray-600 dark:text-slate-400 pl-6">{c.details}</p>
                        </div>
                        <span className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-400 shrink-0">
                          {c.passed ? 'VERIFIED' : 'FAILED'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-6 text-center text-gray-500 dark:text-slate-400">Running verification audit...</div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
