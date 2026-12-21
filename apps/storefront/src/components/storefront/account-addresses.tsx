"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import {
  AddressEditor,
  addressSchema,
  message,
  toAddressPayload,
  type Address,
  type EditorValues,
} from "@/components/storefront/checkout-address-step";
import { useAccount } from "@/components/storefront/account-shell";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/storefront-api";

export function AccountAddresses() {
  const { user } = useAccount();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<"new" | Address | null>(null);

  const load = useCallback(async () => {
    try {
      const parsed = z
        .array(addressSchema)
        .safeParse(await apiGet<unknown>("/addresses"));
      if (!parsed.success) throw new Error("Your saved addresses could not be loaded.");
      setAddresses(parsed.data);
      setError("");
    } catch (caught) {
      setError(message(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function save(values: EditorValues) {
    setBusy(true);
    setError("");
    try {
      const existing = editor && editor !== "new" ? editor : null;
      const payload = toAddressPayload(values, existing?.countryCode ?? "IN");
      if (existing)
        await apiPatch(`/addresses/${encodeURIComponent(existing.id)}`, payload);
      else await apiPost("/addresses", payload);
      setEditor(null);
      await load();
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy(false);
    }
  }

  async function remove(address: Address) {
    if (!window.confirm(`Delete the address for ${address.recipientName}?`)) return;
    setBusy(true);
    setError("");
    try {
      await apiDelete(`/addresses/${encodeURIComponent(address.id)}`);
      if (editor !== "new" && editor?.id === address.id) setEditor(null);
      await load();
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy(false);
    }
  }

  async function makeDefault(address: Address, kind: "shipping" | "billing") {
    setBusy(true);
    setError("");
    try {
      await apiPatch(
        `/addresses/${encodeURIComponent(address.id)}`,
        kind === "shipping" ? { isDefaultShipping: true } : { isDefaultBilling: true },
      );
      await load();
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy(false);
    }
  }

  const button = "text-sm underline disabled:opacity-50";

  return (
    <div className="space-y-6">
      {error && (
        <p
          role="alert"
          className="border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      {editor ? (
        <AddressEditor
          key={editor === "new" ? "new" : editor.id}
          address={editor === "new" ? null : editor}
          user={user}
          busy={busy}
          error=""
          onSave={save}
          onCancel={() => setEditor(null)}
        />
      ) : (
        <button
          type="button"
          onClick={() => setEditor("new")}
          className="border border-[#35483a] px-5 py-3 text-sm"
        >
          + Add new address
        </button>
      )}
      {loading ? (
        <p role="status">Loading addresses…</p>
      ) : addresses.length === 0 ? (
        <p>You have not saved any addresses yet.</p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {addresses.map((address) => (
            <li key={address.id} className="border border-[#e5e2da] bg-white p-5">
              <p className="font-semibold">
                {address.recipientName}
                {address.label && (
                  <span className="ml-2 rounded border border-[#be9a59] px-1 text-xs font-normal uppercase text-[#94794d]">
                    {address.label}
                  </span>
                )}
              </p>
              <p className="mt-2 text-sm leading-6 text-[#4b5563]">
                {[
                  address.addressLine1,
                  address.addressLine2,
                  address.locality,
                  address.city,
                  address.region,
                  address.postalCode,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </p>
              <p className="text-sm text-[#4b5563]">Mobile: {address.phone}</p>
              <p className="mt-2 text-xs text-[#765522]">
                {[
                  address.isDefaultShipping && "Default delivery address",
                  address.isDefaultBilling && "Default billing address",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
                <button
                  type="button"
                  disabled={busy}
                  className={button}
                  onClick={() => setEditor(address)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className={button}
                  onClick={() => void remove(address)}
                >
                  Delete
                </button>
                {!address.isDefaultShipping && (
                  <button
                    type="button"
                    disabled={busy}
                    className={button}
                    onClick={() => void makeDefault(address, "shipping")}
                  >
                    Set as default delivery
                  </button>
                )}
                {!address.isDefaultBilling && (
                  <button
                    type="button"
                    disabled={busy}
                    className={button}
                    onClick={() => void makeDefault(address, "billing")}
                  >
                    Set as default billing
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
