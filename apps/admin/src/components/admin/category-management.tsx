"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Icon } from "@/components/admin/icon";
import { ConfirmDialog, DataTable, IconButton, Modal, PageHeading } from "@/components/admin/ui";
import { filterCategories, moveItemById, summarizeCategories, type CategoryStatusFilter } from "@/lib/admin-operations";
import {
  deleteAuthData,
  getAuthData,
  patchAuthData,
  postAuthData,
  putAuthData,
} from "@/lib/auth-client";
import { prepareImage } from "@/lib/prepare-image";

type CategoryTag = { id?: string; groupName: string; label: string };
const defaultGroups = [
  "Product Type",
  "Fabric",
  "Style",
  "Work",
  "Wear Type",
  "Occasion",
  "By Price",
];

type Category = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  desktopBannerUrl: string | null;
  mobileBannerUrl: string | null;
  bannerHeadline: string | null;
  gstRate: string | null;
  hsnCode: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  parentId: string | null;
  sizeChartId: string | null;
  isActive: boolean;
  tags: CategoryTag[];
  sortOrder: number;
};

type FormState = {
  name: string;
  slug: string;
  imageUrl: string;
  desktopBannerUrl: string;
  mobileBannerUrl: string;
  bannerHeadline: string;
  gstRate: string;
  hsnCode: string;
  seoTitle: string;
  seoDescription: string;
  parentId: string;
  sizeChartId: string;
  isActive: boolean;
  tags: CategoryTag[];
  description: string;
  sortOrder: string;
};

const emptyForm: FormState = {
  name: "",
  slug: "",
  imageUrl: "",
  desktopBannerUrl: "",
  mobileBannerUrl: "",
  bannerHeadline: "",
  gstRate: "",
  hsnCode: "",
  seoTitle: "",
  seoDescription: "",
  parentId: "",
  sizeChartId: "",
  isActive: true,
  tags: [],
  description: "",
  sortOrder: "0",
};

const inputClass =
  "h-10 w-full rounded-lg border border-[#e3e7ed] bg-white px-3 text-sm text-[#182334] outline-none focus:border-[#273c31]";

