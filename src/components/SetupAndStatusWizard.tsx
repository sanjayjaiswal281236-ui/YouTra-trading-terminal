import React, { useState } from 'react';
import {
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Server,
  Clock,
  Cloud,
  Activity,
  ArrowRight,
  Loader2,
} from 'lucide-react';
import { apiFetch, getRuntimeInfo, setDeviceSessionToken } from '../utils/nativeBridge';

export interface SetupStatusPayload {
  needsSetup: boolean;
  productionStorageReady: boolean;
  terminalLockedFailClosed: boolean;
  persistenceMode: 'firestore' | 'local_direct' | 'ephemeral_preview_memory';
  firestoreAvailable: boolean;
  firestoreProjectId: string | null;
  firestoreDatabaseId: string | null;
  firestoreCredentialMode: 'service_account_json' | 'application_default_iam' | 'unconfigured';
  firestoreErrorCode: string | null;
  firestoreErrorMessage: string | null;
  cloudRunProjectId?: string | null;
  cloudRunProjectNumber?: string | null;
  runtimeServiceAccount?: string | null;
  sameGcpProject?: boolean;
  permissions?: {
    firestoreDatastoreUser: boolean;
    secretManagerSecretAccessor: boolean;
  };
  encryptionKeyConfigured: boolean;
  encryptionKeySource: 'secret_manager_env' | 'secret_manager_file' | 'secret_manager_api' | 'missing';
  encryptionKeyFormat?: 'hex_256bit' | 'base64_256bit' | 'utf8_sha256_256bit' | 'none';
  encryptionKeyErrorReason: string | null;
  decryptionErrorCode: string | null;
  passcodeConfigured: boolean;
  serverSecurityProtected: boolean;
  credentialConfiguration: 'complete' | 'incomplete';
  credentialSource: 'firestore_encrypted_vault' | 'environment' | 'not_configured' | 'locked_unavailable';
  brokerConnected: boolean;
  backendEngineRunning: boolean;
  manualTradingEnabled?: boolean;
  autoTradingEnabled?: boolean;
  workerEnabled?: boolean;
  globalPaused: boolean;
  emergencyStop?: boolean;
  durableTradingStateHydrated?: boolean;
  durableTradingStateHydrationError?: string | null;
  terminalLoginActive: boolean;
  terminalSessionExpiresAt: string | null;
  sessionTtlMinutes: number;
  lastSuccessfulBrokerConnectionAt: string | null;
  lastConnectionError: string | null;
  hostingEnvironment: {
    provider: 'google_cloud_run' | 'node_server';
    stage: 'development_preview' | 'production_shared' | 'local';
    revision: string | null;
    serviceName?: string | null;
    appUrl: string | null;
    envVarsPersistedInHost: boolean;
  };
  instrumentSummary: {
    total: number;
    manualCount: number;
    allManual: boolean;
  };
  workerLease?: {
    workerId: string;
    isLeader: boolean;
    fencingToken: number;
    expiresAtMs: number;
    currentLeader: string;
    timeRemainingMs: number;
  };
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Not connected yet';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return 'Not connected yet';
    return dt.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return 'Not connected yet';
  }
}

function formatRemainingTime(iso: string | null): string {
  if (!iso) return '';
  const ms = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(ms) || ms <= 0) return 'Expired';
  const totalMins = Math.max(1, Math.ceil(ms / 60000));
  if (totalMins >= 1440) {
    const days = Math.floor(totalMins / 1440);
    const hrs = Math.floor((totalMins % 1440) / 60);
    return hrs > 0 ? `${days}d ${hrs}h remaining` : `${days} day${days === 1 ? '' : 's'} remaining`;
  }
  if (totalMins >= 60) {
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return mins > 0 ? `${hrs}h ${mins}m remaining` : `${hrs} hr${hrs === 1 ? '' : 's'} remaining`;
  }
  return `${totalMins} min remaining`;
}

function formatSessionDurationMinutes(minutes: number | undefined): string {
  const mins = Number(minutes || 60);
  if (!Number.isFinite(mins) || mins <= 0) return '60 minutes';
  if (mins >= 1440 && mins % 1440 === 0) {
    const days = mins / 1440;
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  if (mins >= 60 && mins % 60 === 0) {
    const hrs = mins / 60;
    return `${hrs} hour${hrs === 1 ? '' : 's'}`;
  }
  return `${mins} minutes`;
}

function describeHostingStage(stage: SetupStatusPayload['hostingEnvironment']['stage']): string {
  if (stage === 'production_shared') return 'Published Production App';
  if (stage === 'development_preview') return 'Development Preview Environment';
  return 'Local Application Server';
}

function ApiKeyHelpGuide() {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d]">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between text-left text-xs font-semibold text-blue-700 hover:text-blue-800 dark:text-cyan-300 dark:hover:text-cyan-200 transition"
      >
        <span className="flex items-center gap-2">
          <HelpCircle className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0" />
          <span>Where do I find my Capital.com API key?</span>
        </span>
        {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </button>
      {open && (
        <div className="px-3.5 pb-3.5 pt-1 text-xs text-gray-700 dark:text-slate-300 space-y-2 border-t border-gray-200 dark:border-[#1f242d]">
          <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
            <li>Log in to your Capital.com account in your browser or mobile app.</li>
            <li>
              Go to <strong className="text-gray-900 dark:text-white">Settings</strong> and select{' '}
              <strong className="text-gray-900 dark:text-white">API integrations</strong>.
            </li>
            <li>
              Click <strong className="text-gray-900 dark:text-white">Generate new key</strong>, give it a clear label such as{' '}
              <em>Youtra Multi Portfolio Bot</em>, and copy the key shown on screen.
            </li>
            <li>
              Paste your login email, Capital.com password, and API key here. Your trading Account ID is detected
              automatically once signed in.
            </li>
          </ol>
          <p className="text-[11px] text-gray-500 dark:text-slate-400">
            Your login details and API key are encrypted with your Secret Manager key and saved in Firestore — never
            stored on container disk or sent back to your browser.
          </p>
        </div>
      )}
    </div>
  );
}

