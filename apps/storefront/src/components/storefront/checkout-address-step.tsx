"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/storefront-api";
import type { CheckoutSession } from "@/lib/checkout-session";

export const addressSchema = z.object({
  id: z.string().uuid(),
  label: z.string().nullable(),
  recipientName: z.string(),
  phone: z.string(),
  addressLine1: z.string(),
  addressLine2: z.string().nullable(),
  locality: z.string(),
  city: z.string(),
  region: z.string(),
  postalCode: z.string(),
  countryCode: z.string(),
  isDefaultShipping: z.boolean(),
  isDefaultBilling: z.boolean(),
});
export type Address = z.infer<typeof addressSchema>;

const editorSchema = z
  .object({
    labelChoice: z.enum(["", "Home", "Office", "Other"]),
    customLabel: z.string().trim().max(80),
    firstName: z.string().trim().min(1, "Enter a first name.").max(200),
    lastName: z.string().trim().max(200),
    phone: z
      .string()
      .trim()
      .regex(/^[+]?[\d\s()-]{8,32}$/, "Enter a valid phone number."),
    addressLine1: z.string().trim().min(1, "Enter your street address.").max(255),
    addressLine2: z.string().trim().max(255),
    locality: z.string().trim().min(1, "Enter your area or locality.").max(120),
    city: z.string().trim().min(1, "Enter your city.").max(120),
    region: z.string().trim().min(1, "Enter your state or region.").max(120),
    postalCode: z.string().trim().min(1, "Enter your postal code.").max(24),
    isDefaultShipping: z.boolean(),
    isDefaultBilling: z.boolean(),
  })
  .refine(
    (value) =>
      [value.firstName, value.lastName].filter(Boolean).join(" ").length <= 200,
    {
      path: ["lastName"],
      message: "The full name must be 200 characters or fewer.",
    },
  );
export type EditorValues = z.infer<typeof editorSchema>;

export type CheckoutAddressSelection = {
  shippingAddressId: string;
  billingAddressId: string;
  contactEmail: string;
  fullName: string;
  phone: string;
};
export type CheckoutMethod = "RAZORPAY" | "COD";
export type CheckoutAddressHandle = {
  proceed: (method: CheckoutMethod) => void;
  reloadAfterInvalidAddress: () => void;
};

const inputClass =
  "mt-2 min-h-11 w-full border border-[#dedbd2] bg-white px-3 text-sm text-[#30362f] outline-none focus:border-[#765522]";

export function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The address request could not be completed.";
}

export function toAddressPayload(values: EditorValues, countryCode: string) {
  const { firstName, lastName, labelChoice, customLabel, ...addressValues } = values;
  return {
    ...addressValues,
    recipientName: [firstName, lastName].filter(Boolean).join(" "),
    label: labelChoice === "Other" ? customLabel || "Other" : labelChoice || null,
    addressLine2: values.addressLine2 || null,
    countryCode,
  };
}

