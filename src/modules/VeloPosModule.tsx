import React, { useMemo, useState } from 'react';
import {
  Barcode,
  CheckCircle2,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import type {
  ModuleOpsState,
  PosCatalogItem,
  PosSaleRecord,
  UserRole,
  VeloModuleId,
} from '../../packages/shared/src/types';

interface VeloPosModuleProps {
  opsState: ModuleOpsState;
  isOfflineMode: boolean;
  onEnqueueOp: (
    module: VeloModuleId,
    action: string,
    payload: Record<string, unknown>,
  ) => Promise<void>;
  onUpdateOpsState: (updater: (prev: ModuleOpsState) => ModuleOpsState) => void;
}

export function VeloPosModule({
  opsState,
  isOfflineMode,
  onEnqueueOp,
  onUpdateOpsState,
}: VeloPosModuleProps) {
  const [activeRole, setActiveRole] = useState<'pos_kasir' | 'pos_admin'>('pos_kasir');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'fnb' | 'retail' | 'bengkel'>('all');
  const [paymentMethod, setPaymentMethod] = useState<PosSaleRecord['paymentMethod']>('Tunai');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [lastReceipt, setLastReceipt] = useState<PosSaleRecord | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  function getAvailableStock(product: PosCatalogItem): number {
    if (typeof product.stock === 'number') return product.stock;
    if (!product.bomRecipe || product.bomRecipe.length === 0) return 999;
    let maxMake = 999;
    for (const ing of product.bomRecipe) {
      const mat = opsState.materials.find((m) => m.id === ing.materialId);
      if (!mat) return 0;
      maxMake = Math.min(maxMake, Math.floor(mat.stock / ing.qtyPerUnit));
    }
    return maxMake;
  }

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return opsState.products.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [opsState.products, search, categoryFilter]);

  const cartItems = Object.entries(cart)
    .filter(([, qty]) => qty > 0)
    .map(([id, qty]) => ({
      product: opsState.products.find((p) => p.id === id)!,
      qty,
    }))
    .filter((x) => Boolean(x.product));

  const cartTotal = cartItems.reduce((sum, x) => sum + x.product.priceIdr * x.qty, 0);

  async function handleCheckout() {
    if (cartItems.length === 0) return;
    const now = new Date().toISOString();
    const saleItems = cartItems.map((c) => ({
      productId: c.product.id,
      name: c.product.name,
      qty: c.qty,
      priceIdr: c.product.priceIdr,
    }));

    const localSale: PosSaleRecord = {
      id: `TRX-${Date.now().toString().slice(-6)}`,
      opId: `op-pos-${Date.now()}`,
      branchId: 'br-pusat',
      branchName: 'Cabang Kemang',
      cashier: activeRole === 'pos_kasir' ? 'kasir_pusat' : 'admin_pos',
      paymentMethod,
      totalIdr: cartTotal,
      items: saleItems,
      status: 'completed',
      createdAt: now,
    };

    // Optimistic local state update (works 100% offline!)
    onUpdateOpsState((prev) => {
      const nextProducts = prev.products.map((p) => {
        const sold = saleItems.find((s) => s.productId === p.id);
        if (!sold || typeof p.stock !== 'number') return p;
        return { ...p, stock: Math.max(0, p.stock - sold.qty) };
      });
      const nextMaterials = prev.materials.map((m) => {
        let deduct = 0;
        for (const sold of saleItems) {
          const prod = prev.products.find((p) => p.id === sold.productId);
          const ing = prod?.bomRecipe?.find((b) => b.materialId === m.id);
          if (ing) deduct += ing.qtyPerUnit * sold.qty;
        }
        return deduct > 0 ? { ...m, stock: Math.max(0, m.stock - deduct), updatedAt: now } : m;
      });
      return {
        ...prev,
        products: nextProducts,
        materials: nextMaterials,
        sales: [localSale, ...prev.sales],
      };
    });

    await onEnqueueOp('pos', 'checkout', {
      actor: activeRole === 'pos_kasir' ? 'kasir_pusat' : 'admin_pos',
      role: activeRole as UserRole,
      unitName: 'Cabang Kemang',
      branchId: 'br-pusat',
      warehouseId: 'br-pusat',
      paymentMethod,
      totalIdr: cartTotal,
      items: saleItems,
      target: `${localSale.id} (Rp ${cartTotal.toLocaleString('id-ID')})`,
    });

    setLastReceipt(localSale);
    setCart({});
    setToast(
      isOfflineMode
        ? `Transaksi ${localSale.id} tersimpan OFFLINE ke antrean FIFO (stok lokal & resep BOM terpotong).`
        : `Transaksi ${localSale.id} berhasil & stok Velo Flow terpotong otomatis.`,
    );
  }

  async function handleCancelRequest(sale: PosSaleRecord) {
    onUpdateOpsState((prev) => ({
      ...prev,
      sales: prev.sales.map((s) =>
        s.id === sale.id ? { ...s, status: 'cancel_requested' } : s,
      ),
    }));
    await onEnqueueOp('pos', 'cancel_request', {
      actor: activeRole,
      role: activeRole,
      unitName: sale.branchName,
      saleId: sale.id,
      amountLabel: `Rp ${sale.totalIdr.toLocaleString('id-ID')}`,
      target: `Ajukan Batal ${sale.id}`,
    });
    setToast(`Pengajuan batal ${sale.id} dikirim ke tab Approval Owner Hub.`);
  }

  return (
    <div className="space-y-4">
      {/* Role & Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#F6F8FC] rounded-2xl p-3 border border-slate-200">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-600">Role Aktif (1 Layar Multi-Role):</span>
          <button
            type="button"
            onClick={() => setActiveRole('pos_kasir')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
              activeRole === 'pos_kasir'
                ? 'bg-[#4E65FF] text-white'
                : 'bg-white text-slate-600 border border-slate-200'
            }`}
          >
            Kasir POS
          </button>
          <button
            type="button"
            onClick={() => setActiveRole('pos_admin')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
              activeRole === 'pos_admin'
                ? 'bg-[#4E65FF] text-white'
                : 'bg-white text-slate-600 border border-slate-200'
            }`}
          >
            Admin Cabang &amp; Riwayat
          </button>
        </div>

        <div className="text-[11px] font-semibold text-slate-500">
          {isOfflineMode
            ? 'Mode Offline: Checkout masuk antrean FIFO lokal'
            : 'Online: Checkout langsung potong stok/BOM di Velo Flow'}
        </div>
      </div>

      {toast && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {activeRole === 'pos_kasir' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Catalog */}
          <div className="lg:col-span-2 space-y-3">
            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari menu atau scan barcode (mis. 8991001001)..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                />
              </div>
              {(['all', 'fnb', 'retail', 'bengkel'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold uppercase cursor-pointer ${
                    categoryFilter === cat
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-600'
                  }`}
                >
                  {cat === 'all' ? 'Semua' : cat}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {filteredProducts.map((p) => {
                const avail = getAvailableStock(p);
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={avail <= 0}
                    onClick={() =>
                      setCart((prev) => ({
                        ...prev,
                        [p.id]: Math.min(avail, (prev[p.id] || 0) + 1),
                      }))
                    }
                    className="rounded-2xl border border-slate-200 bg-white p-3.5 text-left hover:border-[#4E65FF] transition disabled:opacity-45 cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-400">
                      <span>{p.category}</span>
                      <span className="inline-flex items-center gap-0.5 font-mono">
                        <Barcode className="w-3 h-3" /> {p.barcode.slice(-4)}
                      </span>
                    </div>
                    <div className="font-bold text-xs text-slate-900 mt-1 line-clamp-2">{p.name}</div>
                    <div className="text-sm font-extrabold text-[#4E65FF] mt-2">
                      Rp {p.priceIdr.toLocaleString('id-ID')}
                    </div>
                    <div className={`text-[11px] font-semibold mt-1 ${avail <= 5 ? 'text-amber-600' : 'text-emerald-600'}`}>
                      {p.bomRecipe && typeof p.stock !== 'number'
                        ? `Porsi BOM: ${avail}`
                        : `Stok: ${avail}`}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Cart */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 font-bold text-sm pb-3 border-b border-slate-100">
                <ShoppingCart className="w-4 h-4 text-[#4E65FF]" /> Keranjang Kasir
              </div>

              {cartItems.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">
                  Ketuk menu atau scan barcode untuk menambahkan item.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 my-2">
                  {cartItems.map(({ product, qty }) => (
                    <div key={product.id} className="py-2.5 flex items-center justify-between text-xs">
                      <div className="min-w-0 pr-2">
                        <div className="font-bold truncate">{product.name}</div>
                        <div className="text-slate-500">
                          Rp {(product.priceIdr * qty).toLocaleString('id-ID')}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setCart((p) => ({ ...p, [product.id]: Math.max(0, qty - 1) }))
                          }
                          className="w-6 h-6 rounded-lg border border-slate-200 flex items-center justify-center cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-5 text-center font-bold">{qty}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setCart((p) => ({
                              ...p,
                              [product.id]: Math.min(getAvailableStock(product), qty + 1),
                            }))
                          }
                          className="w-6 h-6 rounded-lg border border-slate-200 flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setCart((p) => ({ ...p, [product.id]: 0 }))}
                          className="text-rose-500 ml-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-3 pt-3 border-t border-slate-100">
              <div className="grid grid-cols-4 gap-1.5">
                {(['Tunai', 'QRIS', 'Transfer', 'EDC'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                      paymentMethod === m
                        ? 'bg-[#4E65FF] text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <div className="flex justify-between items-center text-sm font-extrabold">
                <span>Total Bayar</span>
                <span className="text-[#4E65FF]">Rp {cartTotal.toLocaleString('id-ID')}</span>
              </div>
              <button
                type="button"
                disabled={cartItems.length === 0}
                onClick={handleCheckout}
                className="w-full py-2.5 rounded-xl bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                Bayar &amp; Potong Stok Otomatis
              </button>

              {lastReceipt && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-[11px] flex items-center justify-between">
                  <div>
                    <div className="font-bold text-slate-800">Struk {lastReceipt.id}</div>
                    <div className="text-slate-500">
                      {lastReceipt.paymentMethod} &bull; Rp {lastReceipt.totalIdr.toLocaleString('id-ID')}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[#4E65FF] font-bold">
                    <Printer className="w-3.5 h-3.5" /> Siap Cetak 58mm
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Admin POS View */
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
            Riwayat Transaksi Cabang (Ajukan Batal ke Approval Owner Hub)
          </div>
          {opsState.sales.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-400">
              Belum ada transaksi pada sesi ini. Lakukan checkout di tab Kasir POS.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">ID Struk</th>
                  <th className="px-4 py-2.5">Metode</th>
                  <th className="px-4 py-2.5">Total</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Aksi Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {opsState.sales.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-2.5 font-mono font-bold">{s.id}</td>
                    <td className="px-4 py-2.5">{s.paymentMethod}</td>
                    <td className="px-4 py-2.5 font-bold">Rp {s.totalIdr.toLocaleString('id-ID')}</td>
                    <td className="px-4 py-2.5 uppercase font-bold text-[10px]">{s.status}</td>
                    <td className="px-4 py-2.5 text-right">
                      {s.status === 'completed' && (
                        <button
                          type="button"
                          onClick={() => handleCancelRequest(s)}
                          className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-600 font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Ajukan Batal
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
