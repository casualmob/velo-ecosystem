import React, { useEffect, useState } from 'react';
import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import type { ModuleOpsState, OfflineSyncOp, VeloModuleId } from '../../packages/shared/src/types';
import { VeloPosModule } from '../modules/VeloPosModule';
import { VeloFlowModule } from '../modules/VeloFlowModule';
import { VeloEssModule } from '../modules/VeloEssModule';
import { VeloAppIcon } from './VeloAppIcons';
import { veloFetch } from '../utils/veloApi';

const OPS_CACHE_KEY = 'velo_module_ops_cache_v1';

const INITIAL_OFFLINE_OPS_STATE: ModuleOpsState = {
  products: [
    {
      id: 'prd-kopsus',
      barcode: '8991001001',
      name: 'Es Kopi Susu Gula Aren',
      category: 'fnb',
      branchId: 'br-pusat',
      warehouseId: 'br-pusat',
      priceIdr: 22000,
      costPriceIdr: 7200,
      stock: null,
      bomRecipe: [
        { materialId: 'mat-kopi', qtyPerUnit: 18 },
        { materialId: 'mat-susu', qtyPerUnit: 120 },
      ],
    },
    {
      id: 'prd-americano',
      barcode: '8991001002',
      name: 'Iced Americano',
      category: 'fnb',
      branchId: 'br-pusat',
      warehouseId: 'br-pusat',
      priceIdr: 18000,
      costPriceIdr: 4400,
      stock: null,
      bomRecipe: [{ materialId: 'mat-kopi', qtyPerUnit: 20 }],
    },
    {
      id: 'prd-oli',
      barcode: '8992001001',
      name: 'Ganti Oli Mesin 1L',
      category: 'bengkel',
      branchId: 'br-bengkel',
      warehouseId: 'br-bengkel',
      priceIdr: 75000,
      costPriceIdr: 48000,
      stock: 18,
      bomRecipe: [{ materialId: 'mat-oli', qtyPerUnit: 1 }],
    },
    {
      id: 'prd-air',
      barcode: '8993001001',
      name: 'Air Mineral 600ml',
      category: 'retail',
      branchId: 'br-retail',
      warehouseId: 'br-retail',
      priceIdr: 5000,
      costPriceIdr: 2800,
      stock: 60,
      bomRecipe: [{ materialId: 'mat-air', qtyPerUnit: 1 }],
    },
  ],
  materials: [
    { id: 'mat-kopi', sku: 'RAW-KOP-01', name: 'Biji Kopi Arabica House', category: 'fnb', warehouseId: 'br-pusat', unit: 'gram', stock: 3500, minStock: 500, unitCostIdr: 220, updatedAt: new Date().toISOString() },
    { id: 'mat-susu', sku: 'RAW-SUS-02', name: 'Susu UHT Full Cream', category: 'fnb', warehouseId: 'br-pusat', unit: 'ml', stock: 9000, minStock: 1500, unitCostIdr: 22, updatedAt: new Date().toISOString() },
    { id: 'mat-oli', sku: 'BKL-OLI-01', name: 'Oli Mesin Sintetik 1L', category: 'bengkel', warehouseId: 'br-bengkel', unit: 'botol', stock: 18, minStock: 5, unitCostIdr: 48000, updatedAt: new Date().toISOString() },
    { id: 'mat-air', sku: 'RTL-AIR-01', name: 'Air Mineral 600ml (Dus)', category: 'retail', warehouseId: 'br-retail', unit: 'pcs', stock: 60, minStock: 12, unitCostIdr: 2800, updatedAt: new Date().toISOString() },
  ],
  sales: [],
  flowLedger: [],
  employees: [
    { id: 'emp-1', fullName: 'Rina Wijaya', username: 'kasir_pusat', role: 'pos_kasir', branchName: 'Cabang Kemang', shiftLabel: 'Pagi (08:00-16:00)', baseSalaryIdr: 3200000, presentDays: 22, active: true },
    { id: 'emp-2', fullName: 'Andi Pratama', username: 'crew_gudang', role: 'flow_crew', branchName: 'Gudang Pusat FnB', shiftLabel: 'Pagi (07:30-15:30)', baseSalaryIdr: 3400000, presentDays: 23, active: true },
  ],
  attendances: [],
};

