"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Icon } from "@/components/admin/icon";
import {
  ConfirmDialog,
  IconButton,
  Modal,
  PageHeading,
  StatusPill,
} from "@/components/admin/ui";
import {
  ApiRequestError,
  deleteAuthData,
  getAuthData,
  getAuthPage,
  patchAuthData,
  postAuthData,
} from "@/lib/auth-client";
import { prepareImage } from "@/lib/prepare-image";
import {
  inferRedirectType,
  redirectPath,
  staticPages,
  type PickerType,
  type RedirectType,
} from "@/lib/banner-redirect";

const HERO_PLACEMENT = "homepage-hero";
const MAX_HERO_BANNERS = 6;
const statuses = ["ACTIVE", "DRAFT", "SCHEDULED", "ARCHIVED"] as const;

type Banner = {
  id: string;
  name: string;
  placement: string;
  imageUrl: string;
  mobileImageUrl: string | null;
  altText: string | null;
  destinationUrl: string | null;
  status: (typeof statuses)[number];
  sortOrder: number;
  startsAt: string | null;
  endsAt: string | null;
};

type FormState = {
  name: string;
  imageUrl: string;
  mobileImageUrl: string;
  altText: string;
  destinationUrl: string;
  redirectType: RedirectType;
  status: Banner["status"];
  sortOrder: string;
  startsAt: string;
  endsAt: string;
};

const emptyForm: FormState = {
  name: "",
  imageUrl: "",
  mobileImageUrl: "",
  altText: "",
  destinationUrl: "",
  redirectType: "custom",
  status: "ACTIVE",
  sortOrder: "0",
  startsAt: "",
  endsAt: "",
};

const inputClass =
  "h-10 w-full rounded-lg border border-[#e3e7ed] bg-white px-3 text-sm text-[#182334] outline-none focus:border-[#273c31]";

function dateInput(value: string | null) {
  return value ? new Date(value).toISOString().slice(0, 10) : "";
}

async function validateImage(value: string, label: string) {
  if (!value) throw new Error(`${label} is required.`);
  if (!value.startsWith("data:image/jpeg;base64,")) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error(`${label} must be a valid HTTP or HTTPS image URL.`);
    }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
      throw new Error(`${label} must be a valid HTTP or HTTPS image URL.`);
    }
  }
  await new Promise<void>((resolve, reject) => {
    const image = new window.Image();
    const timer = window.setTimeout(
      () => reject(new Error(`${label} could not be loaded.`)),
      15000,
    );
    image.onload = () => {
      window.clearTimeout(timer);
      resolve();
    };
    image.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error(`${label} could not be loaded.`));
    };
    image.src = value;
  });
}

function BannerImageField({
  label,
  hint,
  aspect,
  value,
  onChange,
  onUpload,
  disabled,
}: {
  label: string;
  hint: string;
  aspect: "desktop" | "mobile";
  value: string;
  onChange: (value: string) => void;
  onUpload: (file: File) => void;
  disabled: boolean;
}) {
  return (
    <div className="grid content-start gap-2">
      <p className="text-sm font-semibold text-[#344054]">{label}</p>
      <p className="text-xs text-[#778296]">{hint}</p>
      <label
        className={`relative flex min-h-32 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-lg border-2 border-dashed border-[#cbd5e1] bg-[#f7f9fc] text-center text-sm font-medium text-[#71839e] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#273c31] ${aspect === "desktop" ? "aspect-[8/3]" : "aspect-[4/5]"}`}
      >
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element -- admin-supplied or uploaded image
          <img
            src={value}
            alt=""
            className="absolute inset-0 h-full w-full object-contain"
          />
        ) : (
          <span className="p-4">Select banner</span>
        )}
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          disabled={disabled}
          aria-label={`Upload ${label}`}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onUpload(file);
          }}
        />
      </label>
      <label className="grid gap-1 text-xs text-[#667085]">
        Or enter image URL
        <input
          type="url"
          className={inputClass}
          value={value.startsWith("data:") ? "" : value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          placeholder="https://example.com/image.jpg"
        />
      </label>
    </div>
  );
}

