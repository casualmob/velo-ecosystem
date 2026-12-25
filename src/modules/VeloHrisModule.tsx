import React, { useState } from 'react';
import { CalendarClock, CheckCircle2, DollarSign, Users } from 'lucide-react';
import type { ModuleOpsState, VeloModuleId } from '../../packages/shared/src/types';

interface VeloHrisModuleProps {
  opsState: ModuleOpsState;
  isOfflineMode: boolean;
  onEnqueueOp: (
    module: VeloModuleId,
    action: string,
    payload: Record<string, unknown>,
  ) => Promise<void>;
  onUpdateOpsState: (updater: (prev: ModuleOpsState) => ModuleOpsState) => void;
}

const SHIFT_OPTIONS = [
  'Pagi (08:00-16:00)',
  'Sore (14:00-22:00)',
  'Full (09:00-17:00)',
  'Office (09:00-17:00)',
];

export function VeloHrisModule({
  opsState,
  isOfflineMode,
  onEnqueueOp,
  onUpdateOpsState,
}: VeloHrisModuleProps) {
  const [toast, setToast] = useState<string | null>(null);

  const totalPayrollIdr = opsState.employees.reduce(
    (sum, emp) => sum + Math.round((emp.baseSalaryIdr / 26) * Math.min(26, emp.presentDays)),
    0,
  );

  async function handleShiftChange(employeeId: string, shiftLabel: string) {
    const emp = opsState.employees.find((e) => e.id === employeeId);
    if (!emp) return;

    onUpdateOpsState((prev) => ({
      ...prev,
      employees: prev.employees.map((e) =>
        e.id === employeeId ? { ...e, shiftLabel } : e,
      ),
    }));

    await onEnqueueOp('hris', 'update_shift', {
      actor: 'hr_pusat',
      role: 'hris_admin',
      unitName: emp.branchName,
      employeeId,
      shiftLabel,
      target: `Update Shift ${emp.fullName} -> ${shiftLabel}`,
    });

    setToast(
      isOfflineMode
        ? `Perubahan shift ${emp.fullName} disimpan di antrean FIFO offline.`
        : `Shift ${emp.fullName} diperbarui ke ${shiftLabel}.`,
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-semibold">
            <Users className="w-4 h-4 text-[#4E65FF]" /> Karyawan Aktif
          </div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1">
            {opsState.employees.filter((e) => e.active).length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-semibold">
            <CalendarClock className="w-4 h-4 text-emerald-600" /> Log Absensi Masuk (ESS)
          </div>
          <div className="text-2xl font-extrabold text-emerald-600 mt-1">
            {opsState.attendances.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-semibold">
            <DollarSign className="w-4 h-4 text-amber-600" /> Estimasi Payroll Bulan Ini
          </div>
          <div className="text-xl font-extrabold text-slate-900 mt-1">
            Rp {totalPayrollIdr.toLocaleString('id-ID')}
          </div>
        </div>
      </div>

      {toast && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
          Manajemen Shift &amp; Rekap Kehadiran (Terhubung ke Velo ESS)
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-100 text-slate-500">
            <tr>
              <th className="px-4 py-2.5">Karyawan</th>
              <th className="px-4 py-2.5">Unit / Cabang</th>
              <th className="px-4 py-2.5">Hadir</th>
              <th className="px-4 py-2.5">Est. Gaji Pro-Rata</th>
              <th className="px-4 py-2.5 text-right">Jadwal Shift</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {opsState.employees.map((emp) => {
              const estPay = Math.round(
                (emp.baseSalaryIdr / 26) * Math.min(26, emp.presentDays),
              );
              return (
                <tr key={emp.id}>
                  <td className="px-4 py-2.5">
                    <div className="font-bold text-slate-900">{emp.fullName}</div>
                    <div className="text-[11px] font-mono text-slate-400">
                      {emp.username} &bull; {emp.role}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">{emp.branchName}</td>
                  <td className="px-4 py-2.5 font-bold text-emerald-600">
                    {emp.presentDays} hari
                  </td>
                  <td className="px-4 py-2.5 font-bold">
                    Rp {estPay.toLocaleString('id-ID')}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <select
                      value={emp.shiftLabel}
                      onChange={(e) => handleShiftChange(emp.id, e.target.value)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs bg-white"
                    >
                      {SHIFT_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
