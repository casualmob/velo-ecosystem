import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';

export interface CaptchaPayload {
  captchaId: string;
  captchaInput: string;
  checked: boolean;
}

interface CaptchaBoxProps {
  value: CaptchaPayload;
  onChange: (next: CaptchaPayload) => void;
  refreshTrigger?: number;
  accent?: 'hub' | 'subs';
  idPrefix?: string;
}

const CHAR_COLORS = ['#1E293B', '#3F56F0', '#1D4ED8', '#0F766E', '#4338CA'];

export function CaptchaBox({
  value,
  onChange,
  refreshTrigger = 0,
  accent = 'hub',
  idPrefix = 'velo-cap',
}: CaptchaBoxProps) {
  const [chars, setChars] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  const loadCaptcha = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/auth/captcha');
      if (res.ok) {
        const data = (await res.json()) as { captchaId: string; chars: string[] };
        setChars(data.chars);
        onChange({
          captchaId: data.captchaId,
          captchaInput: '',
          checked: false,
        });
      }
    } catch {
      // Ignore network hiccup
    } finally {
      setLoading(false);
    }
  }, [onChange]);

  useEffect(() => {
    void loadCaptcha();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTrigger]);

  const accentText = accent === 'subs' ? 'text-[#1D4ED8]' : 'text-[#4E65FF]';
  const focusRing =
    accent === 'subs' ? 'focus:ring-blue-500/25' : 'focus:ring-[#4E65FF]/30';
  const isFilled = value.checked && value.captchaInput.trim().length >= 4;

  return (
    <div
      className="rounded-xl border border-slate-200 bg-[#F8F9FD] p-3 space-y-2.5"
      data-testid={`${idPrefix}-box`}
      data-captcha-code={chars.join('')}
    >
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={`${idPrefix}-checkbox`}
          className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none"
        >
          <input
            id={`${idPrefix}-checkbox`}
            type="checkbox"
            checked={value.checked}
            onChange={(e) =>
              onChange({
                ...value,
                checked: e.target.checked,
              })
            }
            className="w-4 h-4 rounded border-slate-300 accent-[#4E65FF]"
          />
          <span>Saya bukan robot (Verifikasi CAPTCHA)</span>
        </label>
        <ShieldCheck className={`w-4 h-4 shrink-0 ${isFilled ? 'text-emerald-600' : accentText}`} />
      </div>

      <div className="flex items-center gap-2">
        <div
          aria-label="Gambar kode CAPTCHA"
          className="flex-1 h-10 rounded-lg border border-slate-200 bg-white flex items-center justify-center overflow-hidden select-none"
        >
          {chars.length === 0 ? (
            <span className="text-[11px] text-slate-400">Memuat CAPTCHA...</span>
          ) : (
            <svg viewBox="0 0 156 40" className="w-full h-full">
              <rect width="156" height="40" fill="#FFFFFF" />
              <line x1="8" y1="12" x2="148" y2="28" stroke="#CBD5E1" strokeWidth="1.2" />
              <line x1="12" y1="30" x2="144" y2="10" stroke="#E2E8F0" strokeWidth="1.2" />
              <circle cx="42" cy="14" r="1.5" fill="#94A3B8" />
              <circle cx="114" cy="26" r="1.5" fill="#94A3B8" />
              {chars.map((ch, idx) => {
                const x = 22 + idx * 25;
                const y = 27 + (idx % 2 === 0 ? -2 : 2);
                const rot = idx % 2 === 0 ? -8 : 8;
                return (
                  <text
                    key={`${ch}-${idx}`}
                    x={x}
                    y={y}
                    fill={CHAR_COLORS[idx % CHAR_COLORS.length]}
                    fontSize="19"
                    fontWeight="800"
                    fontFamily="monospace"
                    transform={`rotate(${rot} ${x} ${y})`}
                  >
                    {ch}
                  </text>
                );
              })}
            </svg>
          )}
        </div>

        <input
          id={`${idPrefix}-input`}
          type="text"
          required
          maxLength={6}
          value={value.captchaInput}
          onChange={(e) =>
            onChange({
              ...value,
              captchaInput: e.target.value.toUpperCase(),
            })
          }
          placeholder="Ketik kode"
          aria-label="Masukkan kode CAPTCHA"
          className={`w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-mono font-bold tracking-widest uppercase text-center focus:outline-none focus:ring-2 ${focusRing}`}
        />

        <button
          type="button"
          onClick={() => void loadCaptcha()}
          disabled={loading}
          aria-label="Muat ulang CAPTCHA"
          title="Muat ulang kode CAPTCHA"
          className="p-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>
    </div>
  );
}
