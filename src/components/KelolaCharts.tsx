import React, { useState } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import XLSX from 'xlsx-js-style';
import { formatIdr } from '../../packages/shared/src/pricing';
import type { CellColorSpec } from '../utils/reportBuilders';

interface HubChartPoint {
  label: string;
  posRevenue: number;
  flowStockValue: number;
}

export function KelolaRevenueChart({ data }: { data: HubChartPoint[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = Math.max(
    1,
    ...data.flatMap((d) => [d.posRevenue, d.flowStockValue]),
  );

  return (
    <div className="bg-white rounded-2xl border border-slate-100 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Performa Penjualan POS &amp; Mutasi Stok Flow
          </h3>
          <p className="text-xs text-slate-500">
            Data agregasi 6 hari terakhir dari seluruh cabang aktif
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#4E65FF]" />
            Omzet POS
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#93C5FD]" />
            Mutasi BOM Flow
          </span>
        </div>
      </div>

      <div className="grid grid-cols-6 gap-3 items-end h-44 pt-4">
        {data.map((point, idx) => {
          const posPct = Math.max(12, Math.round((point.posRevenue / maxVal) * 100));
          const flowPct = Math.max(10, Math.round((point.flowStockValue / maxVal) * 100));
          const isHovered = hoveredIdx === idx;
          return (
            <div
              key={point.label}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="relative flex flex-col items-center h-full justify-end group"
            >
              {isHovered && (
                <div className="absolute -top-9 z-10 whitespace-nowrap rounded-lg bg-[#1E3A8A] px-2.5 py-1 text-[11px] font-medium text-white shadow-md tabular-nums">
                  {formatIdr(point.posRevenue)}
                </div>
              )}
              <div className="w-full flex items-end justify-center gap-1.5 h-32">
                <div
                  style={{ height: `${posPct}%` }}
                  className={`w-4 rounded-t-md transition-all duration-200 ${
                    isHovered ? 'bg-[#3B52EE]' : 'bg-[#4E65FF]'
                  }`}
                />
                <div
                  style={{ height: `${flowPct}%` }}
                  className="w-4 rounded-t-md bg-[#BFDBFE] transition-all duration-200"
                />
              </div>
              <span className="mt-2 text-xs font-medium text-slate-500">
                {point.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface SubsMonthlyPoint {
  month: string;
  trials: number;
  paid: number;
  revenueMillions: number;
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  return d;
}

export function SubsSplineChart({ series }: { series: SubsMonthlyPoint[] }) {
  const [selectedIdx, setSelectedIdx] = useState<number>(Math.min(2, Math.max(0, series.length - 1)));
  const width = 560;
  const height = 210;
  const padL = 42;
  const padR = 24;
  const padT = 24;
  const padB = 34;

  const maxY = Math.max(
    40,
    ...series.flatMap((s) => [s.trials, s.paid]),
  );
  const stepX = series.length > 1 ? (width - padL - padR) / (series.length - 1) : 0;

  const trialPts = series.map((s, idx) => ({
    x: padL + idx * stepX,
    y: padT + (1 - s.trials / maxY) * (height - padT - padB),
  }));

  const paidPts = series.map((s, idx) => ({
    x: padL + idx * stepX,
    y: padT + (1 - s.paid / maxY) * (height - padT - padB),
  }));

  const activePoint = series[selectedIdx] ?? series[0];
  const activeCoord = trialPts[selectedIdx] ?? trialPts[0];

  const yTicks = [0, Math.round(maxY * 0.25), Math.round(maxY * 0.5), Math.round(maxY * 0.75), maxY];

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-52 overflow-visible select-none"
        role="img"
        aria-label="Grafik Konversi Trial dan Lisensi Berbayar"
      >
        {yTicks.map((tick) => {
          const y = padT + (1 - tick / maxY) * (height - padT - padB);
          return (
            <g key={tick}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="#E2E8F0"
                strokeDasharray="3 4"
                strokeWidth="1"
              />
              <text
                x={padL - 10}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-400 text-[11px] tabular-nums"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {activeCoord && (
          <line
            x1={activeCoord.x}
            y1={padT}
            x2={activeCoord.x}
            y2={height - padB}
            stroke="#94A3B8"
            strokeDasharray="3 3"
            strokeWidth="1.2"
          />
        )}

        <path
          d={buildSmoothPath(trialPts)}
          fill="none"
          stroke="#1E3A8A"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d={buildSmoothPath(paidPts)}
          fill="none"
          stroke="#2563EB"
          strokeWidth="2.5"
          strokeLinecap="round"
        />

        {series.map((s, idx) => {
          const pt = trialPts[idx];
          const pp = paidPts[idx];
          const isSelected = idx === selectedIdx;
          return (
            <g
              key={s.month}
              className="cursor-pointer"
              onClick={() => setSelectedIdx(idx)}
              onMouseEnter={() => setSelectedIdx(idx)}
            >
              <rect
                x={pt.x - 18}
                y={padT}
                width={36}
                height={height - padT - padB + 22}
                fill="transparent"
              />
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isSelected ? 5 : 3}
                fill={isSelected ? '#FFFFFF' : '#1E3A8A'}
                stroke="#1E3A8A"
                strokeWidth="2.5"
              />
              <circle
                cx={pp.x}
                cy={pp.y}
                r={isSelected ? 5 : 3}
                fill={isSelected ? '#FFFFFF' : '#2563EB'}
                stroke="#2563EB"
                strokeWidth="2.5"
              />
              <text
                x={pt.x}
                y={height - 10}
                textAnchor="middle"
                className={`text-[11px] ${
                  isSelected ? 'fill-blue-700 font-semibold' : 'fill-slate-400'
                }`}
              >
                {s.month}
              </text>
            </g>
          );
        })}

        {activeCoord && activePoint && (
          <g
            transform={`translate(${Math.min(width - 170, Math.max(padL, activeCoord.x + 12))}, ${Math.max(18, activeCoord.y - 16)})`}
          >
            <rect width="152" height="44" rx="8" fill="#1E40AF" />
            <text x="12" y="18" className="fill-blue-200 text-[10px] font-medium">
              {activePoint.month} · {activePoint.trials} Trial / {activePoint.paid} Paid
            </text>
            <text x="12" y="34" className="fill-white text-[12px] font-bold tabular-nums">
              Rp {(activePoint.revenueMillions * 1_000_000).toLocaleString('id-ID')}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

export function SubsMiniSparkline() {
  return (
    <svg viewBox="0 0 120 38" className="w-28 h-9" aria-hidden="true">
      <path
        d="M4 32 C 18 32, 22 10, 36 16 C 50 22, 54 6, 68 18 C 82 30, 92 8, 116 26"
        fill="none"
        stroke="#1D4ED8"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <circle cx="68" cy="18" r="3" fill="#2563EB" />
    </svg>
  );
}

export interface DonutGaugeItem {
  label: string;
  pct: number;
  sublabel: string;
}

export function SubsDonutGauges({ items }: { items: DonutGaugeItem[] }) {
  const radius = 24;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-4 pt-1">
      {items.slice(0, 6).map((item) => {
        const clamped = Math.max(0, Math.min(100, Math.round(item.pct)));
        const offset = circumference - (clamped / 100) * circumference;
        return (
          <div key={item.label} className="flex flex-col items-center text-center gap-1.5">
            <div className="relative w-16 h-16 flex items-center justify-center">
              <svg viewBox="0 0 64 64" className="w-16 h-16 -rotate-90">
                <circle
                  cx="32"
                  cy="32"
                  r={radius}
                  fill="none"
                  stroke="#E5EAFA"
                  strokeWidth="6"
                />
                <circle
                  cx="32"
                  cy="32"
                  r={radius}
                  fill="none"
                  stroke="#4258A8"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={offset}
                />
              </svg>
              <span className="absolute text-xs font-bold text-slate-900 tabular-nums">
                {clamped}%
              </span>
            </div>
            <div className="text-[11px] font-semibold text-slate-700 leading-tight">
              {item.label}
            </div>
            <div className="text-[10px] text-slate-400 leading-tight">
              {item.sublabel}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export interface ExportReportOptions {
  cellStyles?: Record<string, CellColorSpec>;
  summaryRows?: Array<[string, string | number]>;
  extraPdfLines?: string[];
  accentHex?: string;
}

export function downloadExcelReport(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  options?: ExportReportOptions,
) {
  const safeName = filename.replace(/\.csv$/i, '').replace(/\.xlsx?$/i, '') + '.xlsx';
  const summaryRows = options?.summaryRows ?? [];
  const headerRowIndex = summaryRows.length > 0 ? summaryRows.length + 1 : 0;

  const aoa: Array<Array<string | number>> = [];
  if (summaryRows.length > 0) {
    summaryRows.forEach(([k, v]) => aoa.push([k, v]));
    aoa.push([]);
  }
  aoa.push(headers);
  rows.forEach((r) => aoa.push(r));

  const worksheet = XLSX.utils.aoa_to_sheet(aoa);
  const accentHex = (options?.accentHex ?? '3E53A0').replace('#', '');

  // Style summary block
  for (let r = 0; r < summaryRows.length; r += 1) {
    const labelAddr = XLSX.utils.encode_cell({ r, c: 0 });
    const valAddr = XLSX.utils.encode_cell({ r, c: 1 });
    if (worksheet[labelAddr]) {
      worksheet[labelAddr].s = {
        font: { bold: true, color: { rgb: '1E293B' }, sz: 10 },
        fill: { fgColor: { rgb: 'F1F5F9' } },
      };
    }
    if (worksheet[valAddr]) {
      worksheet[valAddr].s = {
        font: { bold: true, color: { rgb: accentHex }, sz: 10 },
        fill: { fgColor: { rgb: 'F8FAFC' } },
      };
    }
  }

  // Style table header row
  for (let c = 0; c < headers.length; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: headerRowIndex, c });
    if (worksheet[addr]) {
      worksheet[addr].s = {
        font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 10 },
        fill: { fgColor: { rgb: accentHex } },
        alignment: { horizontal: 'center', vertical: 'center' },
      };
    }
  }

  // Style body rows & apply semantic cellColors (e.g. Tipe & Pengguna Baru/Lama)
  const styles = options?.cellStyles ?? {};
  rows.forEach((_row, rIdx) => {
    const sheetRow = headerRowIndex + 1 + rIdx;
    for (let cIdx = 0; cIdx < headers.length; cIdx += 1) {
      const addr = XLSX.utils.encode_cell({ r: sheetRow, c: cIdx });
      const cell = worksheet[addr];
      if (!cell) continue;
      const spec = styles[`${rIdx}:${cIdx}`];
      if (spec) {
        cell.s = {
          font: {
            bold: spec.bold ?? true,
            color: { rgb: spec.textHex.replace('#', '') },
            sz: 10,
          },
          fill: { fgColor: { rgb: spec.fillHex.replace('#', '') } },
          alignment: { vertical: 'center' },
        };
      } else {
        cell.s = {
          font: { color: { rgb: '1E293B' }, sz: 10 },
          fill: { fgColor: { rgb: rIdx % 2 === 1 ? 'F8FAFC' : 'FFFFFF' } },
          alignment: { vertical: 'center' },
        };
      }
    }
  });

  worksheet['!cols'] = headers.map((header, colIdx) => {
    const summaryWidth =
      colIdx === 0 || colIdx === 1
        ? Math.max(0, ...summaryRows.map((sr) => String(sr[colIdx] ?? '').length))
        : 0;
    const maxLen = Math.max(
      header.length,
      summaryWidth,
      ...rows.map((r) => String(r[colIdx] ?? '').length),
    );
    return { wch: Math.min(46, Math.max(13, maxLen + 4)) };
  });

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31) || 'Laporan');
  XLSX.writeFile(workbook, safeName);
}

export function downloadPdfReport(
  filename: string,
  title: string,
  subtitle: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  accentColor: [number, number, number] = [78, 101, 255],
  options?: ExportReportOptions,
) {
  const safeName = filename.replace(/\.pdf$/i, '') + '.pdf';
  const doc = new jsPDF({
    orientation: headers.length > 5 ? 'landscape' : 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(title, 40, 42);

  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(subtitle, 40, 58, { maxWidth: headers.length > 5 ? 760 : 510 });

  let cursorY = 74;
  if (options?.extraPdfLines && options.extraPdfLines.length > 0) {
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    for (const line of options.extraPdfLines) {
      doc.text(line, 40, cursorY, { maxWidth: headers.length > 5 ? 760 : 510 });
      cursorY += 13;
    }
  }

  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Dicetak: ${new Date().toLocaleString('id-ID')}`, 40, cursorY);

  const cellStyles = options?.cellStyles ?? {};

  autoTable(doc, {
    startY: cursorY + 14,
    head: [headers],
    body: rows.map((r) => r.map((cell) => String(cell ?? ''))),
    styles: { fontSize: 8, cellPadding: 5, textColor: [30, 41, 59] },
    headStyles: { fillColor: accentColor, textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 36, right: 36 },
    didParseCell: (hookData) => {
      if (hookData.section === 'body') {
        const spec = cellStyles[`${hookData.row.index}:${hookData.column.index}`];
        if (spec) {
          hookData.cell.styles.fillColor = spec.fillRgb;
          hookData.cell.styles.textColor = spec.textRgb;
          if (spec.bold !== false) {
            hookData.cell.styles.fontStyle = 'bold';
          }
        }
      }
    },
  });

  doc.save(safeName);
}
