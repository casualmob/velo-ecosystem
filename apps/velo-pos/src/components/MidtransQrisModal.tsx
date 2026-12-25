import React, { useEffect, useState } from 'react';
import { QrCode, X } from 'lucide-react';
import {
  checkNusaPosMidtransStatus,
  createNusaPosMidtransQris,
} from '../services/veloNusaBridge';

interface MidtransQrisModalProps {
  open: boolean;
  amount: number;
  onCancel: () => void;
  onPaid: (orderId: string) => void;
}

export const MidtransQrisModal: React.FC<MidtransQrisModalProps> = ({
  open,
  amount,
  onCancel,
  onPaid,
}) => {
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || amount <= 0) {
      setQrUrl(null);
      setOrderId(null);
      setError(null);
      return;
    }

    let cancelled = false;
    createNusaPosMidtransQris({
      client_uuid: crypto.randomUUID(),
      items: [{ sku: 'MART-POS', name: 'Belanja NusaPOS', qty: 1, unit_price: amount }],
      customer_name: 'Pelanggan NusaPOS',
    })
      .then((res) => {
        if (cancelled) return;
        if (!res.ok || !res.qr_image_url) {
          setError(res.error || 'Gagal membuat QRIS Midtrans.');
          return;
        }
        setQrUrl(res.qr_image_url);
        setOrderId(res.order_id);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Koneksi Midtrans gagal.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, amount]);

  useEffect(() => {
    if (!open || !orderId) return;
    let active = true;
    const poller = window.setInterval(async () => {
      try {
        const status = await checkNusaPosMidtransStatus(orderId);
        if (!active) return;
        if (status === 'settlement' || status === 'capture') {
          window.clearInterval(poller);
          onPaid(orderId);
        } else if (status === 'expire' || status === 'cancel' || status === 'deny') {
          window.clearInterval(poller);
          setError('Pembayaran QRIS kedaluwarsa atau dibatalkan.');
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 3000);

    return () => {
      active = false;
      window.clearInterval(poller);
    };
  }, [open, orderId, onPaid]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-white rounded-3xl w-full max-w-sm p-5 shadow-2xl border border-blue-100 space-y-4 text-center">
        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
          <div className="flex items-center gap-2 text-left">
            <QrCode className="w-5 h-5 text-blue-600" />
            <div>
              <h3 className="text-sm font-extrabold text-gray-900">QRIS Dinamis Midtrans</h3>
              <p className="text-[10px] text-gray-500">{orderId || 'Menghubungkan Midtrans...'}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="bg-blue-50/50 rounded-2xl p-4 border border-blue-100 space-y-2">
          {error ? (
            <p className="text-xs text-red-600 font-semibold py-8">{error}</p>
          ) : !qrUrl ? (
            <div className="w-48 h-48 mx-auto flex items-center justify-center text-xs text-gray-500">
              Membuat QRIS Dinamis...
            </div>
          ) : (
            <img
              src={qrUrl}
              alt="QRIS Dinamis Midtrans"
              className="w-48 h-48 mx-auto rounded-xl border border-blue-100 bg-white object-contain"
            />
          )}

          <p className="text-[11px] text-gray-500">Total Bayar QRIS:</p>
          <p className="text-xl font-extrabold text-blue-700">
            Rp {Math.round(amount).toLocaleString('id-ID')}
          </p>

          {qrUrl && (
            <div className="pt-2 border-t border-blue-100 space-y-2">
              <p className="text-[11px] font-semibold text-emerald-700 animate-pulse">
                Menunggu pembayaran otomatis...
              </p>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  readOnly
                  value={qrUrl}
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                  className="flex-1 px-2 py-1 rounded-lg border border-gray-200 bg-white text-[10px] text-gray-600 font-mono"
                />
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard?.writeText(qrUrl).catch(() => {});
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-gray-800 text-white text-[10px] font-semibold"
                >
                  {copied ? 'Tersalin ✓' : 'Salin'}
                </button>
              </div>
              <a
                href="https://simulator.sandbox.midtrans.com/v2/qris/index"
                target="_blank"
                rel="noreferrer"
                className="inline-block text-[10px] text-blue-700 font-semibold underline"
              >
                Buka Simulator Bayar QRIS (Sandbox) →
              </a>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="w-full py-2.5 rounded-xl border border-gray-200 text-gray-700 text-xs font-bold hover:bg-gray-50"
        >
          Batal
        </button>
      </div>
    </div>
  );
};