function BannerDestinationPicker({
  type,
  value,
  onChange,
}: {
  type: PickerType;
  value: string;
  onChange: (value: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [options, setOptions] = useState<{ label: string; slug: string }[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const label =
    type === "category" ? "category" : type === "product" ? "product" : "static page";
  const plural =
    type === "category" ? "categories" : type === "product" ? "products" : "static pages";

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({
        type,
        q: query.trim(),
        page: String(page),
        limit: "50",
      });
      void getAuthPage<{ label: string; slug: string }>(
        `/banners/redirect-options?${params}`,
      )
        .then((result) => {
          if (cancelled) return;
          setOptions(result.data);
          setTotalPages(result.meta.totalPages);
          setError("");
        })
        .catch((caught: unknown) => {
          if (cancelled) return;
          setOptions([]);
          setTotalPages(0);
          setError(
            caught instanceof Error ? caught.message : "Could not load destinations.",
          );
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [type, query, page, attempt]);

  const builtIn =
    type === "page"
      ? staticPages.filter(
          (item) =>
            item.label.toLowerCase().includes(query.trim().toLowerCase()) ||
            item.href.includes(query.trim().toLowerCase()),
        )
      : [];
  const items = [
    ...builtIn,
    ...options.map((item) => ({
      label: item.label,
      href: redirectPath(type, item.slug),
    })),
  ];
  const hasSelection = items.some((item) => item.href === value);
  return (
    <div className="grid gap-2">
      <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
        Search {label}
        <input
          type="search"
          maxLength={160}
          className={inputClass}
          value={query}
          onChange={(event) => {
            setLoading(true);
            setQuery(event.target.value);
            setPage(1);
          }}
          placeholder={`Search ${plural}`}
        />
      </label>
      <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
        Select {label}
        <select
          required
          className={inputClass}
          value={value}
          disabled={loading || (!!error && builtIn.length === 0)}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">{loading ? "Loading…" : `Choose ${label}`}</option>
          {value && !hasSelection && (
            <option value={value}>Current selection: {value}</option>
          )}
          {items.map((item) => (
            <option key={item.href} value={item.href}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      {error ? (
        <div role="alert" className="text-sm text-rose-700">
          {error}{" "}
          <button
            type="button"
            className="underline"
            onClick={() => {
              setLoading(true);
              setAttempt((current) => current + 1);
            }}
          >
            Retry
          </button>
        </div>
      ) : !loading && items.length === 0 ? (
        <p className="text-sm text-[#667085]">No matching {plural} found.</p>
      ) : null}
      {totalPages > 1 && (
        <div className="flex items-center gap-3 text-xs text-[#667085]">
          <button
            type="button"
            disabled={loading || page <= 1}
            className="underline disabled:opacity-40"
            onClick={() => {
              setLoading(true);
              setPage((current) => current - 1);
            }}
          >
            Previous
          </button>
          <span>
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={loading || page >= totalPages}
            className="underline disabled:opacity-40"
            onClick={() => {
              setLoading(true);
              setPage((current) => current + 1);
            }}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}

export function BannerManagement() {
  const [banners, setBanners] = useState<Banner[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Banner | "new" | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState("");
  const [deleting, setDeleting] = useState<Banner | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await getAuthData<Banner[]>("/banners/manage?limit=100");
      setBanners(data.filter((banner) => banner.placement === HERO_PLACEMENT));
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load banners.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void load();
  }, [load]);

  const atLimit = banners.length >= MAX_HERO_BANNERS;

  async function openForm(banner: Banner | "new") {
    setFormError("");
    let redirectType: RedirectType = "custom";
    if (banner !== "new") {
      redirectType = inferRedirectType(banner.destinationUrl);
      if (redirectType === "custom" && /^\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(banner.destinationUrl ?? "")) {
        try {
          const categories = await getAuthData<{ slug: string }[]>("/categories");
          redirectType = inferRedirectType(banner.destinationUrl, categories.map((item) => item.slug));
        } catch (caught) {
          console.error("Could not identify the banner destination:", caught);
          setError("Could not identify the banner destination. It can still be edited as a custom link.");
        }
      }
    }
    setForm(
      banner === "new"
        ? { ...emptyForm, sortOrder: String(banners.length) }
        : {
            name: banner.name,
            imageUrl: banner.imageUrl,
            mobileImageUrl: banner.mobileImageUrl ?? "",
            altText: banner.altText ?? "",
            destinationUrl: banner.destinationUrl ?? "",
            redirectType,
            status: banner.status,
            sortOrder: String(banner.sortOrder),
            startsAt: dateInput(banner.startsAt),
            endsAt: dateInput(banner.endsAt),
          },
    );
    setEditing(banner);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setSaving(true);
    setFormError("");
    try {
      const desktop = form.imageUrl.trim();
      const mobile = form.mobileImageUrl.trim();
      const isNew = editing === "new";
      if (isNew || desktop !== editing.imageUrl) {
        await validateImage(desktop, "Desktop image");
      }
      if (isNew || mobile !== (editing.mobileImageUrl ?? "")) {
        await validateImage(mobile, "Mobile image");
      }
      if (form.startsAt && form.endsAt && form.startsAt > form.endsAt) {
        throw new Error("Expiration must be on or after the start date.");
      }
      const destination = form.destinationUrl.trim() || null;
      if (form.redirectType !== "custom" && !destination) {
        throw new Error("Select a redirect destination.");
      }
      const payload = {
        name: form.name.trim(),
        ...(isNew ? { placement: HERO_PLACEMENT } : {}),
        ...(isNew || desktop !== editing.imageUrl ? { imageUrl: desktop } : {}),
        ...(isNew || mobile !== (editing.mobileImageUrl ?? "")
          ? { mobileImageUrl: mobile }
          : {}),
        altText: form.altText.trim() || null,
        ...(isNew || destination !== editing.destinationUrl
          ? { destinationUrl: destination }
          : {}),
        status: form.status,
        sortOrder: Number(form.sortOrder) || 0,
        ...(isNew || form.startsAt !== dateInput(editing.startsAt)
          ? { startsAt: form.startsAt ? `${form.startsAt}T00:00:00.000Z` : null }
          : {}),
        ...(isNew || form.endsAt !== dateInput(editing.endsAt)
          ? { endsAt: form.endsAt ? `${form.endsAt}T23:59:59.999Z` : null }
          : {}),
      };
      if (editing === "new") await postAuthData("/banners", payload);
      else await patchAuthData(`/banners/${editing.id}`, payload);
      setEditing(null);
      await load();
    } catch (caught) {
      setFormError(
        caught instanceof ApiRequestError && caught.issues.length
          ? caught.issues.map((issue) => issue.message).join(" ")
          : caught instanceof Error
            ? caught.message
            : "Could not save the banner.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function uploadImage(file: File, field: "imageUrl" | "mobileImageUrl") {
    setFormError("");
    setUploading(true);
    try {
      const image = await prepareImage(file, "jpeg", { fitToLimit: true });
      setForm((current) => ({ ...current, [field]: image }));
    } catch (caught) {
      setFormError(
        caught instanceof Error ? caught.message : "Could not prepare the image.",
      );
    } finally {
      setUploading(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await deleteAuthData(`/banners/${deleting.id}`);
      setDeleting(null);
      await load();
    } catch (caught) {
      setDeleting(null);
      setError(caught instanceof Error ? caught.message : "Could not delete.");
    }
  }

  return (
    <div>
      <PageHeading
        eyebrow="Content"
        title="Hero banners"
        description="Full-screen banners shown below the storefront header. Only active banners are displayed, in sort order."
      >
        <span className="self-center text-sm text-[#667085]">
          {banners.length}/{MAX_HERO_BANNERS} banners
        </span>
        <button
          type="button"
          disabled={atLimit}
          title={atLimit ? "Delete a banner to add another" : undefined}
          onClick={() => openForm("new")}
          className="flex h-10 items-center gap-2 rounded-lg bg-[#273c31] px-4 text-sm font-semibold text-white hover:bg-[#1c3025] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Icon name="plus" size={16} /> Add banner
        </button>
      </PageHeading>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700"
        >
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-[#667085]">Loading banners…</p>
      ) : banners.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[#d6dbe3] p-10 text-center text-sm text-[#667085]">
          No hero banners yet. The storefront shows its default hero until you add one.
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {banners.map((banner) => (
            <li
              key={banner.id}
              className="overflow-hidden rounded-xl border border-[#e7eaf0] bg-white"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- arbitrary admin-supplied host */}
              <img
                src={banner.imageUrl}
                alt={banner.altText ?? banner.name}
                className="aspect-video w-full object-cover"
              />
              <div className="flex items-center justify-between gap-2 p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#182334]">
                    {banner.name}
                  </p>
                  <p className="mt-1 flex items-center gap-2 text-xs text-[#778296]">
                    <StatusPill status={banner.status} /> Order {banner.sortOrder}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <IconButton label="Edit banner" onClick={() => openForm(banner)}>
                    <Icon name="edit" size={16} />
                  </IconButton>
                  <IconButton label="Delete banner" onClick={() => setDeleting(banner)}>
                    <Icon name="trash" size={16} />
                  </IconButton>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <Modal
          title={editing === "new" ? "Add hero banner" : "Edit hero banner"}
          description="Create a homepage slider with desktop and mobile images. Uploads up to 20 MB are resized automatically."
          onClose={() => setEditing(null)}
          closeDisabled={saving || uploading}
          width="max-w-6xl"
        >
          <form onSubmit={submit} className="grid gap-4 p-5 sm:p-6">
            <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
              <div className="grid grid-cols-[3fr_2fr] items-center gap-4">
                <BannerImageField
                  label="Desktop image"
                  aspect="desktop"
                  hint="Recommended: 1920 × 720 · 8:3"
                  value={form.imageUrl}
                  disabled={saving || uploading}
                  onChange={(value) => setForm({ ...form, imageUrl: value })}
                  onUpload={(file) => void uploadImage(file, "imageUrl")}
                />
                <BannerImageField
                  label="Mobile image"
                  aspect="mobile"
                  hint="Recommended: 800 × 1000 · 4:5"
                  value={form.mobileImageUrl}
                  disabled={saving || uploading}
                  onChange={(value) => setForm({ ...form, mobileImageUrl: value })}
                  onUpload={(file) => void uploadImage(file, "mobileImageUrl")}
                />
              </div>
              <div className="grid content-start gap-4">
                <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
                  Banner title
                  <input
                    required
                    maxLength={160}
                    className={inputClass}
                    value={form.name}
                    onChange={(event) => setForm({ ...form, name: event.target.value })}
                  />
                </label>
                <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
                  Alt text
                  <input
                    maxLength={500}
                    className={inputClass}
                    value={form.altText}
                    onChange={(event) =>
                      setForm({ ...form, altText: event.target.value })
                    }
                  />
                </label>
                <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
                  Redirect link type
                  <select
                    className={inputClass}
                    value={form.redirectType}
                    onChange={(event) => {
                      const redirectType = event.target.value as RedirectType;
                      setForm({
                        ...form,
                        redirectType,
                        destinationUrl: redirectType === "home" ? "/" : "",
                      });
                    }}
                  >
                    <option value="custom">Custom URL</option>
                    <option value="home">Home Page</option>
                    <option value="category">Category Page</option>
                    <option value="product">Product Page</option>
                    <option value="page">Static Page</option>
                  </select>
                </label>
                {form.redirectType === "custom" && (
                  <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
                    Custom redirect link (optional)
                    <input
                      type="text"
                      className={inputClass}
                      value={form.destinationUrl}
                      placeholder="https://example.com/promo or /products"
                      onChange={(event) =>
                        setForm({ ...form, destinationUrl: event.target.value })
                      }
                    />
                  </label>
                )}
                {form.redirectType !== "custom" && form.redirectType !== "home" && (
                  <BannerDestinationPicker
                    key={form.redirectType}
                    type={form.redirectType}
                    value={form.destinationUrl}
                    onChange={(destinationUrl) => setForm({ ...form, destinationUrl })}
                  />
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
                    Status
                    <select
                      className={inputClass}
                      value={form.status}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          status: event.target.value as Banner["status"],
                        })
                      }
                    >
                      {statuses.map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
                    Sort order
                    <input
                      type="number"
                      min={0}
                      className={inputClass}
                      value={form.sortOrder}
                      onChange={(event) =>
                        setForm({ ...form, sortOrder: event.target.value })
                      }
                    />
                  </label>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
                    Start date (optional)
                    <input
                      type="date"
                      className={inputClass}
                      value={form.startsAt}
                      onChange={(event) =>
                        setForm({ ...form, startsAt: event.target.value })
                      }
                    />
                  </label>
                  <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
                    Expiration date (optional)
                    <input
                      type="date"
                      className={inputClass}
                      value={form.endsAt}
                      onChange={(event) =>
                        setForm({ ...form, endsAt: event.target.value })
                      }
                    />
                  </label>
                </div>
                <p className="text-xs text-[#778296]">
                  Dates use UTC; expiration includes the entire day. Only Active banners
                  appear automatically within these dates.
                </p>
              </div>
            </div>
            {formError && (
              <p role="alert" className="text-sm text-rose-700">
                {formError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                disabled={saving || uploading}
                className="h-10 rounded-lg border border-[#e3e7ed] px-4 text-sm font-medium text-[#4f5b6d]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || uploading}
                className="h-10 rounded-lg bg-[#273c31] px-4 text-sm font-semibold text-white disabled:opacity-50"
              >
                {uploading ? "Preparing image…" : saving ? "Saving…" : "Save banner"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog
          destructive
          title="Delete banner?"
          description={`"${deleting.name}" will be removed from the storefront.`}
          confirmLabel="Delete"
          onConfirm={() => void confirmDelete()}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