interface StandaloneAppShellProps {
  mode: 'ops' | 'ess';
  isOfflineMode: boolean;
  onToggleOffline: () => void;
  pendingOps: OfflineSyncOp[];
  onEnqueueOp: (
    module: VeloModuleId,
    action: string,
    payload: Record<string, unknown>,
  ) => Promise<void>;
  onFlushQueue: () => Promise<void>;
}

export function StandaloneAppShell({
  mode,
  isOfflineMode,
  onToggleOffline,
  pendingOps,
  onEnqueueOp,
  onFlushQueue,
}: StandaloneAppShellProps) {
  const [opsTab, setOpsTab] = useState<'pos' | 'flow'>('pos');
  const [opsState, setOpsState] = useState<ModuleOpsState>(() => {
    try {
      const raw = localStorage.getItem(OPS_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ModuleOpsState;
        if (parsed.products?.length > 0 || parsed.employees?.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return INITIAL_OFFLINE_OPS_STATE;
  });

  useEffect(() => {
    try {
      localStorage.setItem(OPS_CACHE_KEY, JSON.stringify(opsState));
    } catch {
      // ignore
    }
  }, [opsState]);

  useEffect(() => {
    if (isOfflineMode) return;
    veloFetch('/api/modules/state')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { ok?: boolean; moduleOps?: ModuleOpsState } | null) => {
        if (d?.ok && d.moduleOps) setOpsState(d.moduleOps);
      })
      .catch(() => {
        // stay on local offline state
      });
  }, [isOfflineMode]);

  const pendingCount = pendingOps.filter((o) => o.status !== 'synced').length;

  return (
    <div className="min-h-screen bg-[#F4F6FB] text-slate-900 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <VeloAppIcon moduleId={mode === 'ess' ? 'ess' : opsTab} className="w-9 h-9" />
          <div>
            <h1 className="text-sm font-bold text-slate-900">
              {mode === 'ess' ? 'Velo ESS — Absensi Karyawan' : 'Velo Operations — POS & Gudang'}
            </h1>
            <p className="text-[11px] text-slate-500">
              {mode === 'ess' ? 'Face Recognition & GPS Geofence' : 'Offline-First SQLite & Sinkron FIFO'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {mode === 'ops' && (
            <div className="flex bg-slate-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setOpsTab('pos')}
                className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                  opsTab === 'pos' ? 'bg-[#4E65FF] text-white' : 'text-slate-600'
                }`}
              >
                Velo POS
              </button>
              <button
                type="button"
                onClick={() => setOpsTab('flow')}
                className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                  opsTab === 'flow' ? 'bg-[#4E65FF] text-white' : 'text-slate-600'
                }`}
              >
                Velo Flow
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleOffline}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 border cursor-pointer ${
              isOfflineMode
                ? 'bg-amber-50 text-amber-700 border-amber-200'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
            }`}
          >
            {isOfflineMode ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
            {isOfflineMode ? 'Offline' : 'Online'}
          </button>

          <button
            type="button"
            onClick={onFlushQueue}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#4E65FF] text-white inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Sync ({pendingCount})
          </button>
        </div>
      </header>

      <main className="max-w-5xl w-full mx-auto p-4 flex-1">
        {mode === 'ess' ? (
          <VeloEssModule
            opsState={opsState}
            isOfflineMode={isOfflineMode}
            onEnqueueOp={onEnqueueOp}
            onUpdateOpsState={setOpsState}
          />
        ) : opsTab === 'pos' ? (
          <VeloPosModule
            opsState={opsState}
            isOfflineMode={isOfflineMode}
            onEnqueueOp={onEnqueueOp}
            onUpdateOpsState={setOpsState}
          />
        ) : (
          <VeloFlowModule
            opsState={opsState}
            isOfflineMode={isOfflineMode}
            onEnqueueOp={onEnqueueOp}
            onUpdateOpsState={setOpsState}
          />
        )}
      </main>
    </div>
  );
}
