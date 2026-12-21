"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { apiGet, apiPost } from "@/lib/storefront-api";

const returnSchema = z.object({
  id: z.string(),
  status: z.string(),
  reason: z.string(),
  requestedAt: z.string(),
  order: z.object({ orderNumber: z.string() }),
  items: z.array(
    z.object({
      quantity: z.number(),
      orderItem: z.object({ productNameSnapshot: z.string() }),
    }),
  ),
});

const deliveredOrderSchema = z.object({
  id: z.string(),
  orderNumber: z.string(),
  status: z.string(),
  items: z.array(
    z.object({
      id: z.string(),
      productNameSnapshot: z.string(),
      variantNameSnapshot: z.string().nullable(),
      quantity: z.number().int(),
    }),
  ),
});

type ReturnRequest = z.infer<typeof returnSchema>;
type DeliveredOrder = z.infer<typeof deliveredOrderSchema>;

const label = (value: string) => value.replaceAll("_", " ").toLowerCase();

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "The request could not be completed.";
}

function ReturnForm({
  orders,
  onDone,
}: {
  orders: DeliveredOrder[];
  onDone: () => Promise<void>;
}) {
  const [orderId, setOrderId] = useState(orders[0]?.id ?? "");
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const order = orders.find((candidate) => candidate.id === orderId);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const items = Object.entries(quantities)
      .filter(([, quantity]) => quantity > 0)
      .map(([orderItemId, quantity]) => ({ orderItemId, quantity }));
    if (!order || items.length === 0) {
      setError("Select at least one item to return.");
      return;
    }
    if (reason.trim().length < 5) {
      setError("Tell us why you are returning these items (at least 5 characters).");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await apiPost("/returns", { orderId: order.id, reason: reason.trim(), items });
      setQuantities({});
      setReason("");
      await onDone();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-4 border border-[#e5e2da] bg-white p-5"
      onSubmit={submit}
      noValidate
    >
      <h3 className="text-lg font-semibold">Request a return</h3>
      <label className="block text-sm font-medium">
        Delivered order
        <select
          className="mt-2 min-h-11 w-full border border-[#dedbd2] bg-white px-3 text-sm"
          value={orderId}
          onChange={(event) => {
            setOrderId(event.target.value);
            setQuantities({});
          }}
        >
          {orders.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.orderNumber}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Items</legend>
        {order?.items.map((item) => (
          <label
            key={item.id}
            className="flex items-center justify-between gap-4 text-sm"
          >
            <span>
              {item.productNameSnapshot}
              {item.variantNameSnapshot ? ` · ${item.variantNameSnapshot}` : ""}
            </span>
            <select
              aria-label={`Quantity to return for ${item.productNameSnapshot}`}
              className="min-h-10 border border-[#dedbd2] bg-white px-2"
              value={quantities[item.id] ?? 0}
              onChange={(event) =>
                setQuantities((current) => ({
                  ...current,
                  [item.id]: Number(event.target.value),
                }))
              }
            >
              {Array.from({ length: item.quantity + 1 }, (_, quantity) => (
                <option key={quantity} value={quantity}>
                  {quantity}
                </option>
              ))}
            </select>
          </label>
        ))}
      </fieldset>
      <label className="block text-sm font-medium">
        Reason
        <textarea
          className="mt-2 min-h-24 w-full border border-[#dedbd2] bg-white p-3 text-sm"
          maxLength={1000}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="bg-[#35483a] px-6 py-3 text-sm text-white disabled:opacity-60"
      >
        {busy ? "Submitting…" : "Submit return request"}
      </button>
    </form>
  );
}

export function AccountReturns() {
  const [returns, setReturns] = useState<ReturnRequest[] | null>(null);
  const [orders, setOrders] = useState<DeliveredOrder[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [returnData, orderData] = await Promise.all([
        apiGet<unknown>("/returns?limit=50&page=1"),
        apiGet<unknown>("/orders?limit=50&page=1"),
      ]);
      setReturns(z.array(returnSchema).parse(returnData));
      setOrders(
        z
          .array(deliveredOrderSchema)
          .parse(orderData)
          .filter((order) => order.status === "DELIVERED"),
      );
      setError("");
    } catch (caught) {
      console.error("Could not load returns:", caught);
      setError("Your returns could not be loaded. Please try again later.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (error) return <p role="alert">{error}</p>;
  if (!returns) return <p role="status">Loading returns…</p>;

  return (
    <div className="space-y-6">
      {orders.length > 0 ? (
        <ReturnForm orders={orders} onDone={load} />
      ) : (
        <p className="text-sm text-[#6b7280]">
          Returns can be requested for delivered orders.
        </p>
      )}
      {returns.length === 0 ? (
        <p>You have not requested any returns.</p>
      ) : (
        <ul className="space-y-4">
          {returns.map((request) => (
            <li key={request.id} className="border border-[#e5e2da] bg-white p-5">
              <p className="text-xs capitalize text-[#927258]">
                {label(request.status)}
              </p>
              <p className="mt-1 font-semibold">Order {request.order.orderNumber}</p>
              <p className="text-xs text-[#6b7280]">
                Requested {new Date(request.requestedAt).toLocaleDateString()}
              </p>
              <ul className="mt-3 text-sm">
                {request.items.map((item, index) => (
                  <li key={index}>
                    {item.orderItem.productNameSnapshot} × {item.quantity}
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-sm text-[#4b5563]">Reason: {request.reason}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
