import React, { useState } from 'react';
import { KeyRound, Lock, Mail, Store, User, X } from 'lucide-react';
import {
  registerCashierWithFirebase,
  signInCashierWithFirebase,
} from '../services/veloNusaBridge';

interface FirebaseCashierAuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (info: { uid: string; email: string; cashierName: string; branchName: string }) => void;
}

export const FirebaseCashierAuthModal: React.FC<FirebaseCashierAuthModalProps> = ({
  open,
  onClose,
  onSuccess,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [cashierName, setCashierName] = useState('');
  const [branchName, setBranchName] = useState('Mart Pusat');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await signInCashierWithFirebase(email, password);
        if (!res.ok || !res.uid) {
          setError(res.error || 'Login gagal.');
          return;
        }
        onSuccess({
          uid: res.uid,
          email,
          cashierName: cashierName || email.split('@')[0],
          branchName,
        });
      } else {
        const res = await registerCashierWithFirebase({
          email,
          password,
          cashierName: cashierName || email.split('@')[0],
          branchName,
        });
        if (!res.ok || !res.uid) {
          setError(res.error || 'Pendaftaran gagal.');
          return;
        }
        onSuccess({
          uid: res.uid,
          email,
          cashierName: cashierName || email.split('@')[0],
          branchName,
        });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[160] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl border border-blue-100 space-y-4">
        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
          <div>
            <h3 className="text-base font-extrabold text-gray-900">
              {mode === 'register' ? 'Daftar Kasir (VELO Firebase)' : 'Login Kasir (VELO Firebase)'}
            </h3>
            <p className="text-[11px] text-gray-500">
              Sinkron langsung ke Firestore — tanpa Google Drive / OAuth
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'register' && (
            <>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Nama Kasir</label>
                <div className="relative">
                  <User className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    required
                    value={cashierName}
                    onChange={(e) => setCashierName(e.target.value)}
                    placeholder="Contoh: Kasir Budi"
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-200 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Nama Cabang / Mart</label>
                <div className="relative">
                  <Store className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    required
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    placeholder="Contoh: Mart Pusat"
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-200 text-xs"
                  />
                </div>
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">Email Kasir</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="kasir1@velo.id"
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-200 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-200 text-xs"
              />
            </div>
          </div>

          {error && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 p-2.5 rounded-xl">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <KeyRound className="w-4 h-4" />
            {loading
              ? 'Menghubungkan Firebase...'
              : mode === 'register'
                ? 'Daftarkan Kasir & Masuk'
                : 'Masuk sebagai Kasir'}
          </button>
        </form>

        <div className="text-center pt-1">
          <button
            type="button"
            onClick={() => setMode(mode === 'register' ? 'login' : 'register')}
            className="text-xs text-blue-600 font-semibold hover:underline"
          >
            {mode === 'register'
              ? 'Sudah punya akun kasir? Login di sini'
              : 'Belum terdaftar? Daftar Kasir Baru'}
          </button>
        </div>
      </div>
    </div>
  );
};
