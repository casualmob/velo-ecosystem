import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, Store, TrendingUp, Wallet } from 'lucide-react';
import type { DatabaseAdapter } from '../db/DatabaseAdapter';
import type { StoredTransaction } from '../db/types';
import type { GoogleDriveLinkState } from '../types/googleDrive';
import {
  fetchAllMartTransactionsFromFirestore,
  type FirebaseBranchTransaction,
} from '../services/veloNusaBridge';

interface AdminBranchMonitorPageProps {
  dbAdapter: DatabaseAdapter;
  onLinkStateChanged?: (state: GoogleDriveLinkState) => void;
  onSelectTransaction?: (tx: StoredTransaction) => void;
}

function formatRupiah(amount: number): string {
  return `Rp ${Math.round(Number(amount || 0)).toLocaleString('id-ID')}`;
}

export const AdminBranchMonitorPage: React.FC<AdminBranchMonitorPageProps> = ({
  dbAdapter,
}) => {
  const [transactions, setTransactions] = useState<FirebaseBranchTransaction[]>([]);
  const [selectedBranch, setSelectedBranch] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);

  const loadFromFirebase = useCallback(async () => {
    setLoading(true);
    try {
      const [remoteList, localRows] = await Promise.all([
        fetchAllMartTransactionsFromFirestore().catch(() => [] as FirebaseBranchTransaction[]),
        dbAdapter.getAll<StoredTransaction>('transactions').catch(() => [] as StoredTransaction[]),
      ]);

      const mergedMap = new Map<string, FirebaseBranchTransaction>();
      for (const tx of localRows) {
        mergedMap.set(tx.id, {
          id: tx.id,
          branch: tx.branch || tx.storeId || 'Pusat',
          cashier: tx.cashier || 'Kasir',
          method: (tx.method || 'cash').toUpperCase(),
          total: Number(tx.total || 0),
          status: (tx.status || 'completed').toUpperCase(),
          createdAt: tx.date || '',
        });
      }
      for (const r of remoteList) {
        mergedMap.set(r.id, r);
      }

      const combined = Array.from(mergedMap.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      );
      setTransactions(combined);
    } finally {
      setLoading(false);
    }
  }, [dbAdapter]);

  useEffect(() => {
    void loadFromFirebase();
  }, [loadFromFirebase]);

  const branches = useMemo(() => {
    const map = new Map<string, { name: string; count: number; total: number }>();
    for (const tx of transactions) {
      const b = tx.branch || 'Pusat';
      const prev = map.get(b) || { name: b, count: 0, total: 0 };
      if (tx.status !== 'CANCELLED') {
        prev.count += 1;
        prev.total += tx.total;
      }
      map.set(b, prev);
    }
    return Array.from(map.values());
  }, [transactions]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions
      .filter((t) => (selectedBranch === 'all' ? true : t.branch === selectedBranch))
      .filter((t) => {
        if (!q) return true;
        return (
          t.id.toLowerCase().includes(q) ||
          t.branch.toLowerCase().includes(q) ||
          t.method.toLowerCase().includes(q)
        );
      });
  }, [transactions, selectedBranch, searchQuery]);

  const totalOmzet = useMemo(
    () =>
      filtered.reduce((sum, t) => (t.status === 'CANCELLED' ? sum : sum + t.total), 0),
    [filtered]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-gray-800">Pantau Cabang (VELO Firebase)</h2>
          <p className="text-xs text-gray-500">
            Data transaksi seluruh cabang Mart secara real-time dari Firebase Firestore
          </p>
        </div>
        <button
          type="button"
          onClick={loadFromFirebase}
          disabled={loading}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-2 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Muat Ulang Firebase</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <Store className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-gray-400 uppercase">Total Cabang Aktif</p>
            <p className="text-lg font-extrabold text-gray-800">{branches.length} Cabang</p>
          </div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-gray-400 uppercase">Total Omzet</p>
            <p className="text-lg font-extrabold text-gray-800">{formatRupiah(totalOmzet)}</p>
          </div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-gray-400 uppercase">Transaksi Terfilter</p>
            <p className="text-lg font-extrabold text-gray-800">{filtered.length} Trx</p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari ID transaksi, cabang, atau metode..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-200 bg-white text-xs"
          />
        </div>
        <select
          value={selectedBranch}
          onChange={(e) => setSelectedBranch(e.target.value)}
          className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700"
        >
          <option value="all">Semua Cabang ({branches.length})</option>
          {branches.map((b) => (
            <option key={b.name} value={b.name}>
              {b.name} ({b.count} trx)
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-xs">
        <table className="w-full text-left text-xs">
          <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 uppercase">
            <tr>
              <th className="p-3">Waktu</th>
              <th className="p-3">ID Transaksi</th>
              <th className="p-3">Cabang</th>
              <th className="p-3">Metode</th>
              <th className="p-3 text-right">Total</th>
              <th className="p-3 text-center">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {filtered.map((tx) => (
              <tr key={`${tx.id}-${tx.createdAt}`} className="hover:bg-gray-50">
                <td className="p-3 text-gray-500">
                  {tx.createdAt.slice(0, 19).replace('T', ' ')}
                </td>
                <td className="p-3 font-mono font-semibold text-blue-700">{tx.id}</td>
                <td className="p-3 font-semibold text-gray-800">{tx.branch}</td>
                <td className="p-3 text-gray-700">{tx.method}</td>
                <td className="p-3 text-right font-bold text-gray-900">
                  {formatRupiah(tx.total)}
                </td>
                <td className="p-3 text-center">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      tx.status === 'CANCELLED'
                        ? 'bg-red-50 text-red-600'
                        : 'bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    {tx.status}
                  </span>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-gray-400">
                  {loading ? 'Memuat data cabang dari Firebase...' : 'Belum ada transaksi cabang.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