function ReadinessChecklistPanel({ setupStatus }: { setupStatus: SetupStatusPayload | null }) {
  const persistentOk = Boolean(setupStatus?.firestoreAvailable);
  const encryptionOk = Boolean(setupStatus?.encryptionKeyConfigured);
  const prodServerOk = Boolean(setupStatus?.hostingEnvironment.stage === 'production_shared');
  const loginOk = Boolean(
    setupStatus?.productionStorageReady && (setupStatus?.passcodeConfigured || setupStatus?.terminalLoginActive)
  );
  const brokerConnected = Boolean(setupStatus?.brokerConnected);

  const items: Array<{ label: string; stateText: string; ok: boolean }> = [
    {
      label: 'Persistent storage',
      stateText: persistentOk ? 'READY' : 'NOT READY',
      ok: persistentOk,
    },
    {
      label: 'Encryption security',
      stateText: encryptionOk ? 'READY' : 'NOT READY',
      ok: encryptionOk,
    },
    {
      label: 'Production server',
      stateText: prodServerOk ? 'READY' : 'NOT READY',
      ok: prodServerOk,
    },
    {
      label: 'Terminal login',
      stateText: loginOk ? 'READY' : 'NOT READY',
      ok: loginOk,
    },
    {
      label: 'Capital.com connection',
      stateText: brokerConnected ? 'CONNECTED' : 'NOT CONNECTED',
      ok: brokerConnected,
    },
  ];

  return (
    <div className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] divide-y divide-gray-200 dark:divide-[#1f242d]">
      {items.map(item => (
        <div key={item.label} className="px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs font-semibold text-gray-800 dark:text-slate-200">
            {item.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            )}
            <span>{item.label}</span>
          </div>
          <span
            className={`text-xs font-bold tracking-wide ${
              item.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'
            }`}
          >
            {item.stateText}
          </span>
        </div>
      ))}
    </div>
  );
}

interface FailClosedStorageScreenProps {
  setupStatus: SetupStatusPayload | null;
  onRetryCheck: () => Promise<void>;
}