export function AddressEditor({
  address,
  user,
  busy,
  error,
  onSave,
  onCancel,
}: {
  address: Address | null;
  user: CheckoutSession;
  busy: boolean;
  error: string;
  onSave: (values: EditorValues) => Promise<void>;
  onCancel: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  const [firstName = "", ...lastName] =
    address?.recipientName.trim().split(/\s+/) ?? [];
  const savedLabel = address?.label;
  const knownLabel =
    savedLabel === "Home" || savedLabel === "Office" || savedLabel === "Other";
  const {
    register,
    control,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm<EditorValues>({
    resolver: zodResolver(
      editorSchema.refine(
        (value) =>
          value.lastName.length > 0 || Boolean(address && lastName.length === 0),
        { path: ["lastName"], message: "Enter a last name." },
      ),
    ),
    defaultValues: {
      labelChoice: knownLabel ? savedLabel : savedLabel ? "Other" : "",
      customLabel: savedLabel && !knownLabel ? savedLabel : "",
      firstName: address ? firstName : (user.firstName ?? ""),
      lastName: address ? lastName.join(" ") : (user.lastName ?? ""),
      phone: address?.phone ?? user.phone ?? "",
      addressLine1: address?.addressLine1 ?? "",
      addressLine2: address?.addressLine2 ?? "",
      locality: address?.locality ?? "",
      city: address?.city ?? "",
      region: address?.region ?? "",
      postalCode: address?.postalCode ?? "",
      isDefaultShipping: address?.isDefaultShipping ?? false,
      isDefaultBilling: address?.isDefaultBilling ?? false,
    },
  });
  const labelChoice = useWatch({ control, name: "labelChoice" });
  const fieldClass =
    "mt-2 min-h-[54px] w-full rounded border border-[#e2e4e6] bg-white px-3 text-sm text-[#29364a] outline-none focus:border-[#b99a58]";
  const labelClass = "block text-sm font-medium text-[#465264]";
  const fieldError = (text?: string) =>
    text && (
      <span role="alert" className="mt-1 block text-xs text-red-700">
        {text}
      </span>
    );

  return (
    <form
      className="space-y-4 rounded border border-[#e7e1d6] bg-[#f7f7f7] p-4 sm:p-5"
      noValidate
      onSubmit={handleSubmit(onSave)}
    >
      <div className="flex items-start justify-between gap-4">
        <h3
          ref={headingRef}
          tabIndex={-1}
          className="text-2xl font-medium text-[#765522]"
        >
          {address ? "Edit Address" : "Add New Address"}
        </h3>
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          aria-label="Close address form"
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#51545a] text-2xl text-white disabled:opacity-60"
        >
          &times;
        </button>
      </div>
      {error && (
        <p
          role="alert"
          className="border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass}>
          First Name *
          <input
            autoComplete="given-name"
            className={fieldClass}
            {...register("firstName")}
            aria-invalid={Boolean(errors.firstName)}
          />
          {fieldError(errors.firstName?.message)}
        </label>
        <label className={labelClass}>
          Last Name *
          <input
            autoComplete="family-name"
            className={fieldClass}
            {...register("lastName")}
            aria-invalid={Boolean(errors.lastName)}
          />
          {fieldError(errors.lastName?.message)}
        </label>
      </div>
      <label className={labelClass}>
        Enter Mobile Number *
        <input
          type="tel"
          autoComplete="tel"
          className={fieldClass}
          {...register("phone")}
          aria-invalid={Boolean(errors.phone)}
        />
        {fieldError(errors.phone?.message)}
        <span className="mt-1 block text-xs italic font-normal text-[#83909e]">
          This phone number will be used for delivery updates.
        </span>
      </label>
      <label className={labelClass}>
        Address *
        <textarea
          autoComplete="address-line1"
          rows={3}
          className={`${fieldClass} py-3`}
          {...register("addressLine1")}
          aria-invalid={Boolean(errors.addressLine1)}
        />
        {fieldError(errors.addressLine1?.message)}
      </label>
      <label className={labelClass}>
        Apartment, suite, etc. (optional)
        <input
          autoComplete="address-line2"
          className={fieldClass}
          {...register("addressLine2")}
          aria-invalid={Boolean(errors.addressLine2)}
        />
        {fieldError(errors.addressLine2?.message)}
      </label>
      <label className={labelClass}>
        Area or locality *
        <input
          className={fieldClass}
          {...register("locality")}
          aria-invalid={Boolean(errors.locality)}
        />
        {fieldError(errors.locality?.message)}
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass}>
          Pincode *
          <input
            autoComplete="postal-code"
            className={fieldClass}
            {...register("postalCode")}
            aria-invalid={Boolean(errors.postalCode)}
          />
          {fieldError(errors.postalCode?.message)}
        </label>
        <label className={labelClass}>
          City *
          <input
            autoComplete="address-level2"
            className={fieldClass}
            {...register("city")}
            aria-invalid={Boolean(errors.city)}
          />
          {fieldError(errors.city?.message)}
        </label>
        <label className={labelClass}>
          State *
          <input
            autoComplete="address-level1"
            className={fieldClass}
            {...register("region")}
            aria-invalid={Boolean(errors.region)}
          />
          {fieldError(errors.region?.message)}
        </label>
        <label className={labelClass}>
          Country *
          <input
            className={fieldClass}
            value={
              !address || address.countryCode === "IN" ? "India" : address.countryCode
            }
            readOnly
          />
        </label>
      </div>
      <fieldset>
        <legend className={labelClass}>Save this address as (optional)</legend>
        <div className="mt-2 flex flex-wrap gap-3">
          {(["Home", "Office", "Other"] as const).map((label) => (
            <label
              key={label}
              className={`cursor-pointer rounded-full border px-4 py-2 text-sm has-[:focus-visible]:outline has-[:focus-visible]:outline-2 ${labelChoice === label ? "border-[#b99a58] text-[#9a743c]" : "border-[#d7dce0] bg-white text-[#29364a]"}`}
            >
              <input
                type="radio"
                value={label}
                className="sr-only"
                {...register("labelChoice")}
              />
              {label}
            </label>
          ))}
          {labelChoice && (
            <button
              type="button"
              className="text-sm text-[#765522] underline"
              onClick={() => setValue("labelChoice", "")}
            >
              Clear
            </button>
          )}
        </div>
        {labelChoice === "Other" && (
          <label className={`${labelClass} mt-3`}>
            Address label (optional)
            <input
              className={fieldClass}
              {...register("customLabel")}
              aria-invalid={Boolean(errors.customLabel)}
            />
            {fieldError(errors.customLabel?.message)}
          </label>
        )}
      </fieldset>
      <div className="space-y-3 text-sm text-[#687586]">
        <label className="flex items-center gap-2">
          <input type="checkbox" {...register("isDefaultShipping")} />
          Make this my default delivery address
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" {...register("isDefaultBilling")} />
          Make this my default billing address
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <button
          type="submit"
          disabled={busy}
          className="min-h-11 rounded bg-[#715622] px-5 text-sm font-semibold uppercase text-white disabled:opacity-60"
        >
          Save &amp; Continue
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="min-h-11 rounded bg-[#e2e4e8] px-5 text-sm font-semibold uppercase text-[#29364a] disabled:opacity-60"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

export function CheckoutAddressStep({
  user,
  hidden,
  initialSelection,
  onContinue,
  ref,
}: {
  user: CheckoutSession;
  hidden: boolean;
  initialSelection: CheckoutAddressSelection | null;
  onContinue: (selection: CheckoutAddressSelection, method: CheckoutMethod) => void;
  ref?: Ref<CheckoutAddressHandle>;
}) {
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<"new" | Address | null>(null);
  const [shippingId, setShippingId] = useState(
    initialSelection?.shippingAddressId ?? "",
  );
  const [billingId, setBillingId] = useState(initialSelection?.billingAddressId ?? "");
  const [sameBilling, setSameBilling] = useState(
    !initialSelection ||
      initialSelection.shippingAddressId === initialSelection.billingAddressId,
  );
  const [email, setEmail] = useState(
    initialSelection?.contactEmail ?? user.email ?? "",
  );

  const loadAddresses = useCallback(() => {
    return apiGet<unknown>("/addresses")
      .then((response) => {
        const parsed = z.array(addressSchema).safeParse(response);
        if (!parsed.success)
          throw new Error("Your saved addresses could not be loaded.");
        const list = parsed.data;
        setAddresses(list);
        setShippingId((current) =>
          list.some((item) => item.id === current)
            ? current
            : ((list.find((item) => item.isDefaultShipping) ?? list[0])?.id ?? ""),
        );
        setBillingId((current) =>
          list.some((item) => item.id === current)
            ? current
            : ((list.find((item) => item.isDefaultBilling) ?? list[0])?.id ?? ""),
        );
        return true;
      })
      .catch((caught: unknown) => {
        setAddresses([]);
        setShippingId("");
        setBillingId("");
        setError(message(caught));
        return false;
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    void loadAddresses();
  }, [loadAddresses]);

  async function reloadAddresses(notice?: string) {
    setLoading(true);
    setError("");
    const loaded = await loadAddresses();
    if (loaded && notice) setError(notice);
  }

  async function save(values: EditorValues) {
    setBusy(true);
    setError("");
    try {
      const payload = toAddressPayload(
        values,
        editor && editor !== "new" ? editor.countryCode : "IN",
      );
      const raw =
        editor && editor !== "new"
          ? await apiPatch<unknown>(
              `/addresses/${encodeURIComponent(editor.id)}`,
              payload,
            )
          : await apiPost<unknown>("/addresses", payload);
      const saved = addressSchema.safeParse(raw);
      if (!saved.success)
        throw new Error(
          "The address was saved, but the response was invalid. Reload your addresses.",
        );
      if (editor === "new") setShippingId(saved.data.id);
      setEditor(null);
      await reloadAddresses();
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
      await reloadAddresses();
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy(false);
    }
  }

  function proceed(id: string, method: CheckoutMethod) {
    if (loading || busy || editor) {
      setError("Finish editing your address before continuing.");
      return;
    }
    const shipping = addresses.find((address) => address.id === id);
    const billing = sameBilling
      ? shipping
      : addresses.find((address) => address.id === billingId);
    const validEmail = z.email().max(320).safeParse(email.trim());
    if (!validEmail.success) {
      setError("Enter a valid contact email.");
      return;
    }
    if (!shipping || !billing) {
      setError("Select a delivery and billing address.");
      return;
    }
    setError("");
    onContinue(
      {
        shippingAddressId: shipping.id,
        billingAddressId: billing.id,
        contactEmail: validEmail.data,
        fullName: shipping.recipientName,
        phone: shipping.phone,
      },
      method,
    );
  }

  useImperativeHandle(ref, () => ({
    proceed: (method) => proceed(shippingId, method),
    reloadAfterInvalidAddress: () => {
      void reloadAddresses(
        "Your selected address is no longer available. Please select a delivery and billing address again.",
      );
    },
  }));

  return (
    <section hidden={hidden} aria-label="Delivery and billing address">
      <h1 className="border-b border-[#e7e1d6] pb-3 font-[var(--font-heading)] text-3xl text-[#765522]">
        Customer Information
      </h1>
      <label className="mt-5 block text-sm font-semibold text-[#292b29]">
        Enter Email Address *
        <input
          type="email"
          autoComplete="email"
          className={inputClass}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </label>
      <p className="mt-2 text-xs italic text-[#777d84]">
        This email will be used for your order and delivery updates.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-b border-[#e7e1d6] pb-3">
        <h2 className="text-xl text-[#94794d]">Select Address</h2>
        <button
          type="button"
          disabled={busy}
          onClick={() => setEditor("new")}
          className="min-h-10 border border-[#292b29] px-4 text-xs font-semibold uppercase disabled:opacity-60"
        >
          Add new address
        </button>
      </div>
      {error && !editor && (
        <p
          role="alert"
          className="mt-4 border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      {loading ? (
        <p role="status" className="mt-5 text-sm text-[#77776f]">
          Loading your addresses…
        </p>
      ) : (
        <>
          {editor && (
            <div className="mt-5">
              <AddressEditor
                key={editor === "new" ? "new" : editor.id}
                address={editor === "new" ? null : editor}
                user={user}
                busy={busy}
                error={error}
                onSave={save}
                onCancel={() => setEditor(null)}
              />
            </div>
          )}
          {!addresses.length && (
            <p className="mt-5 text-sm text-[#77776f]">
              No saved addresses yet. Add an address to continue.
            </p>
          )}
          {addresses.length > 0 && (
            <fieldset className="mt-5">
              <legend className="mb-3 text-sm font-semibold text-[#465264]">
                Select a delivery address
              </legend>
              <div className="grid gap-4 sm:grid-cols-2">
                {addresses.map((address) => (
                  <div
                    key={address.id}
                    className={`flex flex-col rounded border p-4 ${shippingId === address.id ? "border-[#be9a59] bg-[#fffcf5]" : "border-[#e2e4e6] bg-white"}`}
                  >
                    {address.isDefaultShipping && (
                      <span className="mb-2 w-fit rounded bg-[#9a743c] px-2 py-1 text-[10px] font-bold uppercase text-white">
                        Default
                      </span>
                    )}
                    <label className="flex cursor-pointer items-start gap-2 text-sm font-semibold text-[#29364a]">
                      <input
                        type="radio"
                        name="deliveryAddress"
                        value={address.id}
                        checked={shippingId === address.id}
                        onChange={() => setShippingId(address.id)}
                      />
                      <span>
                        {address.recipientName}{" "}
                        {address.label && (
                          <span className="ml-1 rounded border border-[#be9a59] px-1 text-xs font-normal uppercase text-[#94794d]">
                            {address.label}
                          </span>
                        )}
                      </span>
                    </label>
                    <p className="mt-3 flex-1 text-sm leading-6 text-[#687586]">
                      {address.addressLine1}
                      {address.addressLine2 ? `, ${address.addressLine2}` : ""}
                      <br />
                      {address.locality}, {address.city}, {address.region} -{" "}
                      {address.postalCode}
                      <br />
                      Phone: {address.phone}
                    </p>
                    {shippingId === address.id && (
                      <button
                        type="button"
                        disabled={busy || Boolean(editor)}
                        onClick={() => proceed(address.id, "RAZORPAY")}
                        className="mt-3 min-h-10 bg-[#b99a58] px-3 text-xs font-bold uppercase text-white disabled:opacity-60"
                      >
                        Deliver to this address
                      </button>
                    )}
                    <div className="mt-4 flex gap-3">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setEditor(address)}
                        className="min-h-9 flex-1 rounded-full border border-[#bdc6ce] text-sm text-[#687586] disabled:opacity-60"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void remove(address)}
                        className="min-h-9 flex-1 rounded-full border border-[#bdc6ce] text-sm text-[#687586] disabled:opacity-60"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </fieldset>
          )}
          {addresses.length > 0 && (
            <fieldset className="mt-7">
              <legend className="text-sm font-semibold text-[#465264]">
                Select a billing address
              </legend>
              <label className="mt-3 flex items-center gap-2 text-sm text-[#687586]">
                <input
                  type="checkbox"
                  checked={sameBilling}
                  onChange={(event) => setSameBilling(event.target.checked)}
                />
                Same as delivery address
              </label>
              {!sameBilling && (
                <div className="mt-3 space-y-2">
                  {addresses.map((address) => (
                    <label
                      key={address.id}
                      className="flex items-start gap-2 border border-[#e2e4e6] bg-white p-3 text-sm text-[#465264]"
                    >
                      <input
                        type="radio"
                        name="billingAddress"
                        value={address.id}
                        checked={billingId === address.id}
                        onChange={() => setBillingId(address.id)}
                      />
                      <span>
                        {address.recipientName} — {address.addressLine1}, {address.city}
                        , {address.region} {address.postalCode}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
          )}
        </>
      )}
      {!loading && error && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void reloadAddresses()}
          className="mt-3 text-sm text-[#765522] underline disabled:opacity-60"
        >
          Reload addresses
        </button>
      )}
    </section>
  );
}
