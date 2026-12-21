"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { DataTable, Modal, PageHeading, Pagination, StatusPill } from "@/components/admin/ui";
import { ApiRequestError, getAuthData, getAuthPage, postAuthData } from "@/lib/auth-client";

type Location = { id: string; code: string; name: string; isActive: boolean };
type Stock = {
  id: string;
  variantId: string;
  locationId: string;
  quantityOnHand: number;
  quantityReserved: number;
  effectiveLowStockThreshold: number;
  location: Location;
  variant: { name: string; sku: string; product: { id: string; name: string } };
};
type Movement = {
  id: string;
  type: string;
  quantityChange: number;
  reason: string | null;
  referenceType: string | null;
  referenceId: string | null;
  createdAt: string;
  inventory: { variant: { name: string; sku: string; product: { name: string } }; location: Location };
  actor: { firstName: string | null; lastName: string | null; email: string | null } | null;
};
type AdjustmentType = "RESTOCK" | "ADJUSTMENT" | "RETURN" | "DAMAGED";
type Tab = "stock" | "history" | "locations";

const pageSize = 20;
const fieldClass = "h-10 w-full rounded-lg border border-[#dfe4eb] bg-white px-3 text-sm text-[#344054] focus:border-[#86a58e]";
const buttonClass = "rounded-lg border border-[#dfe4eb] px-4 py-2 text-sm font-medium hover:bg-[#f5f7f8] disabled:opacity-50";
const primaryClass = "rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1c3025] disabled:opacity-50";
const errorMessage = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

