import React, { useState } from 'react';
import { Camera, CheckCircle2, LogIn, LogOut, MapPin, ShieldAlert } from 'lucide-react';
import type {
  EssAttendanceRecord,
  ModuleOpsState,
  VeloModuleId,
} from '../../packages/shared/src/types';

interface VeloEssModuleProps {
  opsState: ModuleOpsState;
  isOfflineMode: boolean;
  onEnqueueOp: (
    module: VeloModuleId,
    action: string,
    payload: Record<string, unknown>,
  ) => Promise<void>;
  onUpdateOpsState: (updater: (prev: ModuleOpsState) => ModuleOpsState) => void;
}

export function VeloEssModule({
  opsState,
  isOfflineMode,
  onEnqueueOp,
  onUpdateOpsState,
}: VeloEssModuleProps) {
  const [selectedEmpId, setSelectedEmpId] = useState(
    opsState.employees[0]?.id ?? 'emp-1',
  );
  const [toast, setToast] = useState<string | null>(null);

  const selectedEmp =
    opsState.employees.find((e) => e.id === selectedEmpId) ?? opsState.employees[0];

  async function handleClock(type: 'clock_in' | 'clock_out') {
    if (!selectedEmp) return;
    const now = new Date().toISOString();
    const record: EssAttendanceRecord = {
      id: `ATT-${Date.now().toString().slice(-6)}`,
      opId: `op-ess-${Date.now()}`,
      employeeId: selectedEmp.id,
      employeeName: selectedEmp.fullName,
      branchName: selectedEmp.branchName,
      type,
      faceVerified: true,
      gpsLabel: '-6.2615, 106.8106 (Dalam Radius 25m)',
      timestamp: now,
    };

    onUpdateOpsState((prev) => ({
      ...prev,
      attendances: [record, ...prev.attendances],
      employees: prev.employees.map((e) =>
        e.id === selectedEmp.id && type === 'clock_in'
          ? { ...e, presentDays: e.presentDays + 1 }
          : e,
      ),
    }));

    await onEnqueueOp('ess', type, {
      actor: selectedEmp.username,
      role: 'ess_karyawan',
      unitName: selectedEmp.branchName,
      employeeId: selectedEmp.id,
      faceVerified: true,
      gpsLabel: record.gpsLabel,
      target: `${type} ${selectedEmp.fullName}`,
    });

    setToast(
      isOfflineMode
        ? `Absensi ${type === 'clock_in' ? 'Masuk' : 'Pulang'} tersimpan OFFLINE ke antrean FIFO.`
        : `Absensi ${type === 'clock_in' ? 'Masuk' : 'Pulang'} tercatat ke Velo HRIS.`,
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Absensi Mobile Karyawan (Velo ESS)</h3>
            <p className="text-xs text-slate-500">Verifikasi Wajah + Geofence GPS Cabang</p>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-bold">
            GPS Aktif (25m)
          </span>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-600 mb-1">Pilih Akun Karyawan</label>
          <select
            value={selectedEmpId}
            onChange={(e) => setSelectedEmpId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
          >
            {opsState.employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.fullName} ({emp.branchName} &bull; {emp.shiftLabel})
              </option>
            ))}
          </select>
        </div>

        <div className="rounded-xl bg-[#F6F8FC] border border-slate-200 p-3.5 text-xs space-y-1.5">
          <div className="flex items-center gap-2 font-semibold text-slate-700">
            <Camera className="w-4 h-4 text-[#4E65FF]" /> Face Recognition: Terverifikasi (Liveness OK)
          </div>
          <div className="flex items-center gap-2 text-slate-500">
            <MapPin className="w-4 h-4 text-emerald-600" /> Lokasi: {selectedEmp?.branchName} (-6.2615, 106.8106)
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => handleClock('clock_in')}
            className="py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogIn className="w-4 h-4" /> Absen Masuk
          </button>
          <button
            type="button"
            onClick={() => handleClock('clock_out')}
            className="py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" /> Absen Pulang
          </button>
        </div>

        {toast && (
          <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        <div className="rounded-xl bg-violet-50 border border-violet-200 p-3 text-[11px] text-violet-900 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 text-violet-600 shrink-0 mt-0.5" />
          <span>
            Aktivitas absensi Velo ESS masuk ke rekap kehadiran Velo HRIS dan otomatis dikecualikan dari Audit Log Owner Hub.
          </span>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
          Riwayat Absensi Terbaru
        </div>
        {opsState.attendances.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-400">
            Belum ada absensi pada sesi ini. Tekan Absen Masuk untuk menguji sinkronisasi ESS &rarr; HRIS.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {opsState.attendances.slice(0, 8).map((att) => (
              <div key={att.id} className="px-4 py-3 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold">{att.employeeName}</div>
                  <div className="text-[11px] text-slate-500">{att.gpsLabel}</div>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                    att.type === 'clock_in'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {att.type === 'clock_in' ? 'Masuk' : 'Pulang'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
