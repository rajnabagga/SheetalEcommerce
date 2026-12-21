"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { getAuthData, patchAuthData, postAuthData } from "@/lib/auth-client";

export type Shipment = {
  id: string;
  provider: string;
  status: string;
  trackingNumber: string | null;
  carrier: string | null;
  providerShipmentId: string | null;
  pickupScheduledAt: string | null;
  packageWeight: string | null;
  packageLength: string | null;
  packageBreadth: string | null;
  packageHeight: string | null;
};

type Order = {
  id: string;
  status: string;
  shipments?: Shipment[];
};

const fieldClass = "mt-1 block w-full rounded-lg border border-[#dce4ee] px-3 py-2 text-sm";
const buttonClass = "rounded-lg bg-[#101b36] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";

export function OrderShipping({
  order,
  onRefresh,
  disabled,
  onBusyChange,
}: {
  order: Order;
  onRefresh: () => Promise<void>;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const shipments = order.shipments ?? [];
  const shipment = shipments[0];
  const [method, setMethod] = useState<"MANUAL" | "SHIPROCKET">("MANUAL");
  const [carrier, setCarrier] = useState("");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [weight, setWeight] = useState(shipment?.packageWeight ?? "");
  const [length, setLength] = useState(shipment?.packageLength ?? "");
  const [breadth, setBreadth] = useState(shipment?.packageBreadth ?? "");
  const [height, setHeight] = useState(shipment?.packageHeight ?? "");
  const [pickupDate, setPickupDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function perform(action: () => Promise<unknown>, success: string) {
    if (busy || disabled) return;
    setBusy(true);
    onBusyChange(true);
    setError("");
    setNotice("");
    let completed = false;
    try {
      await action();
      completed = true;
      await onRefresh();
      setNotice(success);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "The shipping action failed.";
      if (completed) {
        setError(`The shipping action succeeded, but order details could not be refreshed: ${message}. Close and reopen the order.`);
      } else {
        try {
          await onRefresh();
          setError(message);
        } catch (refreshError) {
          const refreshMessage = refreshError instanceof Error ? refreshError.message : "Refresh failed.";
          setError(`${message} Order details could not be refreshed: ${refreshMessage}. Close and reopen the order.`);
        }
      }
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }

  async function dispatchManual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await perform(
      () => postAuthData("/shipping", {
        orderId: order.id,
        dispatch: true,
        ...(carrier.trim() ? { carrier: carrier.trim() } : {}),
        ...(trackingNumber.trim() ? { trackingNumber: trackingNumber.trim() } : {}),
      }),
      "Order marked as shipped.",
    );
  }

  async function bookShiprocket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!window.confirm("Create or retry this shipment with Shiprocket? Carrier charges may apply.")) return;
    await perform(
      () => postAuthData(`/shipping/orders/${encodeURIComponent(order.id)}`, {
        weight: Number(weight), length: Number(length), breadth: Number(breadth), height: Number(height),
      }),
      "Shiprocket shipment created. Assign an AWB to continue.",
    );
  }

  const shiprocketForm = (
    <form onSubmit={bookShiprocket} className="mt-4 space-y-3">
      <p className="text-xs text-[#71839f]">Enter the packed parcel dimensions. Shiprocket credentials and a pickup location must be configured on the API.</p>
      <div className="grid grid-cols-2 gap-3">
        {([
          ["Weight (kg)", weight, setWeight, "0.001", "1000"],
          ["Length (cm)", length, setLength, "0.01", "500"],
          ["Breadth (cm)", breadth, setBreadth, "0.01", "500"],
          ["Height (cm)", height, setHeight, "0.01", "500"],
        ] as const).map(([label, value, setValue, step, max]) => (
          <label key={label} className="text-sm font-medium">{label}
            <input type="number" required min={step} max={max} step={step} value={value}
              onChange={(event) => setValue(event.target.value)} disabled={busy || disabled} className={fieldClass} />
          </label>
        ))}
      </div>
      <button type="submit" className={buttonClass} disabled={busy || disabled}>
        {busy ? "Working..." : shipment ? "Retry Shiprocket booking" : "Create Shiprocket shipment"}
      </button>
    </form>
  );

  return (
    <section className="mt-6 border-t pt-5" aria-labelledby="shipping-heading">
      <h3 id="shipping-heading" className="font-semibold">Shipping</h3>
      {shipments.length > 1 ? (
        <p className="mt-2 text-sm text-rose-700">This order has multiple shipments. Review them before making further shipping changes.</p>
      ) : shipment ? (
        <div className="mt-2 space-y-2 text-sm text-[#526783]">
          <p>Provider: <strong>{shipment.provider}</strong> · Shipment: <strong>{shipment.status.replaceAll("_", " ")}</strong></p>
          {shipment.carrier && <p>Courier: {shipment.carrier}</p>}
          {shipment.trackingNumber && <p>Tracking / AWB: {shipment.trackingNumber}</p>}
          {shipment.pickupScheduledAt && <p>Pickup scheduled: {new Date(shipment.pickupScheduledAt).toLocaleDateString()}</p>}
          {shipment.provider === "MANUAL" && order.status === "PROCESSING" && ["PENDING", "PROCESSING", "SHIPPED"].includes(shipment.status) && (
            <button type="button" className={buttonClass} disabled={busy || disabled} onClick={() => void perform(
              () => patchAuthData(`/shipping/${encodeURIComponent(shipment.id)}/status`, { status: "SHIPPED" }),
              "Order marked as shipped.",
            )}>{busy ? "Working..." : shipment.status === "SHIPPED" ? "Sync shipped status" : "Mark shipped"}</button>
          )}
          {shipment.provider === "MANUAL" && order.status === "SHIPPED" && ["SHIPPED", "IN_TRANSIT", "EXCEPTION"].includes(shipment.status) && (
            <button type="button" className={buttonClass} disabled={busy || disabled} onClick={() => void perform(
              () => patchAuthData(`/shipping/${encodeURIComponent(shipment.id)}/status`, { status: "DELIVERED" }),
              "Order marked as delivered.",
            )}>{busy ? "Working..." : "Mark delivered"}</button>
          )}
          {shipment.provider === "SHIPROCKET" && (
            <>
              {!shipment.providerShipmentId && order.status === "PROCESSING" && shiprocketForm}
              {shipment.providerShipmentId && !shipment.trackingNumber && order.status === "PROCESSING" && (
                <button type="button" className={buttonClass} disabled={busy || disabled} onClick={() => void perform(
                  () => postAuthData(`/shipping/${encodeURIComponent(shipment.id)}/awb`),
                  "AWB assigned.",
                )}>{busy ? "Working..." : "Assign AWB"}</button>
              )}
              {shipment.trackingNumber && shipment.providerShipmentId && !shipment.pickupScheduledAt && order.status === "PROCESSING" && (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="text-sm font-medium">Pickup date (optional)
                    <input type="date" value={pickupDate} onChange={(event) => setPickupDate(event.target.value)} disabled={busy || disabled} className={fieldClass} />
                  </label>
                  <button type="button" className={buttonClass} disabled={busy || disabled} onClick={() => {
                    if (!window.confirm("Schedule this pickup with Shiprocket? Carrier charges may apply.")) return;
                    void perform(() => postAuthData(`/shipping/${encodeURIComponent(shipment.id)}/pickup`, pickupDate ? { pickupDate } : {}), "Pickup scheduled.");
                  }}>{busy ? "Working..." : "Schedule pickup"}</button>
                </div>
              )}
              {shipment.trackingNumber && (
                <button type="button" className={buttonClass} disabled={busy || disabled} onClick={() => void perform(
                  () => getAuthData(`/shipping/${encodeURIComponent(shipment.id)}/track`),
                  "Tracking refreshed.",
                )}>{busy ? "Working..." : "Refresh tracking"}</button>
              )}
            </>
          )}
        </div>
      ) : order.status === "PROCESSING" ? (
        <div className="mt-3">
          <label className="text-sm font-medium">Shipping method
            <select value={method} onChange={(event) => setMethod(event.target.value === "SHIPROCKET" ? "SHIPROCKET" : "MANUAL")} disabled={busy || disabled} className={fieldClass}>
              <option value="MANUAL">Manual</option>
              <option value="SHIPROCKET">Shiprocket</option>
            </select>
          </label>
          {method === "MANUAL" ? (
            <form onSubmit={dispatchManual} className="mt-4 space-y-3">
              <label className="block text-sm font-medium">Courier (optional)
                <input value={carrier} onChange={(event) => setCarrier(event.target.value)} maxLength={120} disabled={busy || disabled} className={fieldClass} />
              </label>
              <label className="block text-sm font-medium">Tracking number (optional)
                <input value={trackingNumber} onChange={(event) => setTrackingNumber(event.target.value)} maxLength={180} disabled={busy || disabled} className={fieldClass} />
              </label>
              <button type="submit" className={buttonClass} disabled={busy || disabled}>{busy ? "Working..." : "Mark shipped"}</button>
            </form>
          ) : shiprocketForm}
        </div>
      ) : (
        <p className="mt-2 text-sm text-[#71839f]">
          {order.status === "CONFIRMED" ? "Move all active items to processing before arranging shipping." : "Shipping is not available for this order status."}
        </p>
      )}
      {notice && <p role="status" className="mt-3 text-sm text-green-700">{notice}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
    </section>
  );
}
