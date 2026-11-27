import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Landmark,
  Copy,
  Check,
  Upload,
  Image as ImageIcon,
  Send,
  CheckCircle2,
  AlertCircle,
  Clock,
  X,
  Eye,
  Trash2,
  Loader2,
} from 'lucide-react';
import {
  BankTransferDetails,
  SubscriptionPaymentRecord,
  SubscriptionSettings,
} from '../types/users';
import { apiFetch } from '../utils/nativeBridge';
import { formatDubaiDateTime } from '../utils/dubaiTime';

interface SubscriptionPaymentGatewayProps {
  userEmail: string;
  settings: SubscriptionSettings;
  compact?: boolean;
  onPaymentSubmitted?: () => void;
}

const ALLOWED_FILE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_INPUT_FILE_BYTES = 12 * 1024 * 1024; // 12MB raw input before client-side compression

async function compressImageToDataUrl(file: File): Promise<string> {
  if (!ALLOWED_FILE_TYPES.has(file.type.toLowerCase())) {
    throw new Error('Please choose a PNG, JPG, or WEBP screenshot image.');
  }
  if (file.size > MAX_INPUT_FILE_BYTES) {
    throw new Error('Selected image is too large (max 12 MB).');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });

  // Load into an Image element and downscale to max 1280px JPEG so it stays crisp and under ~450KB
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Selected file is not a valid image.'));
    image.src = rawDataUrl;
  });

  const maxSide = 1280;
  let targetW = img.naturalWidth || img.width;
  let targetH = img.naturalHeight || img.height;
  if (targetW > maxSide || targetH > maxSide) {
    const ratio = Math.min(maxSide / targetW, maxSide / targetH);
    targetW = Math.max(1, Math.round(targetW * ratio));
    targetH = Math.max(1, Math.round(targetH * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas unavailable to prepare screenshot.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let quality = 0.82;
  let compressed = canvas.toDataURL('image/jpeg', quality);
  while (compressed.length > 620_000 && quality > 0.35) {
    quality -= 0.12;
    compressed = canvas.toDataURL('image/jpeg', quality);
  }
  if (compressed.length > 680_000) {
    // Second pass with smaller dimensions
    const scale = 0.7;
    canvas.width = Math.max(1, Math.round(targetW * scale));
    canvas.height = Math.max(1, Math.round(targetH * scale));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    compressed = canvas.toDataURL('image/jpeg', 0.68);
  }
  return compressed;
}

export const SubscriptionPaymentGateway: React.FC<SubscriptionPaymentGatewayProps> = ({
  userEmail,
  settings,
  compact = false,
  onPaymentSubmitted,
}) => {
  const [bankDetails, setBankDetails] = useState<BankTransferDetails | null>(
    settings.bankTransfer || null
  );
  const [liveSettings, setLiveSettings] = useState<SubscriptionSettings>(settings);
  const [payments, setPayments] = useState<SubscriptionPaymentRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Submission form state
  const [amount, setAmount] = useState<string>(String(settings.monthlyFeeUsd ?? 49));
  const [transactionRef, setTransactionRef] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string>('');
  const [screenshotName, setScreenshotName] = useState<string>('');
  const [processingImage, setProcessingImage] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [previewRecord, setPreviewRecord] = useState<SubscriptionPaymentRecord | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadMyPayments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/payments/my', {
        headers: { Accept: 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.bankTransfer) setBankDetails(data.bankTransfer);
        if (data.settings) {
          setLiveSettings(data.settings);
          setAmount(prev => (prev ? prev : String(data.settings.monthlyFeeUsd ?? 49)));
        }
        if (Array.isArray(data.payments)) {
          setPayments(data.payments);
        }
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMyPayments();
  }, [loadMyPayments]);

  useEffect(() => {
    if (liveSettings.monthlyFeeUsd > 0) {
      setAmount(String(liveSettings.monthlyFeeUsd));
    }
  }, [liveSettings.monthlyFeeUsd]);

  const handleCopy = async (key: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(prev => (prev === key ? null : prev)), 1800);
    } catch {
      // Clipboard blocked in some embedded contexts
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNotice(null);
    setProcessingImage(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setScreenshotDataUrl(dataUrl);
      setScreenshotName(file.name);
    } catch (err: any) {
      setNotice({ ok: false, text: err?.message || 'Could not process selected screenshot.' });
    } finally {
      setProcessingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!screenshotDataUrl) {
      setNotice({ ok: false, text: 'Please attach your bank transfer payment screenshot before submitting.' });
      return;
    }
    setSubmitting(true);
    setNotice(null);
    try {
      const res = await apiFetch('/api/payments/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          amount: Number(amount),
          currency: bankDetails?.currency || 'USD',
          transactionRef: transactionRef.trim(),
          note: note.trim(),
          screenshotDataUrl,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ ok: false, text: data.error || 'Could not submit payment proof.' });
        return;
      }
      setTransactionRef('');
      setNote('');
      setScreenshotDataUrl('');
      setScreenshotName('');
      setNotice({
        ok: true,
        text: 'Payment screenshot submitted. Admin will verify your transfer and extend your timer by 30 days.',
      });
      await loadMyPayments();
      onPaymentSubmitted?.();
    } catch {
      setNotice({ ok: false, text: 'Network error submitting payment receipt. Please retry.' });
    } finally {
      setSubmitting(false);
    }
  };

  const currency = bankDetails?.currency || 'USD';
  const hasConfiguredBank = Boolean(
    bankDetails &&
      (bankDetails.bankName || bankDetails.accountNumber || bankDetails.ibanOrRouting)
  );

  const bankRows: Array<{ key: string; label: string; value: string; mono?: boolean }> = [
    {
      key: 'holder',
      label: 'Account Holder',
      value: bankDetails?.accountHolderName || 'Sanjay Jaiswal',
    },
    {
      key: 'bank',
      label: 'Bank Name',
      value: bankDetails?.bankName || 'Awaiting Admin setup',
    },
    {
      key: 'account',
      label: 'Account Number',
      value: bankDetails?.accountNumber || '—',
      mono: true,
    },
    {
      key: 'iban',
      label: 'IBAN / Routing',
      value: bankDetails?.ibanOrRouting || '—',
      mono: true,
    },
    {
      key: 'swift',
      label: 'SWIFT / IFSC Code',
      value: bankDetails?.swiftOrIfsc || '—',
      mono: true,
    },
    {
      key: 'fee',
      label: `Monthly Plan (${liveSettings.subscriptionDays || 30} Days)`,
      value: `${currency} ${Number(liveSettings.monthlyFeeUsd || 49).toFixed(2)}`,
      mono: true,
    },
  ];

  const pendingCount = payments.filter(p => p.status === 'PENDING').length;

  return (
    <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-500/30 flex items-center justify-center shrink-0 mt-0.5">
            <Landmark className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div>
            <h3 className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-white">
              Monthly Subscription · Bank Transfer Payment
            </h3>
            <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
              Transfer {currency} {Number(liveSettings.monthlyFeeUsd || 49).toFixed(2)} to the predefined account below and attach your receipt screenshot
            </p>
          </div>
        </div>
        {pendingCount > 0 && (
          <span className="text-[12px] font-semibold text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" />
            {pendingCount} Pending Review
          </span>
        )}
      </div>

      {/* Predefined Admin Bank Account Details */}
      <div className="rounded-xl bg-slate-50/90 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1f2937] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-slate-700 dark:text-slate-200">
            Predefined Beneficiary Bank Account
          </span>
          <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
            Reference: <strong className="text-slate-800 dark:text-slate-200">{userEmail}</strong>
          </span>
        </div>

        <div className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'} gap-2.5`}>
          {bankRows.map(row => {
            const canCopy = Boolean(row.value && row.value !== '—' && row.value !== 'Awaiting Admin setup');
            const isCopied = copiedKey === row.key;
            return (
              <div
                key={row.key}
                className="rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200/80 dark:border-[#1f2937] px-3 py-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {row.label}
                  </div>
                  <div
                    className={`text-[13px] font-bold text-slate-900 dark:text-white truncate mt-0.5 ${
                      row.mono ? 'tabular-nums' : ''
                    }`}
                  >
                    {row.value}
                  </div>
                </div>
                {canCopy && (
                  <button
                    type="button"
                    onClick={() => void handleCopy(row.key, row.value)}
                    aria-label={`Copy ${row.label}`}
                    title={`Copy ${row.label}`}
                    className="w-7 h-7 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-[#141b26] dark:hover:bg-[#1c2635] border border-slate-200/80 dark:border-[#243043] flex items-center justify-center text-slate-500 dark:text-slate-300 shrink-0 cursor-pointer transition-colors"
                  >
                    {isCopied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {!hasConfiguredBank && (
          <p className="text-[12px] text-amber-700 dark:text-amber-300">
            Admin has not finished entering bank account details yet. You may still upload a payment receipt or contact{' '}
            <strong>{liveSettings.adminContactEmail}</strong>.
          </p>
        )}

        {bankDetails?.paymentNote && (
          <p className="text-[12px] leading-relaxed text-slate-600 dark:text-slate-300">
            {bankDetails.paymentNote}
          </p>
        )}
      </div>

      {/* Notice Banner */}
      {notice && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-[12.5px] font-medium flex items-center gap-2 border ${
            notice.ok
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
          }`}
        >
          {notice.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Upload Payment Receipt Form */}
      <form onSubmit={handleSubmitPayment} className="space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[12px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Amount Transferred ({currency})
            </label>
            <input
              type="number"
              min={1}
              step="0.01"
              required
              value={amount}
              onChange={e => setAmount(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] font-semibold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-[12px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Transfer Reference / UTR (optional)
            </label>
            <input
              type="text"
              maxLength={80}
              value={transactionRef}
              onChange={e => setTransactionRef(e.target.value)}
              placeholder="e.g. UTR / Bank Ref #"
              className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-[12px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Note for Admin (optional)
            </label>
            <input
              type="text"
              maxLength={240}
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="e.g. Monthly renewal"
              className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {/* Screenshot Attachment Area */}
        <div>
          <label className="block text-[12px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
            Attach Bank Transfer Screenshot (PNG, JPG, WEBP)
          </label>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileChange}
            className="hidden"
            id="payment-screenshot-upload"
          />

          {screenshotDataUrl ? (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/35 bg-emerald-50/40 dark:bg-emerald-950/20 p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={screenshotDataUrl}
                  alt="Payment screenshot preview"
                  className="w-16 h-16 rounded-lg object-cover border border-slate-200 dark:border-[#243043] shrink-0 bg-white"
                />
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-slate-900 dark:text-white truncate">
                    {screenshotName || 'Payment screenshot attached'}
                  </div>
                  <div className="text-[11.5px] text-emerald-700 dark:text-emerald-400 mt-0.5">
                    Ready to submit · Optimized for instant verification
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 px-3 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[12px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Change
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScreenshotDataUrl('');
                    setScreenshotName('');
                  }}
                  aria-label="Remove attached screenshot"
                  className="h-8 px-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-300 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={processingImage}
              onClick={() => fileInputRef.current?.click()}
              className="w-full rounded-xl border border-dashed border-slate-300 dark:border-[#2a364a] hover:border-emerald-500 dark:hover:border-emerald-500/70 bg-slate-50/70 hover:bg-emerald-50/30 dark:bg-[#090d14] dark:hover:bg-emerald-950/15 px-4 py-4 flex items-center justify-center gap-2.5 text-[13px] font-medium text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
            >
              {processingImage ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                  <span>Preparing screenshot…</span>
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Click to attach payment confirmation screenshot</span>
                </>
              )}
            </button>
          )}
        </div>

        <button
          type="submit"
          disabled={submitting || processingImage || !screenshotDataUrl}
          className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Submitting Payment Proof…</span>
            </>
          ) : (
            <>
              <Send className="w-4 h-4" />
              <span>Submit Monthly Payment Proof</span>
            </>
          )}
        </button>
      </form>

      {/* Submitted Payment History */}
      <div className="pt-3 border-t border-slate-100 dark:border-[#1c2432] space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-[13px] font-bold text-slate-900 dark:text-white">
            Your Payment Submissions ({payments.length})
          </h4>
          {loading && (
            <span className="text-[11.5px] text-slate-400">Syncing…</span>
          )}
        </div>

        {payments.length === 0 ? (
          <p className="text-[12px] text-slate-500 dark:text-slate-400">
            No bank transfer screenshots submitted yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-[#1c2432] rounded-xl border border-slate-200/80 dark:border-[#1f2937] overflow-hidden">
            {payments.map(pay => {
              const statusColor =
                pay.status === 'APPROVED'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : pay.status === 'REJECTED'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-amber-600 dark:text-amber-400';
              const statusLabel =
                pay.status === 'APPROVED'
                  ? 'Approved (+30d)'
                  : pay.status === 'REJECTED'
                  ? 'Rejected'
                  : 'Pending Review';
              return (
                <div
                  key={pay.id}
                  className="px-3.5 py-2.5 bg-white dark:bg-[#0e131b] flex flex-wrap items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {pay.screenshotDataUrl ? (
                      <button
                        type="button"
                        onClick={() => setPreviewRecord(pay)}
                        className="w-10 h-10 rounded-lg overflow-hidden border border-slate-200 dark:border-[#243043] shrink-0 cursor-pointer"
                        title="View payment screenshot"
                      >
                        <img
                          src={pay.screenshotDataUrl}
                          alt="Receipt thumbnail"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-[#141b26] flex items-center justify-center shrink-0">
                        <ImageIcon className="w-4 h-4 text-slate-400" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13px] font-bold tabular-nums text-slate-900 dark:text-white">
                          {pay.currency} {pay.amount.toFixed(2)}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <span className={`text-[12px] font-semibold ${statusColor}`}>
                          {statusLabel}
                        </span>
                      </div>
                      <div className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {formatDubaiDateTime(pay.submittedAt)}
                        {pay.transactionRef ? ` · Ref: ${pay.transactionRef}` : ''}
                      </div>
                      {pay.reviewNote && (
                        <div className="text-[11.5px] text-slate-600 dark:text-slate-300 mt-0.5">
                          Admin note: {pay.reviewNote}
                        </div>
                      )}
                    </div>
                  </div>

                  {pay.screenshotDataUrl && (
                    <button
                      type="button"
                      onClick={() => setPreviewRecord(pay)}
                      className="h-8 px-2.5 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-[#141b26] dark:hover:bg-[#1c2635] border border-slate-200 dark:border-[#243043] text-[12px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View Receipt</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Receipt Preview Modal */}
      {previewRecord && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setPreviewRecord(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-4 shadow-2xl space-y-3"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-[14px] font-bold text-slate-900 dark:text-white">
                  Payment Receipt · {previewRecord.currency} {previewRecord.amount.toFixed(2)}
                </h4>
                <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
                  Submitted {formatDubaiDateTime(previewRecord.submittedAt)}
                  {previewRecord.transactionRef ? ` · Ref: ${previewRecord.transactionRef}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewRecord(null)}
                aria-label="Close preview"
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-[#141b26] flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-[#243043] bg-slate-50 dark:bg-[#090d14] max-h-[65vh] flex items-center justify-center">
              <img
                src={previewRecord.screenshotDataUrl}
                alt="Submitted payment screenshot"
                className="max-w-full max-h-[65vh] object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
