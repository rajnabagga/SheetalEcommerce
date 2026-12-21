"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Modal } from "@/components/admin/ui";
import { moveItemById } from "@/lib/admin-operations";
import { getAuthData, putAuthData } from "@/lib/auth-client";

type OrderProduct = { id: string; name: string; status: string; sortOrder: number | null };

export function ProductOrderDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [products, setProducts] = useState<OrderProduct[] | null>(null);
  const [expected, setExpected] = useState<{ id: string; sortOrder: number | null }[]>([]);
  const [selected, setSelected] = useState("");
  const [position, setPosition] = useState("1");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const savingRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await getAuthData<OrderProduct[]>("/products/manage/order");
      setProducts(data);
      setExpected(data.map(({ id, sortOrder }) => ({ id, sortOrder })));
      setSelected(data[0]?.id ?? "");
      setPosition("1");
    } catch (caught) {
      setProducts(null);
      setError(caught instanceof Error ? caught.message : "Could not load product order.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void load();
  }, [load]);

  const changed = products?.some((product, index) => product.id !== expected[index]?.id) ?? false;

  function move(from: string, to: string) {
    setProducts((current) => current && moveItemById(current, from, to));
    setError("");
  }

  function moveToPosition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = Number(position);
    if (!products || !selected || !Number.isInteger(target) || target < 1 || target > products.length) {
      setError("Enter a valid product position.");
      return;
    }
    move(selected, products[target - 1].id);
  }

  async function save() {
    if (!products || !changed || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      await putAuthData("/products/manage/order", { items: products.map(({ id }) => id), expected });
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? `${caught.message} Reload the order before trying again.` : "Could not save product order. Reload the order before trying again.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal title="Reorder products" description="Reorder the complete catalog, including products on other pages. Featured storefront listings use this order." onClose={onClose} closeDisabled={saving} width="max-w-3xl">
      <div className="space-y-4 p-5 sm:p-6">
        <p className="text-xs text-[#778296]">Drag a handle, use the move buttons, or choose a product and position. Save to apply the changes.</p>
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        {loading ? <p role="status" className="text-sm text-[#667085]">Loading product order…</p> : !products ? (
          <button type="button" onClick={() => void load()} className="text-sm underline">Retry</button>
        ) : products.length === 0 ? <p className="text-sm text-[#667085]">No products to reorder.</p> : (
          <>
            <form onSubmit={moveToPosition} className="flex flex-wrap items-end gap-3">
              <label className="min-w-[180px] flex-1 text-xs font-medium text-[#526783]">Product
                <select disabled={saving} value={selected} onChange={(event) => setSelected(event.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-[#e3e7ed] bg-white px-3 text-sm">
                  {products.map((product) => <option key={product.id} value={product.id}>{product.name} ({product.status.toLowerCase()})</option>)}
                </select>
              </label>
              <label className="text-xs font-medium text-[#526783]">Position
                <input type="number" min={1} max={products.length} required disabled={saving} value={position} onChange={(event) => setPosition(event.target.value)} className="mt-1 block h-10 w-24 rounded-lg border border-[#e3e7ed] px-3 text-sm" />
              </label>
              <button type="submit" disabled={saving} className="h-10 rounded-lg border border-[#e3e7ed] px-4 text-sm font-medium disabled:opacity-40">Move</button>
              <button type="button" disabled={saving} onClick={() => void load()} className="h-10 rounded-lg border border-[#e3e7ed] px-4 text-sm font-medium disabled:opacity-40">Reload order</button>
            </form>
            <ul className="max-h-[45vh] overflow-y-auto rounded-xl border border-[#e8ebf0]">
              {products.map((product, index) => (
                <li key={product.id}
                  onDragOver={(event) => {
                    if (dragId && !saving) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; setOverId(product.id); }
                  }}
                  onDrop={(event) => {
                    if (!dragId || saving) return;
                    event.preventDefault();
                    move(dragId, product.id);
                    setDragId(null);
                    setOverId(null);
                  }}
                  className={`flex items-center gap-3 border-b border-[#edf0f4] px-3 py-2 last:border-b-0 ${dragId === product.id ? "opacity-40" : ""} ${overId === product.id && dragId !== product.id ? "bg-[#f0f3ff]" : ""}`}>
                  <button type="button" draggable={!saving} disabled={saving} aria-label={`Drag to reorder ${product.name}`}
                    onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", product.id); setDragId(product.id); }}
                    onDragEnd={() => { setDragId(null); setOverId(null); }}
                    className="cursor-grab px-1 text-lg text-[#71839f] active:cursor-grabbing disabled:opacity-40">⋮⋮</button>
                  <span className="w-8 shrink-0 text-right text-xs text-[#98a2b3]">{index + 1}</span>
                  <span className="min-w-0 flex-1 text-sm font-medium text-[#283548]">{product.name} <span className="text-xs font-normal text-[#98a2b3]">({product.status.toLowerCase()})</span></span>
                  <button type="button" disabled={saving || index === 0} aria-label={`Move ${product.name} up`} onClick={() => move(product.id, products[index - 1].id)} className="rounded border border-[#e3e7ed] px-2 py-1 text-xs disabled:opacity-30">↑</button>
                  <button type="button" disabled={saving || index === products.length - 1} aria-label={`Move ${product.name} down`} onClick={() => move(product.id, products[index + 1].id)} className="rounded border border-[#e3e7ed] px-2 py-1 text-xs disabled:opacity-30">↓</button>
                </li>
              ))}
            </ul>
            <div className="flex justify-end gap-3">
              <button type="button" disabled={saving} onClick={onClose} className="rounded-lg border border-[#e3e7ed] px-4 py-2 text-sm disabled:opacity-40">Cancel</button>
              <button type="button" disabled={!changed || saving} onClick={() => void save()} className="rounded-lg bg-[#273c31] px-4 py-2 text-sm font-medium text-white disabled:opacity-40">{saving ? "Saving…" : "Save order"}</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