export const FailClosedStorageScreen: React.FC<FailClosedStorageScreenProps> = ({
  setupStatus,
  onRetryCheck,
}) => {
  const [checking, setChecking] = useState(false);

  const handleRetry = async () => {
    setChecking(true);
    try {
      await onRetryCheck();
    } finally {
      setChecking(false);
    }
  };

  const fsOk = Boolean(setupStatus?.firestoreAvailable);
  const keyOk = Boolean(setupStatus?.encryptionKeyConfigured);
  const isPreview = setupStatus?.hostingEnvironment.stage !== 'production_shared';
  const firebaseProject = setupStatus?.firestoreProjectId || 'leafy-theorem-xf38q';
  const cloudRunProject = setupStatus?.cloudRunProjectId || 'your Cloud Run project';
  const runtimeSa = setupStatus?.runtimeServiceAccount || 'your Cloud Run runtime service account';

  let nextStepTitle = 'Waiting for readiness check';
  let nextStepInstruction: React.ReactNode = null;

  if (isPreview) {
    nextStepTitle = 'Current Step: Publish Your Production App';
    nextStepInstruction = (
      <p className="text-gray-700 dark:text-slate-200 leading-relaxed">
        Click <strong className="text-gray-900 dark:text-white">Publish</strong> in the top-right corner of Google AI Studio to deploy
        your production app, then open the published production URL (never enter Capital.com details in preview).
      </p>
    );
  } else if (!keyOk) {
    nextStepTitle = 'Current Step: Connect Your 256-Bit Secret Manager Key';
    nextStepInstruction = (
      <div className="space-y-2 text-gray-700 dark:text-slate-200 leading-relaxed">
        <p>
          Your Cloud Run service (<code className="text-blue-700 dark:text-cyan-300">{cloudRunProject}</code>) does not yet have a 256-bit
          AES-GCM key (<code className="text-emerald-700 dark:text-emerald-300">TERMINAL_ENCRYPTION_KEY</code> or{' '}
          <code className="text-emerald-700 dark:text-emerald-300">SECRET_MANAGER_SECRET_NAME</code>). Create{' '}
          <code className="text-emerald-700 dark:text-emerald-300">terminal-encryption-key</code> in Google Secret Manager (using{' '}
          <code className="text-emerald-700 dark:text-emerald-300">openssl rand -hex 32</code>) in a project where you have Secret Manager
          access, grant <strong className="text-gray-900 dark:text-slate-100">Secret Manager Secret Accessor</strong> to{' '}
          <code className="text-blue-700 dark:text-cyan-300">{runtimeSa}</code>, and attach it to Cloud Run.
        </p>
      </div>
    );
  } else if (!fsOk) {
    const fsErrCode = setupStatus?.firestoreErrorCode || '';
    const fsDbId = setupStatus?.firestoreDatabaseId || '(default)';
    if (fsErrCode === 'QUOTA_EXCEEDED') {
      const upgradeUrl = `https://console.firebase.google.com/project/${encodeURIComponent(firebaseProject)}/firestore/databases/${encodeURIComponent(fsDbId)}/data?openUpgradeDialog=true`;
      nextStepTitle = 'Current Step: Firestore Daily Free-Tier Quota Reached';
      nextStepInstruction = (
        <div className="space-y-2 text-gray-700 dark:text-slate-200 leading-relaxed">
          <p>
            Your Firebase project <code className="text-blue-700 dark:text-cyan-300">{firebaseProject}</code> has
            reached its daily free-tier Firestore read/write limit (not an IAM permission issue). Your{' '}
            <code className="text-blue-700 dark:text-cyan-300">{runtimeSa}</code> permissions are fine.
          </p>
          <p>
            Free-tier quota resets automatically each day (midnight Pacific Time). For uninterrupted 24/7 AUTO trading,
            upgrade the project to Firebase Blaze (pay-as-you-go) in the{' '}
            <a
              href={upgradeUrl}
              target="_blank"
              rel="noreferrer"
              className="text-blue-700 dark:text-cyan-300 underline font-semibold"
            >
              Firebase Console Firestore Database
            </a>
            , then click <strong className="text-gray-900 dark:text-white">Re-Check Readiness</strong>.
          </p>
        </div>
      );
    } else if (fsErrCode === 'PERMISSION_DENIED' || fsErrCode === 'UNAUTHENTICATED') {
      nextStepTitle = 'Current Step: Grant Firestore Database Access';
      nextStepInstruction = (
        <p className="text-gray-700 dark:text-slate-200 leading-relaxed">
          In Google Cloud Console → <strong className="text-gray-900 dark:text-white">IAM &amp; Admin → IAM</strong> for Firebase project{' '}
          <code className="text-blue-700 dark:text-cyan-300">{firebaseProject}</code>, click <strong className="text-gray-900 dark:text-white">Grant Access</strong>,
          paste <code className="text-blue-700 dark:text-cyan-300">{runtimeSa}</code>, and assign the{' '}
          <strong className="text-gray-900 dark:text-white">Cloud Datastore User</strong> role.
        </p>
      );
    } else if (fsErrCode === 'DATABASE_NOT_FOUND') {
      nextStepTitle = 'Current Step: Verify Firestore Database ID';
      nextStepInstruction = (
        <p className="text-gray-700 dark:text-slate-200 leading-relaxed">
          Firestore database <code className="text-blue-700 dark:text-cyan-300">{fsDbId}</code> was not found in project{' '}
          <code className="text-blue-700 dark:text-cyan-300">{firebaseProject}</code>. Confirm the database exists in
          Firebase Console, then click <strong className="text-gray-900 dark:text-white">Re-Check Readiness</strong>.
        </p>
      );
    } else {
      nextStepTitle = 'Current Step: Waiting for Firestore Connection';
      nextStepInstruction = (
        <p className="text-gray-700 dark:text-slate-200 leading-relaxed">
          Firestore returned a temporary connectivity error (
          <code className="text-amber-700 dark:text-amber-300">{fsErrCode || 'FIRESTORE_UNAVAILABLE'}</code>:{' '}
          {setupStatus?.firestoreErrorMessage || 'Unable to reach persistent Firestore storage right now.'}). Wait a few
          seconds and click <strong className="text-gray-900 dark:text-white">Re-Check Readiness</strong>.
        </p>
      );
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-[#000000] text-gray-900 dark:text-slate-100 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#0b0d11] border border-amber-300 dark:border-amber-500/40 p-6 sm:p-8 shadow-xl dark:shadow-2xl space-y-5">
        <div className="flex items-start gap-3.5">
          <img
            src="/app-icon.jpg"
            alt="Youtra Multi Portfolio Bot"
            className="w-12 h-12 rounded-xl border border-amber-300 dark:border-amber-500/40 object-cover shrink-0"
          />
          <div>
            <h1 className="text-lg font-extrabold text-gray-900 dark:text-white tracking-tight">
              Youtra Multi Portfolio Bot · Security Readiness
            </h1>
            <p className="text-xs text-gray-600 dark:text-slate-300 mt-1 leading-relaxed">
              Your terminal stays safely locked until your cloud security checks are ready — you will not be asked for
              your Capital.com login before then.
            </p>
          </div>
        </div>

        <ReadinessChecklistPanel setupStatus={setupStatus} />

        {/* Single Next Action Only */}
        <div className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] p-4 space-y-2 text-xs">
          <div className="font-bold text-gray-900 dark:text-white">{nextStepTitle}</div>
          {nextStepInstruction}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-gray-200 dark:border-[#1f242d]">
          <div className="text-[11px] text-gray-500 dark:text-slate-400">
            All 5 instruments remain MANUAL · Existing positions untouched
          </div>
          <button
            type="button"
            onClick={handleRetry}
            disabled={checking}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-50 text-white dark:text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2 transition shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Checking Readiness...' : 'Re-Check Readiness'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface FirstTimeSetupScreenProps {
  setupStatus: SetupStatusPayload | null;
  onSetupSuccess: () => Promise<void>;
}

export const FirstTimeSetupScreen: React.FC<FirstTimeSetupScreenProps> = ({
  setupStatus,
  onSetupSuccess,
}) => {
  const [showCredentialsStep, setShowCredentialsStep] = useState(false);
  const [terminalPassword, setTerminalPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showTerminalPassword, setShowTerminalPassword] = useState(false);

  const [identifier, setIdentifier] = useState('');
  const [brokerPassword, setBrokerPassword] = useState('');
  const [showBrokerPassword, setShowBrokerPassword] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const submitSetup = async (connectBroker: boolean) => {
    setErrorMessage(null);
    if (!terminalPassword || terminalPassword.length < 6) {
      setErrorMessage('Choose an unlock password of at least 6 characters.');
      return;
    }
    if (terminalPassword !== confirmPassword) {
      setErrorMessage('The two unlock passwords do not match.');
      return;
    }
    if (connectBroker && (!identifier.trim() || !brokerPassword || !apiKey.trim())) {
      setErrorMessage(
        'Enter your Capital.com email/login ID, password, and API key — or choose "Secure Terminal First" below.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const runtime = getRuntimeInfo();
      const res = await apiFetch('/api/setup/complete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Client-Device-Id': runtime.deviceId,
          'X-Client-Platform': runtime.platform,
        },
        body: JSON.stringify({
          terminalPassword,
          identifier: identifier.trim(),
          password: brokerPassword,
          apiKey: apiKey.trim(),
          connectBroker,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.sessionToken) {
        setErrorMessage(data.message || data.error || 'Could not complete setup. Please verify your entries.');
        return;
      }

      setDeviceSessionToken(data.sessionToken);
      setTerminalPassword('');
      setConfirmPassword('');
      setBrokerPassword('');
      setApiKey('');
      await onSetupSuccess();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to reach the terminal server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const stageLabel = setupStatus
    ? describeHostingStage(setupStatus.hostingEnvironment.stage)
    : 'Application Server';

  if (!showCredentialsStep) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-[#000000] text-gray-900 dark:text-slate-100 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#0b0d11] border border-emerald-300 dark:border-emerald-500/40 p-6 sm:p-8 shadow-xl dark:shadow-2xl space-y-6">
          <div className="flex items-start gap-3.5">
            <img
              src="/app-icon.jpg"
              alt="Youtra Multi Portfolio Bot"
              className="w-12 h-12 rounded-xl border border-emerald-300 dark:border-emerald-500/40 object-cover shrink-0"
            />
            <div>
              <h1 className="text-lg font-extrabold text-gray-900 dark:text-white tracking-tight">
                Youtra Multi Portfolio Bot · Readiness Check
              </h1>
              <p className="text-xs text-gray-600 dark:text-slate-300 mt-1 leading-relaxed">
                Persistent storage and encryption security are ready. Connect your Capital.com account and set your
                personal unlock password to begin.
              </p>
            </div>
          </div>

          <ReadinessChecklistPanel setupStatus={setupStatus} />

          <button
            type="button"
            onClick={() => setShowCredentialsStep(true)}
            className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 transition shadow-lg"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>CONNECT MY CAPITAL.COM ACCOUNT</span>
          </button>

          <div className="pt-2 border-t border-gray-200 dark:border-[#1f242d] flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500 dark:text-slate-400">
            <span>{stageLabel}</span>
            <span>All 5 instruments remain MANUAL</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-[#000000] text-gray-900 dark:text-slate-100 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] p-6 sm:p-8 shadow-xl dark:shadow-2xl space-y-6">
        <div className="flex items-start gap-3.5">
          <img
            src="/app-icon.jpg"
            alt="Youtra Multi Portfolio Bot"
            className="w-12 h-12 rounded-xl border border-emerald-300 dark:border-emerald-500/40 object-cover shrink-0"
          />
          <div>
            <h1 className="text-lg font-extrabold text-gray-900 dark:text-white tracking-tight">
              Connect Your Capital.com Account
            </h1>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-1 leading-relaxed">
              Enter your Capital.com login details and choose your personal terminal unlock password (60-minute session
              lock). Your Account ID is retrieved automatically.
            </p>
          </div>
        </div>

        {/* Step 1: Unlock Password */}
        <div className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-2">
              <Lock className="w-3.5 h-3.5" />
              <span>Step 1 · Create Your Terminal Unlock Password</span>
            </h2>
            <span className="text-[11px] text-gray-500 dark:text-slate-400">Auto-locks after 60m</span>
          </div>
          <p className="text-xs text-gray-500 dark:text-slate-400 leading-relaxed">
            Pick a personal password you will use to open your trading screen. No manual security keys needed.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="setup-terminal-password"
                className="block text-[11px] font-semibold text-gray-700 dark:text-slate-300 mb-1"
              >
                Unlock Password (min. 6 characters)
              </label>
              <div className="relative">
                <input
                  id="setup-terminal-password"
                  type={showTerminalPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={terminalPassword}
                  onChange={e => setTerminalPassword(e.target.value)}
                  placeholder="Create password"
                  className="w-full rounded-xl bg-white dark:bg-[#12161f] border border-gray-300 dark:border-[#2a3140] focus:border-emerald-500 dark:focus:border-emerald-400 focus:outline-none px-3 py-2 pr-9 text-sm text-gray-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowTerminalPassword(!showTerminalPassword)}
                  aria-label={showTerminalPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:text-slate-400 dark:hover:text-white"
                >
                  {showTerminalPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="setup-confirm-password"
                className="block text-[11px] font-semibold text-gray-700 dark:text-slate-300 mb-1"
              >
                Confirm Unlock Password
              </label>
              <input
                id="setup-confirm-password"
                type={showTerminalPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full rounded-xl bg-white dark:bg-[#12161f] border border-gray-300 dark:border-[#2a3140] focus:border-emerald-500 dark:focus:border-emerald-400 focus:outline-none px-3 py-2 text-sm text-gray-900 dark:text-white"
              />
            </div>
          </div>
        </div>

        {/* Step 2: Capital.com Login */}
        <div className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-cyan-400 flex items-center gap-2">
              <KeyRound className="w-3.5 h-3.5" />
              <span>Step 2 · Connect Your Capital.com Account</span>
            </h2>
            <span className="text-[11px] text-gray-500 dark:text-slate-400">Account ID auto-detected</span>
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="setup-cap-id" className="block text-[11px] font-semibold text-gray-700 dark:text-slate-300 mb-1">
                Capital.com Email or Login ID
              </label>
              <input
                id="setup-cap-id"
                type="text"
                autoComplete="username"
                value={identifier}
                onChange={e => setIdentifier(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl bg-white dark:bg-[#12161f] border border-gray-300 dark:border-[#2a3140] focus:border-emerald-500 dark:focus:border-emerald-400 focus:outline-none px-3 py-2 text-sm text-gray-900 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="setup-cap-pw" className="block text-[11px] font-semibold text-gray-700 dark:text-slate-300 mb-1">
                  Capital.com Password
                </label>
                <div className="relative">
                  <input
                    id="setup-cap-pw"
                    type={showBrokerPassword ? 'text' : 'password'}
                    autoComplete="off"
                    value={brokerPassword}
                    onChange={e => setBrokerPassword(e.target.value)}
                    placeholder="Account password"
                    className="w-full rounded-xl bg-white dark:bg-[#12161f] border border-gray-300 dark:border-[#2a3140] focus:border-emerald-500 dark:focus:border-emerald-400 focus:outline-none px-3 py-2 pr-9 text-sm text-gray-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowBrokerPassword(!showBrokerPassword)}
                    aria-label={showBrokerPassword ? 'Hide Capital.com password' : 'Show Capital.com password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:text-slate-400 dark:hover:text-white"
                  >
                    {showBrokerPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="setup-cap-key" className="block text-[11px] font-semibold text-gray-700 dark:text-slate-300 mb-1">
                  Capital.com API Key
                </label>
                <div className="relative">
                  <input
                    id="setup-cap-key"
                    type={showApiKey ? 'text' : 'password'}
                    autoComplete="off"
                    value={apiKey}
                    onChange={e => setApiKey(e.target.value)}
                    placeholder="Paste generated API key"
                    className="w-full rounded-xl bg-white dark:bg-[#12161f] border border-gray-300 dark:border-[#2a3140] focus:border-emerald-500 dark:focus:border-emerald-400 focus:outline-none px-3 py-2 pr-9 text-sm text-gray-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey(!showApiKey)}
                    aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:text-slate-400 dark:hover:text-white"
                  >
                    {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <ApiKeyHelpGuide />
          </div>
        </div>

        {errorMessage && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-500/50 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={submitting}
            onClick={() => submitSetup(true)}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-50 text-white dark:text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 transition shadow-lg"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Connecting &amp; Securing Terminal...</span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" />
                <span>Connect Capital.com &amp; Open Terminal</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={submitting}
            onClick={() => submitSetup(false)}
            className="w-full py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-[#12161f] dark:hover:bg-slate-800 border border-gray-300 dark:border-[#2a3140] text-gray-700 dark:text-slate-300 font-semibold text-xs flex items-center justify-center gap-1.5 transition"
          >
            <span>Secure Terminal First, Connect Broker Later</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="pt-2 border-t border-gray-200 dark:border-[#1f242d] flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <Cloud className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400" />
            <span>{stageLabel}</span>
          </span>
          <span>All 5 instruments start safely in MANUAL mode</span>
        </div>
      </div>
    </div>
  );
};

interface FriendlyUnlockScreenProps {
  setupStatus: SetupStatusPayload | null;
  authError: string | null;
  onUnlockSuccess: () => Promise<void>;
}

export const FriendlyUnlockScreen: React.FC<FriendlyUnlockScreenProps> = ({
  setupStatus,
  authError: initialError,
  onUnlockSuccess,
}) => {
  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcode.trim()) {
      setErrorMessage('Please enter your terminal unlock password.');
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const runtime = getRuntimeInfo();
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          passcode: passcode.trim(),
          deviceId: runtime.deviceId,
          platform: runtime.platform,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success && data.sessionToken) {
        setDeviceSessionToken(data.sessionToken);
        setPasscode('');
        await onUnlockSuccess();
      } else {
        setErrorMessage(data.error || 'Incorrect unlock password. Please try again.');
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to reach the terminal server.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeError = errorMessage || initialError;

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-[#000000] text-gray-900 dark:text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] p-6 shadow-xl dark:shadow-2xl space-y-5">
        <div className="flex items-center gap-3">
          <img
            src="/app-icon.jpg"
            alt="Youtra Multi Portfolio Bot"
            className="w-11 h-11 rounded-xl border border-emerald-300 dark:border-emerald-500/40 object-cover shrink-0"
          />
          <div>
            <h1 className="text-base font-extrabold text-gray-900 dark:text-white tracking-tight">
              Youtra Multi Portfolio Bot
            </h1>
            <p className="text-xs text-gray-500 dark:text-slate-400">
              Enter your unlock password to open your trading workspace
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] p-3 text-xs text-gray-700 dark:text-slate-300 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-gray-500 dark:text-slate-400">Server Security</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Protected</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-gray-500 dark:text-slate-400">Capital.com Account</span>
            <span className={setupStatus?.brokerConnected ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-amber-700 dark:text-amber-300 font-semibold'}>
              {setupStatus?.brokerConnected
                ? 'Connected'
                : setupStatus?.credentialConfiguration === 'complete'
                ? 'Saved (Ready to verify)'
                : 'Not connected yet'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-gray-500 dark:text-slate-400">Session Duration</span>
            <span className="text-gray-800 dark:text-slate-200">{formatSessionDurationMinutes(setupStatus?.sessionTtlMinutes)}</span>
          </div>
        </div>

        <form onSubmit={handleUnlock} className="space-y-3.5">
          <div>
            <label
              htmlFor="friendly-unlock-password"
              className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5"
            >
              Terminal Unlock Password
            </label>
            <div className="relative">
              <input
                id="friendly-unlock-password"
                type={showPasscode ? 'text' : 'password'}
                autoComplete="current-password"
                value={passcode}
                onChange={e => setPasscode(e.target.value)}
                placeholder="Enter your unlock password"
                className="w-full rounded-xl bg-gray-50 dark:bg-[#12161f] border border-gray-300 dark:border-[#2a3140] focus:border-emerald-500 dark:focus:border-emerald-400 focus:outline-none px-3.5 py-2.5 pr-10 text-sm text-gray-900 dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowPasscode(!showPasscode)}
                aria-label={showPasscode ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:text-slate-400 dark:hover:text-white"
              >
                {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {activeError && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-500/50 px-3 py-2 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span>{activeError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-50 text-white dark:text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2 transition shadow-lg"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>{submitting ? 'Unlocking...' : 'Unlock Trading Terminal'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};

interface ConnectionStatusDashboardProps {
  setupStatus: SetupStatusPayload | null;
  onRefreshStatus: () => Promise<void> | void;
  onAccountUpdated?: (summary: {
    currentAccountId?: string;
    accounts?: any[];
    hedgingMode?: boolean;
    equity?: number;
    availableMargin?: number;
    currency?: string;
  }) => void;
}

export const ConnectionStatusDashboard: React.FC<ConnectionStatusDashboardProps> = ({
  setupStatus,
  onRefreshStatus,
  onAccountUpdated,
}) => {
  const [showCredForm, setShowCredForm] = useState(
    Boolean(setupStatus && setupStatus.credentialConfiguration === 'incomplete')
  );
  const [showPasscodeForm, setShowPasscodeForm] = useState(false);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);

  const [newPasscode, setNewPasscode] = useState('');
  const [confirmNewPasscode, setConfirmNewPasscode] = useState('');
  const [showNewPasscode, setShowNewPasscode] = useState(false);

  const [savingBroker, setSavingBroker] = useState(false);
  const [retestingBroker, setRetestingBroker] = useState(false);
  const [savingPasscode, setSavingPasscode] = useState(false);
  const [accountsList, setAccountsList] = useState<any[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const handleSaveBrokerCreds = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!identifier.trim() || !password || !apiKey.trim()) {
      setFeedback({
        type: 'error',
        message: 'Please enter your Capital.com email/login ID, password, and API key.',
      });
      return;
    }
    setSavingBroker(true);
    try {
      const res = await apiFetch('/api/setup/update-broker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          apiKey: apiKey.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setAccountsList(data.accounts || []);
        setSelectedAccountId(data.currentAccountId || '');
        setPassword('');
        setApiKey('');
        setShowCredForm(false);
        setFeedback({
          type: 'success',
          message:
            data.message ||
            'Capital.com connected successfully. Credentials are encrypted on the server.',
        });
        onAccountUpdated?.(data);
        await onRefreshStatus();
      } else {
        setFeedback({
          type: 'error',
          message: data.message || 'Capital.com sign-in failed. Check your login email, password, and API key.',
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Network error verifying Capital.com credentials.',
      });
    } finally {
      setSavingBroker(false);
    }
  };

  const handleRetestBroker = async () => {
    setRetestingBroker(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/capital/test-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setAccountsList(data.accounts || []);
        setSelectedAccountId(data.currentAccountId || '');
        setFeedback({
          type: 'success',
          message: data.message || 'Capital.com live connection verified.',
        });
        onAccountUpdated?.(data);
        await onRefreshStatus();
      } else {
        setFeedback({
          type: 'error',
          message: data.message || 'Could not verify Capital.com connection.',
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Unable to verify Capital.com right now.',
      });
    } finally {
      setRetestingBroker(false);
    }
  };

  const handleSelectAccount = async (accountId: string) => {
    setSelectedAccountId(accountId);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/setup/select-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ accountId }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ type: 'success', message: 'Active Capital.com trading sub-account updated.' });
        onAccountUpdated?.(data);
        await onRefreshStatus();
      } else {
        setFeedback({ type: 'error', message: data.message || 'Could not switch trading account.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Failed to update trading account.' });
    }
  };

  const handleSavePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!newPasscode || newPasscode.length < 6) {
      setFeedback({ type: 'error', message: 'New unlock password must be at least 6 characters.' });
      return;
    }
    if (newPasscode !== confirmNewPasscode) {
      setFeedback({ type: 'error', message: 'New unlock passwords do not match.' });
      return;
    }
    setSavingPasscode(true);
    try {
      const res = await apiFetch('/api/setup/update-passcode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ newPasscode }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setNewPasscode('');
        setConfirmNewPasscode('');
        setShowPasscodeForm(false);
        setFeedback({ type: 'success', message: 'Terminal unlock password updated.' });
        await onRefreshStatus();
      } else {
        setFeedback({ type: 'error', message: data.message || 'Could not update unlock password.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Failed to update unlock password.' });
    } finally {
      setSavingPasscode(false);
    }
  };

  const brokerConnected = Boolean(setupStatus?.brokerConnected);
  const credsComplete = setupStatus?.credentialConfiguration === 'complete';
  const stage = setupStatus?.hostingEnvironment.stage || 'local';
  const isProd = stage === 'production_shared';

  const indicators = [
    {
      label: 'Capital.com Connection',
      value: brokerConnected ? 'Connected' : 'Not Connected',
      ok: brokerConnected,
      icon: <Activity className="w-4 h-4" />,
    },
    {
      label: 'Server Security',
      value:
        setupStatus?.serverSecurityProtected && setupStatus?.encryptionKeyConfigured
          ? 'Firestore + Secret Manager Active'
          : 'Fail-Closed (Setup Required)',
      ok: Boolean(setupStatus?.serverSecurityProtected && setupStatus?.encryptionKeyConfigured),
      icon: <ShieldCheck className="w-4 h-4" />,
    },
    {
      label: 'Terminal Login',
      value: setupStatus?.terminalLoginActive
        ? `Active (${formatRemainingTime(setupStatus.terminalSessionExpiresAt) || `${setupStatus.sessionTtlMinutes}m`})`
        : 'Expired',
      ok: Boolean(setupStatus?.terminalLoginActive),
      icon: <Lock className="w-4 h-4" />,
    },
    {
      label: 'Backend Engine',
      value: setupStatus?.emergencyStop
        ? 'Halted (Emergency Stop)'
        : setupStatus?.workerEnabled === false
        ? 'Stopped (Worker Disabled)'
        : !setupStatus?.workerLease?.isLeader
        ? 'Standby (No Active Lease)'
        : setupStatus?.backendEngineRunning
        ? setupStatus.globalPaused
          ? 'Running (AUTO Paused)'
          : 'Running (Leader Active)'
        : 'Stopped',
      ok: Boolean(
        setupStatus?.backendEngineRunning &&
          setupStatus?.workerEnabled !== false &&
          setupStatus?.workerLease?.isLeader &&
          !setupStatus?.emergencyStop
      ),
      icon: <Server className="w-4 h-4" />,
    },
    {
      label: 'Last Successful Broker Connection',
      value: formatDateTime(setupStatus?.lastSuccessfulBrokerConnectionAt || null),
      ok: Boolean(setupStatus?.lastSuccessfulBrokerConnectionAt),
      icon: <Clock className="w-4 h-4" />,
    },
    {
      label: 'Credential Configuration',
      value: credsComplete
        ? setupStatus?.credentialSource === 'firestore_encrypted_vault'
          ? 'Encrypted in Firestore'
          : 'Host Environment'
        : 'Incomplete',
      ok: credsComplete,
      icon: <KeyRound className="w-4 h-4" />,
    },
  ];

  // Single prominent next action if anything is incomplete
  let nextActionTitle = '';
  let nextActionAction: (() => void) | null = null;
  let nextActionButtonLabel = '';
  if (!credsComplete) {
    nextActionTitle = 'Enter your Capital.com email, password, and API key so the terminal can sync live prices and account balance.';
    nextActionButtonLabel = 'Connect Capital.com Account';
    nextActionAction = () => setShowCredForm(true);
  } else if (!brokerConnected) {
    nextActionTitle = setupStatus?.lastConnectionError
      ? `Capital.com needs attention: ${setupStatus.lastConnectionError}`
      : 'Your credentials are saved on the server. Run a quick connection check to refresh your live Capital.com session.';
    nextActionButtonLabel = retestingBroker ? 'Checking...' : 'Verify Broker Connection';
    nextActionAction = handleRetestBroker;
  }

  return (
    <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-2xl p-5 sm:p-6 shadow-sm dark:shadow-xl space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span>Connection &amp; Security Overview</span>
          </h2>
          <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
            Plain-English health check for your Capital.com login, server protection, and automatic 60-minute session
            lock.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCredForm(!showCredForm)}
            className="px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-600/20 dark:hover:bg-emerald-600/30 border border-emerald-300 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold transition"
          >
            {credsComplete ? 'Update Capital.com Login' : 'Connect Capital.com'}
          </button>
          <button
            type="button"
            onClick={handleRetestBroker}
            disabled={retestingBroker || !credsComplete}
            className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-gray-800 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${retestingBroker ? 'animate-spin' : ''}`} />
            <span>Test Connection</span>
          </button>
        </div>
      </div>

      {/* 6 Status Indicators */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {indicators.map(item => (
          <div
            key={item.label}
            className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] p-3.5 flex items-start justify-between gap-3"
          >
            <div className="space-y-1 min-w-0">
              <div className="text-[11px] text-gray-500 dark:text-slate-400 flex items-center gap-1.5">
                <span className={item.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </div>
              <div className={`text-xs font-bold truncate ${item.ok ? 'text-gray-900 dark:text-white' : 'text-amber-700 dark:text-amber-300'}`}>
                {item.value}
              </div>
            </div>
            {item.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            )}
          </div>
        ))}
      </div>

      {/* Single Clear Next Action Banner */}
      {nextActionAction && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-amber-900 dark:text-amber-100 leading-relaxed">
            <strong className="text-amber-800 dark:text-amber-300 block mb-0.5">Recommended Next Step</strong>
            {nextActionTitle}
          </div>
          <button
            type="button"
            onClick={nextActionAction}
            disabled={retestingBroker}
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 font-extrabold text-xs shrink-0 transition"
          >
            {nextActionButtonLabel}
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs flex items-start gap-2 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-300 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-500/10 border-rose-300 dark:border-rose-500/40 text-rose-800 dark:text-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Friendly Capital.com Credential Form */}
      {showCredForm && (
        <form
          onSubmit={handleSaveBrokerCreds}
          className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-emerald-300 dark:border-emerald-500/30 p-4 space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-gray-900 dark:text-white">Connect or Update Capital.com Account</h3>
            <button
              type="button"
              onClick={() => setShowCredForm(false)}
              className="text-xs text-gray-500 hover:text-gray-900 dark:text-slate-400 dark:hover:text-white"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label htmlFor="dash-cap-id" className="block text-[11px] font-semibold text-gray-700 dark:text-slate-300 mb-1">
                Capital.com Email or Login ID
              </label>
              <input
                id="dash-cap-id"
                type="text"
                autoComplete="username"
                value={identifier}
                onChange={e => setIdentifier(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-lg bg-white dark:bg-[#12161f] border border-gray-300 dark:border-[#2a3140] focus:border-emerald-500 dark:focus:border-emerald-400 focus:outline-none px-3 py-2 text-xs text-gray-900 dark:text-white"
              />
            </div>

            <div>
              <label htmlFor="dash-cap-pw" className="block text-[11px] font-semibold text-gray-700 dark:text-slate-300 mb-1">
                Capital.com Password
              </label>
              <div className="relative">
                <input
                  id="dash-cap-pw"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="off"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Account password"
                  className="w-full rounded-lg bg-white dark:bg-[#12161f] border border-gray-300 dark:border-[#2a3140] focus:border-emerald-500 dark:focus:border-emerald-400 focus:outline-none px-3 py-2 pr-8 text-xs text-gray-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:text-slate-400 dark:hover:text-white"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="dash-cap-key" className="block text-[11px] font-semibold text-gray-700 dark:text-slate-300 mb-1">
                Capital.com API Key
              </label>
              <div className="relative">
                <input
                  id="dash-cap-key"
                  type={showApiKey ? 'text' : 'password'}
                  autoComplete="off"
                  value={apiKey}
                  onChange={e => setApiKey(e.target.value)}
                  placeholder="Paste API key"
                  className="w-full rounded-lg bg-white dark:bg-[#12161f] border border-gray-300 dark:border-[#2a3140] focus:border-emerald-500 dark:focus:border-emerald-400 focus:outline-none px-3 py-2 pr-8 text-xs text-gray-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey(!showApiKey)}
                  aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:text-slate-400 dark:hover:text-white"
                >
                  {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>

          <ApiKeyHelpGuide />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCredForm(false)}
              className="px-3.5 py-2 rounded-lg bg-gray-200 hover:bg-gray-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-800 dark:text-slate-300 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingBroker}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-50 text-white dark:text-slate-950 font-extrabold text-xs flex items-center gap-1.5"
            >
              {savingBroker && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{savingBroker ? 'Verifying & Encrypting...' : 'Verify & Save on Server'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Optional Sub-Account Picker when user owns multiple Capital.com sub-accounts */}
      {accountsList.length > 1 && (
        <div className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-gray-700 dark:text-slate-300">
            <strong className="text-gray-900 dark:text-white block">Multiple Capital.com Sub-Accounts Found</strong>
            <span className="text-gray-500 dark:text-slate-400">Choose which sub-account the terminal should monitor:</span>
          </div>
          <select
            value={selectedAccountId}
            onChange={e => handleSelectAccount(e.target.value)}
            className="rounded-lg bg-white dark:bg-[#12161f] border border-emerald-400 dark:border-emerald-500/40 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 font-semibold"
          >
            {accountsList.map(a => (
              <option key={a.accountId} value={a.accountId}>
                {a.accountName} ({a.currency} {a.balance?.balance ?? 0})
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Hosting Environment & Permanent Cloud Save Guidance + Change Unlock Password */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
        <div className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
              <Cloud className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
              <span>Where Your App Runs: {describeHostingStage(stage)}</span>
            </span>
            <span className="text-[11px] font-semibold text-gray-500 dark:text-slate-400">
              {setupStatus?.instrumentSummary.allManual
                ? 'All 5 instruments MANUAL'
                : `${setupStatus?.instrumentSummary.manualCount ?? 5}/5 MANUAL`}
            </span>
          </div>
          <p className="text-xs text-gray-600 dark:text-slate-400 leading-relaxed">
            {isProd ? (
              <>
                You are using the <strong className="text-gray-900 dark:text-slate-200">Published Production App</strong>.{' '}
                {setupStatus?.hostingEnvironment.envVarsPersistedInHost
                  ? 'Your hosting settings are saved permanently across server restarts.'
                  : 'Your Capital.com login is encrypted on this server. To keep it saved automatically even after future Google Cloud updates or container restarts, open Google Cloud Run for this app and save your details under Edit & Deploy New Revision → Variables & Secrets.'}
              </>
            ) : (
              <>
                You are currently viewing the <strong className="text-gray-900 dark:text-slate-200">Development Preview</strong>. Preview
                settings stay separate from your published live app for safety. When you click{' '}
                <strong className="text-gray-900 dark:text-slate-200">Publish / Share</strong> to open your permanent app link, complete the
                1-minute setup screen once on that live link.
              </>
            )}
          </p>
        </div>

        <div className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Terminal Unlock Password</span>
            </span>
            <button
              type="button"
              onClick={() => setShowPasscodeForm(!showPasscodeForm)}
              className="text-xs font-semibold text-blue-700 hover:text-blue-800 dark:text-cyan-300 dark:hover:text-cyan-200"
            >
              {showPasscodeForm ? 'Hide' : 'Change Password'}
            </button>
          </div>
          <p className="text-xs text-gray-600 dark:text-slate-400">
            Session protection is automatic (60-minute lock timeout). No manual security tokens are required.
          </p>
          {showPasscodeForm && (
            <form onSubmit={handleSavePasscode} className="space-y-2 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="relative">
                  <input
                    type={showNewPasscode ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={newPasscode}
                    onChange={e => setNewPasscode(e.target.value)}
                    placeholder="New password (6+ chars)"
                    className="w-full rounded-lg bg-white dark:bg-[#12161f] border border-gray-300 dark:border-[#2a3140] px-3 py-1.5 pr-8 text-xs text-gray-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPasscode(!showNewPasscode)}
                    aria-label={showNewPasscode ? 'Hide new password' : 'Show new password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:text-slate-400 dark:hover:text-white"
                  >
                    {showNewPasscode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <input
                  type={showNewPasscode ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmNewPasscode}
                  onChange={e => setConfirmNewPasscode(e.target.value)}
                  placeholder="Confirm new password"
                  className="w-full rounded-lg bg-white dark:bg-[#12161f] border border-gray-300 dark:border-[#2a3140] px-3 py-1.5 text-xs text-gray-900 dark:text-white"
                />
              </div>
              <button
                type="submit"
                disabled={savingPasscode}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 text-xs font-bold"
              >
                {savingPasscode ? 'Updating...' : 'Save New Password'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