const toSlug = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function TagGroup({
  group,
  tags,
  onAdd,
  onRemove,
}: {
  group: string;
  tags: CategoryTag[];
  onAdd: (label: string) => boolean;
  onRemove: (tag: CategoryTag) => void;
}) {
  const [value, setValue] = useState("");
  return (
    <div className="rounded-lg border border-[#e3e7ed] p-3">
      <label className="grid gap-1 text-xs font-semibold">
        {group}
        <span className="flex gap-2">
          <input
            aria-label={`${group} tag`}
            maxLength={120}
            className={inputClass}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
          <button
            type="button"
            aria-label={`Add ${group} tag`}
            className="rounded bg-[#273c31] px-3 text-white"
            onClick={() => {
              const label = value.trim();
              if (label && onAdd(label)) setValue("");
            }}
          >
            +
          </button>
        </span>
      </label>
      <ul className="mt-2 flex flex-wrap gap-1">
        {tags.map((tag, index) => (
          <li
            key={tag.id ?? `${tag.label}-${index}`}
            className="rounded bg-[#ecf6ef] px-2 py-1 text-xs text-[#273c31]"
          >
            {tag.label}{" "}
            <button
              type="button"
              aria-label={`Remove ${tag.label} from ${group}`}
              onClick={() => onRemove(tag)}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function CategoryManagement() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [sizeCharts, setSizeCharts] = useState<{ id: string; name: string }[]>([]);
  const [chartsLoading, setChartsLoading] = useState(true);
  const [chartsError, setChartsError] = useState("");
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<CategoryStatusFilter>("all");
  const [ordering, setOrdering] = useState(false);
  const [orderNotice, setOrderNotice] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const orderInFlight = useRef(false);
  const [editing, setEditing] = useState<Category | "new" | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [slugTouched, setSlugTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [customGroup, setCustomGroup] = useState("");
  const [extraGroups, setExtraGroups] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setCategories(await getAuthData<Category[]>("/categories/manage"));
      setHasLoaded(true);
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load categories.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCharts = useCallback(async () => {
    setChartsLoading(true);
    try {
      setSizeCharts(await getAuthData<{ id: string; name: string }[]>("/size-charts"));
      setChartsError("");
    } catch (caught) {
      setChartsError(
        caught instanceof Error ? caught.message : "Could not load size charts.",
      );
    } finally {
      setChartsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void load();
    void loadCharts();
  }, [load, loadCharts]);

  const summary = useMemo(() => summarizeCategories(categories), [categories]);
  const visibleCategories = useMemo(() => filterCategories(categories, { search, status }), [categories, search, status]);
  const categoryById = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories]);
  const childrenByParent = useMemo(() => {
    const children = new Map<string, Category[]>();
    for (const category of categories) {
      if (category.parentId) {
        const siblings = children.get(category.parentId) ?? [];
        siblings.push(category);
        children.set(category.parentId, siblings);
      }
    }
    return children;
  }, [categories]);
  const filtered = search.trim() !== "" || status !== "all";

  async function reorder(fromId: string, toId: string) {
    if (filtered || ordering || orderInFlight.current || fromId === toId) return;
    const next = moveItemById(categories, fromId, toId);
    if (next.every((category, index) => category.id === categories[index].id)) return;
    orderInFlight.current = true;
    setOrdering(true);
    setError("");
    setOrderNotice("");
    try {
      await putAuthData("/categories/order", {
        items: next.map((category) => category.id),
        expected: categories.map(({ id, sortOrder }) => ({ id, sortOrder })),
      });
      setCategories(next.map((category, sortOrder) => ({ ...category, sortOrder })));
      setOrderNotice("Category order saved. Reload the storefront to see the changes.");
    } catch (caught) {
      setError(caught instanceof Error ? `${caught.message} Refresh the list before trying again.` : "Could not save category order. Refresh the list before trying again.");
    } finally {
      orderInFlight.current = false;
      setOrdering(false);
    }
  }

  function openForm(category: Category | "new") {
    setFormError("");
    setSlugTouched(category !== "new");
    setCustomGroup("");
    setExtraGroups(
      category === "new"
        ? []
        : [
            ...new Set(
              category.tags
                .map((tag) => tag.groupName)
                .filter((name) => !defaultGroups.includes(name)),
            ),
          ],
    );
    setForm(
      category === "new"
        ? { ...emptyForm, sortOrder: String(categories.length) }
        : {
            name: category.name,
            slug: category.slug,
            imageUrl: category.imageUrl ?? "",
            desktopBannerUrl: category.desktopBannerUrl ?? "",
            mobileBannerUrl: category.mobileBannerUrl ?? "",
            bannerHeadline: category.bannerHeadline ?? "",
            gstRate: category.gstRate ?? "",
            hsnCode: category.hsnCode ?? "",
            seoTitle: category.seoTitle ?? "",
            seoDescription: category.seoDescription ?? "",
            parentId: category.parentId ?? "",
            sizeChartId: category.sizeChartId ?? "",
            isActive: category.isActive,
            tags: category.tags.map(({ id, groupName, label }) => ({
              id,
              groupName,
              label,
            })),
            description: category.description ?? "",
            sortOrder: String(category.sortOrder),
          },
    );
    setEditing(category);
  }

  async function handleFile(
    field: "imageUrl" | "desktopBannerUrl" | "mobileBannerUrl",
    file: File | undefined,
  ) {
    if (!file) return;
    try {
      const image = await prepareImage(file);
      setForm((current) => ({
        ...current,
        [field]: image,
      }));
      setFormError("");
    } catch (caught) {
      setFormError(
        caught instanceof Error
          ? caught.message
          : "That file could not be read as an image.",
      );
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setSaving(true);
    setFormError("");
    const payload = {
      name: form.name.trim(),
      slug: form.slug.trim(),
      imageUrl: form.imageUrl.trim() || null,
      desktopBannerUrl: form.desktopBannerUrl.trim() || null,
      mobileBannerUrl: form.mobileBannerUrl.trim() || null,
      bannerHeadline: form.bannerHeadline.trim() || null,
      gstRate: form.gstRate === "" ? null : Number(form.gstRate),
      hsnCode: form.hsnCode.trim() || null,
      seoTitle: form.seoTitle.trim() || null,
      seoDescription: form.seoDescription.trim() || null,
      parentId: form.parentId || null,
      sizeChartId: form.sizeChartId || null,
      isActive: form.isActive,
      tags: form.tags,
      description: form.description.trim() || null,
      sortOrder: Number(form.sortOrder) || 0,
    };
    try {
      if (editing === "new") await postAuthData("/categories", payload);
      else await patchAuthData(`/categories/${editing.id}`, payload);
      setEditing(null);
      await load();
    } catch (caught) {
      setFormError(
        caught instanceof Error ? caught.message : "Could not save the category.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await deleteAuthData(`/categories/${deleting.id}`);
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
        eyebrow="Catalog"
        title="Categories"
        description="Manage categories, subcategories, attributes and storefront ordering."
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        {([
          ["Total categories", summary.total, "categories"],
          ["Active", summary.active, "check"],
          ["Inactive", summary.inactive, "close"],
        ] as const).map(([label, count, icon]) => (
          <section key={label} className="flex items-center gap-4 rounded-2xl border border-[#e5ebf3] bg-white p-5">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-[#edf0ff] text-[#625cff]"><Icon name={icon} size={22} /></span>
            <div><p className="text-xs font-medium uppercase tracking-wide text-[#71839f]">{label}</p><p className="mt-1 text-2xl font-semibold text-[#182334]">{hasLoaded ? count.toLocaleString("en-IN") : "—"}</p></div>
          </section>
        ))}
      </div>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700"
        >
          {error}
        </p>
      )}

      <section className="overflow-hidden rounded-2xl border border-[#e5ebf3] bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-3 p-5">
          <label className="relative min-w-[220px] flex-1 sm:max-w-md">
            <span className="sr-only">Search categories</span>
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#71839f]"><Icon name="search" size={18} /></span>
            <input type="search" disabled={ordering} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search categories..." className={`${inputClass} pl-10`} />
          </label>
          <label>
            <span className="sr-only">Category status</span>
            <select disabled={ordering} value={status} onChange={(event) => {
              const value = event.target.value;
              if (value === "all" || value === "active" || value === "inactive") setStatus(value);
            }} className={`${inputClass} min-w-[140px]`}>
              <option value="all">All status</option><option value="active">Active</option><option value="inactive">Inactive</option>
            </select>
          </label>
          <button type="button" aria-label="Refresh categories" title="Refresh categories" disabled={loading || ordering} onClick={() => { setOrderNotice(""); setLoading(true); void load(); }} className="flex size-10 items-center justify-center rounded-lg border border-[#e5e9ef] text-[#647084] hover:bg-[#f4f6f8] disabled:opacity-40"><Icon name="refresh" size={18} /></button>
          <button type="button" disabled={loading || ordering} onClick={() => openForm("new")} className="ml-auto flex h-10 items-center gap-2 rounded-lg bg-[#273c31] px-4 text-sm font-semibold text-white hover:bg-[#1c3025] disabled:opacity-40"><Icon name="plus" size={16} /> Add category</button>
        </div>
        <p className="px-5 pb-3 text-xs text-[#778296]">{filtered ? "Clear search and status filters to reorder categories." : "Drag the handle or use the move buttons to reorder categories. Changes save automatically; navbar order is managed separately."}</p>
        {(ordering || orderNotice) && <p role="status" aria-live="polite" className="px-5 pb-3 text-xs text-[#345b41]">{ordering ? "Saving category order…" : orderNotice}</p>}
        {loading ? (
          <p role="status" className="p-6 text-sm text-[#667085]">Loading categories…</p>
        ) : !hasLoaded ? null : categories.length === 0 ? (
          <p className="p-10 text-center text-sm text-[#667085]">No categories yet.</p>
        ) : visibleCategories.length === 0 ? (
          <p className="p-10 text-center text-sm text-[#667085]">No categories match your search and status filters.</p>
        ) : (
          <DataTable>
            <thead className="border-y border-[#edf0f4] bg-[#f7f9fc] text-xs uppercase tracking-wide text-[#526783]">
              <tr><th scope="col" className="px-4 py-4">Order</th><th scope="col" className="px-5 py-4">Main image</th><th scope="col" className="px-4 py-4">Name</th><th scope="col" className="px-4 py-4">Subcategories</th><th scope="col" className="px-4 py-4">Attributes</th><th scope="col" className="px-4 py-4">Status</th><th scope="col" className="px-4 py-4">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-[#edf0f4]">
              {visibleCategories.map((category, index) => {
                const children = childrenByParent.get(category.id) ?? [];
                const groups = new Map<string, string[]>();
                for (const tag of category.tags) {
                  const labels = groups.get(tag.groupName) ?? [];
                  labels.push(tag.label);
                  groups.set(tag.groupName, labels);
                }
                return (
                  <tr key={category.id}
                    onDragOver={(event) => {
                      if (dragId && !filtered && !ordering) {
                        event.preventDefault();
                        event.dataTransfer.dropEffect = "move";
                        setOverId(category.id);
                      }
                    }}
                    onDrop={(event) => {
                      if (!dragId || filtered || ordering) return;
                      event.preventDefault();
                      void reorder(dragId, category.id);
                      setDragId(null);
                      setOverId(null);
                    }}
                    className={`align-top text-[#182334] ${dragId === category.id ? "opacity-40" : ""} ${overId === category.id && dragId !== category.id ? "bg-[#f0f3ff]" : ""}`}>
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-1">
                        <button type="button" draggable={!filtered && !ordering} disabled={filtered || ordering}
                          aria-label={`Drag to reorder ${category.name}`}
                          onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", category.id); setDragId(category.id); }}
                          onDragEnd={() => { setDragId(null); setOverId(null); }}
                          className="cursor-grab px-1 text-lg text-[#71839f] active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-40">⋮⋮</button>
                        <div className="flex flex-col">
                          <button type="button" aria-label={`Move ${category.name} up`} disabled={filtered || ordering || index === 0} onClick={() => void reorder(category.id, visibleCategories[index - 1].id)} className="rounded px-1 text-xs text-[#526783] hover:bg-[#f0f3f8] disabled:opacity-30">▲</button>
                          <button type="button" aria-label={`Move ${category.name} down`} disabled={filtered || ordering || index === visibleCategories.length - 1} onClick={() => void reorder(category.id, visibleCategories[index + 1].id)} className="rounded px-1 text-xs text-[#526783] hover:bg-[#f0f3f8] disabled:opacity-30">▼</button>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      {category.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- arbitrary admin-supplied host
                        <img src={category.imageUrl} alt="" className="size-12 rounded-lg object-cover" />
                      ) : <span className="flex size-12 items-center justify-center rounded-lg bg-[#f3f4f6] text-[10px] text-[#778296]">No image</span>}
                    </td>
                    <td className="px-4 py-4"><p className="font-semibold">{category.name}</p><p className="mt-1 text-xs text-[#778296]">Order {category.sortOrder}{category.parentId ? ` · Parent: ${categoryById.get(category.parentId)?.name ?? "Unavailable"}` : ""}</p></td>
                    <td className="px-4 py-4">
                      {children.length ? <ul className="flex flex-wrap gap-1.5">{children.map((child) => <li key={child.id} className="rounded-md border border-[#e0e7f0] bg-[#f3f6fa] px-2 py-1 text-xs text-[#526783]">{child.name}{!child.isActive && " (inactive)"}</li>)}</ul> : <span className="text-[#98a6ba]">—</span>}
                    </td>
                    <td className="px-4 py-4">{groups.size ? <ul className="space-y-1 text-xs">{Array.from(groups, ([group, labels]) => <li key={group}><span className="font-medium text-[#625cff]">{group}:</span> {labels.join(", ")}</li>)}</ul> : <span className="text-[#98a6ba]">—</span>}</td>
                    <td className="px-4 py-4"><span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${category.isActive ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>{category.isActive ? "Active" : "Inactive"}</span></td>
                    <td className="px-4 py-4"><div className="flex gap-1.5"><IconButton disabled={ordering} label={`Edit ${category.name}`} onClick={() => openForm(category)}><Icon name="edit" size={16} /></IconButton><IconButton disabled={ordering} label={`Delete ${category.name}`} onClick={() => setDeleting(category)}><Icon name="trash" size={16} /></IconButton></div></td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        )}
      </section>

      {editing && (
        <Modal
          title={editing === "new" ? "Add category" : "Edit category"}
          description="Manage category details, banners, tax, SEO and menu tags."
          width="max-w-6xl"
          onClose={() => setEditing(null)}
        >
          <form onSubmit={submit} className="grid gap-4 p-5 sm:p-6">
            <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
              Name
              <input
                required
                maxLength={160}
                className={inputClass}
                value={form.name}
                onChange={(event) =>
                  setForm({
                    ...form,
                    name: event.target.value,
                    slug: slugTouched ? form.slug : toSlug(event.target.value),
                  })
                }
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
              Slug
              <input
                required
                maxLength={180}
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                className={inputClass}
                value={form.slug}
                onChange={(event) => {
                  setSlugTouched(true);
                  setForm({ ...form, slug: event.target.value });
                }}
              />
            </label>
            <div className="grid gap-4 md:grid-cols-3">
              {(
                [
                  ["imageUrl", "Main category image"],
                  ["desktopBannerUrl", "Desktop banner image"],
                  ["mobileBannerUrl", "Mobile banner image"],
                ] as const
              ).map(([field, label]) => (
                <div
                  key={field}
                  className="grid content-start gap-1.5 text-sm font-medium text-[#344054]"
                >
                  <label htmlFor={`category-${field}`}>{label}</label>
                  <input
                    id={`category-${field}`}
                    type="file"
                    accept="image/*"
                    className="text-sm"
                    onChange={(event) =>
                      void handleFile(field, event.target.files?.[0])
                    }
                  />
                  <input
                    type="text"
                    aria-label={`${label} URL`}
                    placeholder="…or paste an image URL"
                    className={inputClass}
                    value={form[field].startsWith("data:") ? "" : form[field]}
                    onChange={(event) =>
                      setForm({ ...form, [field]: event.target.value })
                    }
                  />
                  {form[field] && (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element -- preview of admin-supplied image */}
                      <img
                        src={form[field]}
                        alt={`${label} preview`}
                        className="h-28 w-full rounded-lg object-cover"
                      />
                      <button
                        type="button"
                        className="w-fit text-xs underline"
                        onClick={() => setForm({ ...form, [field]: "" })}
                      >
                        Remove {label.toLowerCase()}
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
            <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
              Banner headline
              <input
                maxLength={240}
                className={inputClass}
                value={form.bannerHeadline}
                onChange={(event) =>
                  setForm({ ...form, bannerHeadline: event.target.value })
                }
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
              Description
              <textarea
                className={`${inputClass} h-24 py-2`}
                value={form.description}
                onChange={(event) =>
                  setForm({ ...form, description: event.target.value })
                }
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
                Status
                <select
                  className={inputClass}
                  value={form.isActive ? "active" : "inactive"}
                  onChange={(event) =>
                    setForm({ ...form, isActive: event.target.value === "active" })
                  }
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </label>
              <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
                Parent category
                <select
                  className={inputClass}
                  value={form.parentId}
                  onChange={(event) =>
                    setForm({ ...form, parentId: event.target.value })
                  }
                >
                  <option value="">None (top-level category)</option>
                  {categories
                    .filter(
                      (category) => editing === "new" || category.id !== editing.id,
                    )
                    .map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                </select>
                <span className="text-xs font-normal text-[#667085]">
                  To add a subcategory, create a category and select its parent here.
                </span>
              </label>
              <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
                Size chart
                <select
                  className={inputClass}
                  value={form.sizeChartId}
                  disabled={chartsLoading || Boolean(chartsError)}
                  onChange={(event) =>
                    setForm({ ...form, sizeChartId: event.target.value })
                  }
                >
                  <option value="">No size chart</option>
                  {sizeCharts.map((chart) => (
                    <option key={chart.id} value={chart.id}>
                      {chart.name}
                    </option>
                  ))}
                </select>
                <span className="text-xs font-normal text-[#667085]">
                  Select a reusable chart from Size charts.{" "}
                  {chartsLoading && "Loading…"}
                </span>
                {chartsError && (
                  <span role="alert" className="text-xs text-rose-700">
                    {chartsError}{" "}
                    <button
                      type="button"
                      className="underline"
                      onClick={() => void loadCharts()}
                    >
                      Retry
                    </button>
                  </span>
                )}
              </label>
              <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
                GST override % (blank uses global GST; 0 means No GST)
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  className={inputClass}
                  value={form.gstRate}
                  onChange={(event) =>
                    setForm({ ...form, gstRate: event.target.value })
                  }
                />
              </label>
              <label className="grid gap-1.5 text-sm font-medium text-[#344054]">
                HSN code
                <input
                  maxLength={20}
                  className={inputClass}
                  value={form.hsnCode}
                  onChange={(event) =>
                    setForm({ ...form, hsnCode: event.target.value })
                  }
                />
              </label>
            </div>
            <details className="rounded-lg border border-[#e3e7ed] p-4">
              <summary className="cursor-pointer text-sm font-medium">SEO</summary>
              <label className="mt-3 grid gap-1.5 text-sm font-medium">
                SEO title
                <input
                  maxLength={240}
                  className={inputClass}
                  value={form.seoTitle}
                  onChange={(event) =>
                    setForm({ ...form, seoTitle: event.target.value })
                  }
                />
              </label>
              <label className="mt-3 grid gap-1.5 text-sm font-medium">
                SEO description
                <textarea
                  maxLength={500}
                  className={`${inputClass} h-20 py-2`}
                  value={form.seoDescription}
                  onChange={(event) =>
                    setForm({ ...form, seoDescription: event.target.value })
                  }
                />
              </label>
            </details>
            <section className="rounded-lg border border-[#e3e7ed] p-4">
              <h3 className="text-sm font-semibold">Category attributes</h3>
              <p className="mt-1 text-xs text-[#667085]">
                Tags appear in the mega menu. Removing a tag also removes it from
                products.
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[...defaultGroups, ...extraGroups].map((group) => (
                  <TagGroup
                    key={group}
                    group={group}
                    tags={form.tags.filter((tag) => tag.groupName === group)}
                    onAdd={(label) => {
                      if (
                        form.tags.some(
                          (tag) =>
                            tag.groupName === group &&
                            tag.label.toLowerCase() === label.toLowerCase(),
                        )
                      ) {
                        setFormError("This tag already exists in the group.");
                        return false;
                      }
                      setFormError("");
                      setForm((current) => ({
                        ...current,
                        tags: [...current.tags, { groupName: group, label }],
                      }));
                      return true;
                    }}
                    onRemove={(tag) =>
                      setForm((current) => ({
                        ...current,
                        tags: current.tags.filter((item) => item !== tag),
                      }))
                    }
                  />
                ))}
              </div>
              <div className="mt-4 flex gap-2">
                <input
                  aria-label="New attribute group"
                  maxLength={80}
                  className={inputClass}
                  placeholder="New attribute group"
                  value={customGroup}
                  onChange={(event) => setCustomGroup(event.target.value)}
                />
                <button
                  type="button"
                  className="shrink-0 rounded-lg border px-3 text-sm"
                  onClick={() => {
                    const name = customGroup.trim();
                    if (
                      !name ||
                      [...defaultGroups, ...extraGroups].some(
                        (group) => group.toLowerCase() === name.toLowerCase(),
                      )
                    ) {
                      setFormError("Enter a new, unique attribute group name.");
                      return;
                    }
                    setExtraGroups((current) => [...current, name]);
                    setCustomGroup("");
                    setFormError("");
                  }}
                >
                  Add group
                </button>
              </div>
            </section>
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
            {formError && (
              <p role="alert" className="text-sm text-rose-700">
                {formError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="h-10 rounded-lg border border-[#e3e7ed] px-4 text-sm font-medium text-[#4f5b6d]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-10 rounded-lg bg-[#273c31] px-4 text-sm font-semibold text-white disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save category"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog
          destructive
          title="Delete category?"
          description={`"${deleting.name}" will be removed from the storefront.`}
          confirmLabel="Delete"
          onConfirm={() => void confirmDelete()}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