export function InventoryManagement() {
  const [tab, setTab] = useState<Tab>("stock");
  const [stocks, setStocks] = useState<Stock[] | null>(null);
  const [movements, setMovements] = useState<Movement[] | null>(null);
  const [locations, setLocations] = useState<Location[] | null>(null);
  const [locationError, setLocationError] = useState("");
  const [stockError, setStockError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [stockPage, setStockPage] = useState(1);
  const [stockTotal, setStockTotal] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [locationId, setLocationId] = useState("");
  const [lowStock, setLowStock] = useState(false);
  const [historyStock, setHistoryStock] = useState<Stock | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [adjusting, setAdjusting] = useState<Stock | null>(null);
  const [creatingLocation, setCreatingLocation] = useState(false);
  const [adjustmentType, setAdjustmentType] = useState<AdjustmentType>("RESTOCK");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [locationName, setLocationName] = useState("");
  const [locationCode, setLocationCode] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [adjustmentUncertain, setAdjustmentUncertain] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    getAuthData<Location[]>("/inventory/locations")
      .then((data) => { if (active) { setLocations(data); setLocationError(""); } })
      .catch((error: unknown) => { if (active) { setLocations(null); setLocationError(errorMessage(error, "Could not load locations.")); } });
    return () => { active = false; };
  }, [refresh]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: String(stockPage), limit: String(pageSize) });
    if (query) params.set("search", query);
    if (locationId) params.set("locationId", locationId);
    if (lowStock) params.set("lowStock", "true");
    getAuthPage<Stock>(`/inventory?${params}`)
      .then(({ data, meta }) => { if (active) { setStocks(data); setStockTotal(meta.total); setStockError(""); } })
      .catch((error: unknown) => { if (active) { setStocks(null); setStockError(errorMessage(error, "Could not load inventory.")); } });
    return () => { active = false; };
  }, [stockPage, query, locationId, lowStock, refresh]);

  useEffect(() => {
    if (tab !== "history") return;
    let active = true;
    const params = new URLSearchParams({ page: String(historyPage), limit: String(pageSize) });
    if (historyStock) params.set("inventoryId", historyStock.id);
    getAuthPage<Movement>(`/inventory/transactions?${params}`)
      .then(({ data, meta }) => { if (active) { setMovements(data); setHistoryTotal(meta.total); setHistoryError(""); } })
      .catch((error: unknown) => { if (active) { setMovements(null); setHistoryError(errorMessage(error, "Could not load stock movements.")); } });
    return () => { active = false; };
  }, [tab, historyPage, historyStock, refresh]);

  function reload() {
    setStocks(null);
    setMovements(null);
    setRefresh((value) => value + 1);
  }

  function openAdjustment(stock: Stock) {
    setAdjustmentType("RESTOCK");
    setQuantity("");
    setReason("");
    setFormError("");
    setAdjustmentUncertain(false);
    setAdjusting(stock);
  }

  function closeAdjustment() {
    setAdjusting(null);
    if (adjustmentUncertain) reload();
  }

  async function saveAdjustment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!adjusting || inFlight.current || adjustmentUncertain) return;
    const amount = Number(quantity);
    if (!Number.isSafeInteger(amount) || amount === 0 || (adjustmentType !== "ADJUSTMENT" && amount < 1)) {
      setFormError(adjustmentType === "ADJUSTMENT" ? "Enter a non-zero whole number." : "Enter a positive whole number.");
      return;
    }
    if (!reason.trim()) { setFormError("Enter a reason for this change."); return; }
    inFlight.current = true;
    setSaving(true);
    setFormError("");
    try {
      await postAuthData("/inventory/adjustments", {
        variantId: adjusting.variantId,
        locationId: adjusting.locationId,
        type: adjustmentType,
        quantityChange: adjustmentType === "DAMAGED" ? -amount : amount,
        reason: reason.trim(),
      });
      setAdjusting(null);
      reload();
    } catch (error) {
      const uncertain = !(error instanceof ApiRequestError) || error.status >= 500;
      setAdjustmentUncertain(uncertain);
      setFormError(uncertain
        ? "The adjustment outcome is unknown. Close this dialog and check movement history before trying again."
        : errorMessage(error, "Could not adjust stock."));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  async function saveLocation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setFormError("");
    try {
      await postAuthData("/inventory/locations", { code: locationCode.trim().toUpperCase(), name: locationName.trim() });
      setCreatingLocation(false);
      reload();
    } catch (error) {
      setFormError(errorMessage(error, "Could not create location."));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeading eyebrow="Catalog" title="Inventory" description="Manage stock by variant and location, including reservations and stock movements.">
        <button type="button" className={buttonClass} onClick={reload}>Refresh</button>
      </PageHeading>
      <div className="mb-5 flex flex-wrap gap-2" aria-label="Inventory sections">
        {([["stock", "Stock"], ["history", "Movement history"], ["locations", "Locations"]] as const).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)} className={tab === key ? primaryClass : buttonClass}>{label}</button>
        ))}
      </div>
      {tab === "stock" && (
        <section className="overflow-hidden rounded-2xl border border-[#e8ebf0] bg-white">
          <form className="flex flex-wrap items-end gap-3 p-5" onSubmit={(event) => { event.preventDefault(); setStocks(null); setStockPage(1); setQuery(search.trim()); setRefresh((value) => value + 1); }}>
            <label className="min-w-52 flex-1 text-xs font-medium text-[#475467]">Search product, variant or SKU<input className={`mt-1 ${fieldClass}`} value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} /></label>
            <label className="min-w-44 text-xs font-medium text-[#475467]">Location<select className={`mt-1 ${fieldClass}`} value={locationId} onChange={(event) => { setStocks(null); setStockPage(1); setLocationId(event.target.value); }}><option value="">All locations</option>{locations?.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
            <label className="flex h-10 items-center gap-2 text-sm text-[#475467]"><input type="checkbox" checked={lowStock} onChange={(event) => { setStocks(null); setStockPage(1); setLowStock(event.target.checked); }} />Low stock</label>
            <button type="submit" className={buttonClass}>Search</button>
          </form>
          {locationError && <p role="alert" className="px-5 pb-3 text-sm text-rose-700">Locations: {locationError}</p>}
          {stockError ? <p role="alert" className="p-5 text-sm text-rose-700">{stockError} <button type="button" className="underline" onClick={reload}>Retry</button></p> : stocks === null ? <p role="status" className="p-5 text-sm text-[#667085]">Loading inventory...</p> : stocks.length === 0 ? <p className="p-5 text-sm text-[#667085]">No stock records found. Add stock to a variant in <Link href="/products" className="underline">Products</Link>.</p> : (
            <DataTable>
              <thead className="bg-[#f8fafb] text-xs text-[#667085]"><tr>{["Product / variant", "SKU", "Location", "On hand", "Reserved", "Available", "Status", "Actions"].map((heading) => <th scope="col" key={heading} className="px-5 py-3 font-medium">{heading}</th>)}</tr></thead>
              <tbody>{stocks.map((stock) => {
                const available = stock.quantityOnHand - stock.quantityReserved;
                return <tr key={stock.id} className="border-t border-[#edf0f4]">
                  <td className="px-5 py-4"><span className="block font-semibold">{stock.variant.product.name}</span><span className="text-xs text-[#778296]">{stock.variant.name}</span></td>
                  <td className="px-5 py-4">{stock.variant.sku}</td><td className="px-5 py-4">{stock.location.name}</td>
                  <td className="px-5 py-4">{stock.quantityOnHand}</td><td className="px-5 py-4">{stock.quantityReserved}</td><td className="px-5 py-4 font-semibold">{available}</td>
                  <td className="px-5 py-4"><StatusPill status={available <= 0 ? "Out of stock" : available <= stock.effectiveLowStockThreshold ? "Low stock" : "In stock"} /></td>
                  <td className="px-5 py-4"><div className="flex gap-3"><button type="button" className="text-[#273c31] underline" onClick={() => openAdjustment(stock)}>Adjust</button><button type="button" className="text-[#273c31] underline" onClick={() => { setHistoryStock(stock); setHistoryPage(1); setMovements(null); setTab("history"); }}>History</button></div></td>
                </tr>;
              })}</tbody>
            </DataTable>
          )}
          {stocks && <Pagination page={stockPage} pageSize={pageSize} totalItems={stockTotal} onPageChange={(value) => { setStocks(null); setStockPage(value); }} />}
        </section>
      )}
      {tab === "history" && (
        <section className="overflow-hidden rounded-2xl border border-[#e8ebf0] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 p-5"><div><h2 className="font-semibold">Stock movements{historyStock ? `: ${historyStock.variant.product.name} / ${historyStock.variant.name} / ${historyStock.location.name}` : ""}</h2><p className="mt-1 text-xs text-[#778296]">Reservations and releases show units reserved or released; other changes affect on-hand stock.</p></div>{historyStock && <button type="button" className={buttonClass} onClick={() => { setMovements(null); setHistoryPage(1); setHistoryStock(null); }}>Show all movements</button>}</div>
          {historyError ? <p role="alert" className="p-5 text-sm text-rose-700">{historyError} <button type="button" className="underline" onClick={reload}>Retry</button></p> : movements === null ? <p role="status" className="p-5 text-sm text-[#667085]">Loading movements...</p> : movements.length === 0 ? <p className="p-5 text-sm text-[#667085]">No stock movements found.</p> : (
            <DataTable><thead className="bg-[#f8fafb] text-xs text-[#667085]"><tr>{["Date", "Product / SKU", "Location", "Type", "Change", "Reason / reference", "By"].map((heading) => <th scope="col" key={heading} className="px-5 py-3 font-medium">{heading}</th>)}</tr></thead>
              <tbody>{movements.map((movement) => <tr key={movement.id} className="border-t border-[#edf0f4]">
                <td className="whitespace-nowrap px-5 py-4">{new Date(movement.createdAt).toLocaleString()}</td>
                <td className="px-5 py-4"><span className="block font-semibold">{movement.inventory.variant.product.name}</span><span className="text-xs text-[#778296]">{movement.inventory.variant.name} · {movement.inventory.variant.sku}</span></td>
                <td className="px-5 py-4">{movement.inventory.location.name}</td><td className="px-5 py-4">{movement.type.replaceAll("_", " ")}</td>
                <td className="px-5 py-4">{movement.quantityChange > 0 ? "+" : ""}{movement.quantityChange}</td>
                <td className="px-5 py-4">{movement.reason || (movement.referenceType ? `${movement.referenceType}${movement.referenceId ? `: ${movement.referenceId}` : ""}` : "—")}</td>
                <td className="px-5 py-4">{movement.actor ? [movement.actor.firstName, movement.actor.lastName].filter(Boolean).join(" ") || movement.actor.email || "Staff" : "System"}</td>
              </tr>)}</tbody>
            </DataTable>
          )}
          {movements && <Pagination page={historyPage} pageSize={pageSize} totalItems={historyTotal} onPageChange={(value) => { setMovements(null); setHistoryPage(value); }} />}
        </section>
      )}
      {tab === "locations" && (
        <section className="rounded-2xl border border-[#e8ebf0] bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">Inventory locations</h2><p className="mt-1 text-sm text-[#778296]">Add available stock for a location from the product editor.</p></div><button type="button" className={primaryClass} onClick={() => { setLocationName(""); setLocationCode(""); setFormError(""); setCreatingLocation(true); }}>Add location</button></div>
          {locationError ? <p role="alert" className="mt-5 text-sm text-rose-700">{locationError} <button type="button" className="underline" onClick={reload}>Retry</button></p> : locations === null ? <p role="status" className="mt-5 text-sm text-[#667085]">Loading locations...</p> : locations.length === 0 ? <p className="mt-5 text-sm text-[#667085]">No active locations found.</p> : <ul className="mt-5 divide-y divide-[#edf0f4]">{locations.map((location) => <li key={location.id} className="flex flex-wrap justify-between gap-2 py-4 text-sm"><span className="font-semibold">{location.name}</span><span className="text-[#778296]">{location.code}</span></li>)}</ul>}
        </section>
      )}
      {adjusting && <Modal title="Adjust stock" description={`${adjusting.variant.product.name} · ${adjusting.variant.name} · ${adjusting.location.name}. ${adjusting.quantityOnHand - adjusting.quantityReserved} available; ${adjusting.quantityReserved} reserved.`} onClose={closeAdjustment} closeDisabled={saving} width="max-w-md">
        <form className="space-y-4 p-5" onSubmit={saveAdjustment}>
          <label className="block text-xs font-medium text-[#475467]">Change type<select className={`mt-1 ${fieldClass}`} value={adjustmentType} onChange={(event) => { setAdjustmentType(event.target.value as AdjustmentType); setQuantity(""); }}><option value="RESTOCK">Restock</option><option value="ADJUSTMENT">Adjustment</option><option value="RETURN">Return</option><option value="DAMAGED">Damaged</option></select></label>
          <label className="block text-xs font-medium text-[#475467]">{adjustmentType === "ADJUSTMENT" ? "Quantity change (positive or negative)" : "Quantity"}<input required type="number" step="1" min={adjustmentType === "ADJUSTMENT" ? undefined : 1} value={quantity} onChange={(event) => setQuantity(event.target.value)} className={`mt-1 ${fieldClass}`} /></label>
          <label className="block text-xs font-medium text-[#475467]">Reason<textarea required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} className="mt-1 min-h-20 w-full rounded-lg border border-[#dfe4eb] p-3 text-sm" /></label>
          <p className="text-xs text-[#778296]">Reserved stock cannot be removed. Changes are recorded in movement history.</p>
          {formError && <p role="alert" className="text-sm text-rose-700">{formError}</p>}
          <div className="flex justify-end gap-2"><button type="button" disabled={saving} className={buttonClass} onClick={closeAdjustment}>{adjustmentUncertain ? "Close" : "Cancel"}</button><button type="submit" disabled={saving || adjustmentUncertain} className={primaryClass}>{saving ? "Saving..." : "Save adjustment"}</button></div>
        </form>
      </Modal>}
      {creatingLocation && <Modal title="Add location" description="Create an inventory location for product stock." onClose={() => setCreatingLocation(false)} closeDisabled={saving} width="max-w-md">
        <form className="space-y-4 p-5" onSubmit={saveLocation}>
          <label className="block text-xs font-medium text-[#475467]">Name<input required maxLength={160} value={locationName} onChange={(event) => setLocationName(event.target.value)} className={`mt-1 ${fieldClass}`} /></label>
          <label className="block text-xs font-medium text-[#475467]">Code<input required maxLength={60} pattern="[A-Za-z0-9_-]+" value={locationCode} onChange={(event) => setLocationCode(event.target.value)} className={`mt-1 ${fieldClass}`} /><span className="mt-1 block font-normal">Letters, numbers, hyphens and underscores only.</span></label>
          {formError && <p role="alert" className="text-sm text-rose-700">{formError}</p>}
          <div className="flex justify-end gap-2"><button type="button" disabled={saving} className={buttonClass} onClick={() => setCreatingLocation(false)}>Cancel</button><button type="submit" disabled={saving} className={primaryClass}>{saving ? "Saving..." : "Create location"}</button></div>
        </form>
      </Modal>}
    </>
  );
}
