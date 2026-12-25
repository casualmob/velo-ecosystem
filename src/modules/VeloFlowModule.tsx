import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, PackagePlus, Receipt, RotateCcw } from 'lucide-react';
import type {
  FlowLedgerRecord,
  ModuleOpsState,
  UserRole,
  VeloModuleId,
  WarehouseCategory,
} from '../../packages/shared/src/types';

interface VeloFlowModuleProps {
  opsState: ModuleOpsState;
  isOfflineMode: boolean;
  onEnqueueOp: (
    module: VeloModuleId,
    action: string,
    payload: Record<string, unknown>,
  ) => Promise<void>;
  onUpdateOpsState: (updater: (prev: ModuleOpsState) => ModuleOpsState) => void;
}

const FLOW_ROLES: Array<{ role: UserRole; label: string }> = [
  { role: 'flow_crew', label: 'Crew (Opname)' },
  { role: 'flow_pengawas', label: 'Pengawas (Stok Kritis & Approval)' },
  { role: 'flow_admin', label: 'Admin (Master & Piutang)' },
  { role: 'flow_finance', label: 'Finance (Tagihan & Retur)' },
];

export function VeloFlowModule({
  opsState,
  isOfflineMode,
  onEnqueueOp,
  onUpdateOpsState,
}: VeloFlowModuleProps) {
  const [activeRole, setActiveRole] = useState<UserRole>('flow_crew');
  const [warehouseCat, setWarehouseCat] = useState<'all' | WarehouseCategory>('all');
  const [adjustQty, setAdjustQty] = useState<Record<string, number>>({});
  const [returAmount, setReturAmount] = useState('150000');
  const [returTitle, setReturTitle] = useState('Retur Barang Rusak Supplier');
  const [toast, setToast] = useState<string | null>(null);

  const visibleMaterials = opsState.materials.filter((m) =>
    warehouseCat === 'all' ? true : m.category === warehouseCat,
  );
  const lowStockCount = opsState.materials.filter((m) => m.stock <= m.minStock).length;

  async function handleStockMutation(
    materialId: string,
    action: 'opname' | 'restock',
    delta: number,
  ) {
    const mat = opsState.materials.find((m) => m.id === materialId);
    if (!mat || delta === 0) return;
    const now = new Date().toISOString();

    const localRec: FlowLedgerRecord = {
      id: `FLW-${Date.now().toString().slice(-6)}`,
      opId: `op-flow-${Date.now()}`,
      warehouseId: mat.warehouseId,
      type: action,
      title: `${action === 'restock' ? 'Restock' : 'Opname'} ${mat.name}`,
      actor: activeRole,
      role: activeRole,
      deltaLabel: `${delta >= 0 ? '+' : ''}${delta} ${mat.unit}`,
      amountIdr: Math.abs(delta) * mat.unitCostIdr,
      status: action === 'opname' && activeRole === 'flow_crew' ? 'pending_approval' : 'recorded',
      createdAt: now,
    };

    onUpdateOpsState((prev) => ({
      ...prev,
      materials: prev.materials.map((m) =>
        m.id === materialId ? { ...m, stock: Math.max(0, m.stock + delta), updatedAt: now } : m,
      ),
      products: prev.products.map((p) =>
        typeof p.stock === 'number' && p.bomRecipe?.some((b) => b.materialId === materialId)
          ? { ...p, stock: Math.max(0, p.stock + delta) }
          : p,
      ),
      flowLedger: [localRec, ...prev.flowLedger],
    }));

    await onEnqueueOp('flow', action, {
      actor: activeRole,
      role: activeRole,
      unitName: mat.warehouseId,
      warehouseId: mat.warehouseId,
      materialId,
      delta,
      deltaLabel: localRec.deltaLabel,
      amountIdr: localRec.amountIdr,
      title: localRec.title,
      target: `${localRec.title} (${localRec.deltaLabel})`,
    });

    setToast(
      isOfflineMode
        ? `${localRec.title} tersimpan di antrean FIFO offline.`
        : `${localRec.title} berhasil disinkronkan ke Velo POS & Owner Hub.`,
    );
  }

  async function handleFinanceRetur() {
    const amount = Number(returAmount) || 0;
    if (!returTitle.trim() || amount <= 0) return;
    const now = new Date().toISOString();
    const rec: FlowLedgerRecord = {
      id: `FLW-${Date.now().toString().slice(-6)}`,
      opId: `op-fin-${Date.now()}`,
      warehouseId: 'br-pusat',
      type: 'retur',
      title: returTitle.trim(),
      actor: 'finance_velo',
      role: activeRole,
      deltaLabel: 'Retur / Tagihan',
      amountIdr: amount,
      status: 'settled',
      createdAt: now,
    };

    onUpdateOpsState((prev) => ({
      ...prev,
      flowLedger: [rec, ...prev.flowLedger],
    }));

    await onEnqueueOp('flow', 'retur', {
      actor: 'finance_velo',
      role: activeRole,
      unitName: 'Gudang Pusat FnB',
      warehouseId: 'br-pusat',
      amountIdr: amount,
      title: rec.title,
      target: `${rec.title} (Rp ${amount.toLocaleString('id-ID')})`,
    });

    setToast(`Catatan Finance "${rec.title}" dikirim ke antrean sinkron.`);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#F6F8FC] rounded-2xl p-3 border border-slate-200">
        <div className="flex flex-wrap gap-1.5">
          {FLOW_ROLES.map((r) => (
            <button
              key={r.role}
              type="button"
              onClick={() => setActiveRole(r.role)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                activeRole === r.role
                  ? 'bg-[#4E65FF] text-white'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="flex gap-1.5">
          {(['all', 'fnb', 'retail', 'bengkel'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setWarehouseCat(cat)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase cursor-pointer ${
                warehouseCat === cat
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600'
              }`}
            >
              {cat === 'all' ? 'Semua Gudang' : cat}
            </button>
          ))}
        </div>
      </div>

      {lowStockCount > 0 && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            <strong>Peringatan Stok:</strong> Terdapat <strong>{lowStockCount}</strong> item bahan baku / SKU gudang berada di bawah batas minimum.
          </span>
        </div>
      )}

      {toast && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {activeRole === 'flow_finance' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Keterangan Retur / Pembayaran Tagihan
            </label>
            <input
              value={returTitle}
              onChange={(e) => setReturTitle(e.target.value)}
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Nominal (Rp)</label>
            <input
              type="number"
              value={returAmount}
              onChange={(e) => setReturAmount(e.target.value)}
              className="w-36 px-3 py-1.5 rounded-xl border border-slate-200 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={handleFinanceRetur}
            className="px-4 py-2 rounded-xl bg-[#4E65FF] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Receipt className="w-3.5 h-3.5" /> Catat Finance
          </button>
        </div>
      )}

      {/* Inventory & BOM Materials */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
          Inventori Gudang &amp; Bahan Baku Resep (Terhubung ke Velo POS)
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-100 text-slate-500">
            <tr>
              <th className="px-4 py-2.5">SKU &amp; Nama Item</th>
              <th className="px-4 py-2.5">Tipe</th>
              <th className="px-4 py-2.5">Stok Gudang</th>
              <th className="px-4 py-2.5 text-right">Opname / Restock</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleMaterials.map((m) => (
              <tr key={m.id}>
                <td className="px-4 py-2.5">
                  <div className="font-bold text-slate-900">{m.name}</div>
                  <div className="text-[11px] font-mono text-slate-400">{m.sku}</div>
                </td>
                <td className="px-4 py-2.5 uppercase font-bold text-[11px] text-[#4E65FF]">
                  {m.category}
                </td>
                <td className="px-4 py-2.5">
                  <span
                    className={`font-bold ${
                      m.stock <= m.minStock ? 'text-rose-600' : 'text-emerald-600'
                    }`}
                  >
                    {m.stock.toLocaleString('id-ID')} {m.unit}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-right space-x-2">
                  <input
                    type="number"
                    value={adjustQty[m.id] ?? (m.category === 'fnb' ? 100 : 5)}
                    onChange={(e) =>
                      setAdjustQty((prev) => ({ ...prev, [m.id]: Number(e.target.value) }))
                    }
                    className="w-20 px-2 py-1 rounded-lg border border-slate-200 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleStockMutation(
                        m.id,
                        'restock',
                        adjustQty[m.id] ?? (m.category === 'fnb' ? 100 : 5),
                      )
                    }
                    className="px-2.5 py-1 rounded-lg bg-[#4E65FF] text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <PackagePlus className="w-3 h-3" /> Restock
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleStockMutation(
                        m.id,
                        'opname',
                        -(adjustQty[m.id] ?? (m.category === 'fnb' ? 100 : 5)),
                      )
                    }
                    className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" /> Koreksi (-)
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Ledger */}
      {opsState.flowLedger.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
            Mutasi Stok &amp; Keuangan Gudang Terbaru
          </div>
          <div className="divide-y divide-slate-100">
            {opsState.flowLedger.slice(0, 8).map((l) => (
              <div key={l.id} className="px-4 py-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold">{l.title}</div>
                  <div className="text-[11px] text-slate-500">
                    {l.actor} &bull; {l.deltaLabel}
                  </div>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-[10px] font-bold uppercase">
                  {l.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
