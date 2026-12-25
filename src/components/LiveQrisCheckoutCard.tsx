import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, Clock, Copy, QrCode, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { formatIdr } from '../../packages/shared/src/pricing';
import { buildLiveQrisPayload } from '../utils/qrisPayload';

interface LiveQrisCheckoutCardProps {
  orderId: string;
  snapToken: string;
  amountIdr: number;
  planName: string;
  billingCycle: 'monthly' | 'annual';
  paymentMethod: 'midtrans_own' | 'qris_static';
  environment: 'sandbox' | 'production';
  merchantName: string;
  nmid: string;
  uploadedQrisImageUrl?: string;
  busy: boolean;
  onConfirmSettlement: () => void;
  onDismiss: () => void;
}

export function LiveQrisCheckoutCard({
  orderId,
  snapToken,
  amountIdr,
  planName,
  billingCycle,
  paymentMethod,
  environment,
  merchantName,
  nmid,
  uploadedQrisImageUrl,
  busy,
  onConfirmSettlement,
  onDismiss,
}: LiveQrisCheckoutCardProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [secondsLeft, setSecondsLeft] = useState<number>(15 * 60);
  const [copied, setCopied] = useState(false);

  const qrisString = useMemo(
    () =>
      buildLiveQrisPayload({
        merchantName,
        nmid,
        orderId,
        amountIdr,
        environment,
      }),
    [amountIdr, environment, merchantName, nmid, orderId],
  );

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(qrisString, {
      width: 240,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [qrisString]);

  useEffect(() => {
    setSecondsLeft(15 * 60);
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [orderId]);

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');
  const displayQrSrc =
    paymentMethod === 'qris_static' && uploadedQrisImageUrl ? uploadedQrisImageUrl : qrDataUrl;

  function handleCopyOrderId() {
    navigator.clipboard?.writeText(orderId).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div
      role="region"
      aria-label="QRIS Bayar Live Checkout Velo Subs"
      className="bg-white border-2 border-[#4E65FF]/35 rounded-2xl p-5 shadow-[0_14px_34px_rgba(78,101,255,0.12)] grid grid-cols-1 md:grid-cols-12 gap-5 items-center"
    >
      {/* Left: Live Scannable QRIS Code */}
      <div className="md:col-span-4 flex flex-col items-center justify-center bg-[#F8F9FD] rounded-2xl p-4 border border-slate-100">
        <div className="flex items-center justify-between w-full mb-2.5 text-[11px] font-bold">
          <span className="inline-flex items-center gap-1.5 text-[#4E65FF]">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            QRIS Bayar Live
          </span>
          <span className="text-slate-500 font-mono tabular-nums">
            {mins}:{secs}
          </span>
        </div>

        <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-xs w-44 h-44 flex items-center justify-center">
          {displayQrSrc ? (
            <img
              src={displayQrSrc}
              alt={`QRIS Live ${orderId}`}
              className="w-full h-full object-contain rounded-lg"
            />
          ) : (
            <QrCode className="w-16 h-16 text-slate-300" />
          )}
        </div>

        <div className="mt-2.5 text-center space-y-0.5">
          <div className="text-[11px] font-bold text-slate-800 truncate max-w-[185px]">
            {merchantName}
          </div>
          <div className="text-[10px] text-slate-400 tabular-nums">
            NMID: {nmid || 'ID2026009182736'}
          </div>
        </div>
      </div>

      {/* Right: Order Breakdown & Settlement Confirmation */}
      <div className="md:col-span-8 space-y-3.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              Checkout Langganan Velo Subs ({paymentMethod === 'qris_static' ? 'QRIS Statis' : 'Midtrans QRIS'})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Scan kode QRIS di samping menggunakan BCA, Mandiri, GoPay, OVO, DANA, atau ShopeePay.
            </p>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Tutup Checkout QRIS"
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="rounded-xl bg-[#F8F9FD] border border-slate-100 p-3">
            <div className="text-[10px] text-slate-400 font-semibold">Total Pembayaran</div>
            <div className="text-sm sm:text-base font-bold text-[#4E65FF] tabular-nums mt-0.5">
              {formatIdr(amountIdr)}
            </div>
          </div>
          <div className="rounded-xl bg-[#F8F9FD] border border-slate-100 p-3">
            <div className="text-[10px] text-slate-400 font-semibold">Paket Dipilih</div>
            <div className="text-xs font-bold text-slate-800 mt-0.5 truncate">
              {planName} ({billingCycle === 'annual' ? 'Tahunan' : 'Bulanan'})
            </div>
          </div>
          <div className="rounded-xl bg-[#F8F9FD] border border-slate-100 p-3 col-span-2 sm:col-span-1">
            <div className="text-[10px] text-slate-400 font-semibold">Gateway</div>
            <div className="text-xs font-bold text-slate-800 mt-0.5 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>{environment === 'production' ? 'Midtrans Live' : 'Midtrans Sandbox'}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-100 px-3.5 py-2 text-[11px]">
          <div className="text-slate-600 font-mono truncate">
            Order: <strong className="text-slate-900">{orderId}</strong> · Token:{' '}
            <span className="text-slate-500">{snapToken}</span>
          </div>
          <button
            type="button"
            onClick={handleCopyOrderId}
            className="inline-flex items-center gap-1 font-semibold text-[#4E65FF] hover:underline shrink-0"
          >
            <Copy className="w-3 h-3" />
            <span>{copied ? 'Disalin' : 'Salin Order'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] text-amber-700 font-medium">
            <Clock className="w-3.5 h-3.5" />
            <span>Menunggu scan &amp; pembayaran QRIS otomatis</span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirmSettlement}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-xs font-semibold shadow-xs transition-colors"
          >
            {busy ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>
              {paymentMethod === 'qris_static'
                ? 'Konfirmasi Pembayaran QRIS'
                : environment === 'production'
                  ? 'Verifikasi Pembayaran QRIS Live'
                  : 'Konfirmasi Settlement QRIS (Sandbox)'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
