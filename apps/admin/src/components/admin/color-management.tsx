"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "@/components/admin/icon";
import { IconButton, Modal, PageHeading } from "@/components/admin/ui";
import { deleteAuthData, getAuthData, postAuthData, putAuthData } from "@/lib/auth-client";

type Color = { id: string; name: string; hex: string | null };
const fieldClass = "h-10 w-full rounded-lg border border-[#dfe4eb] bg-white px-3 text-sm text-[#344054] outline-none focus:border-[#86a58e]";

export function ColorManagement() {
  const [colors, setColors] = useState<Color[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Color | "new" | null>(null);
  const [deleting, setDeleting] = useState<Color | null>(null);
  const [name, setName] = useState("");
  const [hex, setHex] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    try {
      setColors(await getAuthData<Color[]>("/colors"));
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load colors.");
      setColors(null);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void load();
  }, [load]);

  function openForm(color: Color | "new") {
    setName(color === "new" ? "" : color.name);
    setHex(color === "new" ? "" : color.hex ?? "");
    setFormError("");
    setEditing(color);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || inFlight.current) return;
    if (!/^#[0-9a-f]{6}$/i.test(hex)) {
      setFormError("Enter a six-digit hex code, for example #FF0000.");
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setFormError("");
    try {
      const body = { name, hex };
      if (editing === "new") await postAuthData("/colors", body);
      else await putAuthData(`/colors/${editing.id}`, body);
      setEditing(null);
      await load();
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : "Could not save color.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  async function remove() {
    if (!deleting || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setFormError("");
    try {
      await deleteAuthData(`/colors/${deleting.id}`);
      setDeleting(null);
      await load();
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : "Could not delete color.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const filtered = colors?.filter((color) => color.name.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <div>
      <PageHeading eyebrow="Catalog" title="Color Catalog" description="Manage centralized colors and hex codes for product variants." />
      <div className="mb-5 grid gap-4 lg:grid-cols-[minmax(220px,1fr)_2fr]">
        <div className="rounded-2xl border border-[#e5ebf3] bg-white p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#71839f]">Total colors</p>
          <p className="mt-1 text-2xl font-bold text-[#182334]">{colors?.length ?? "—"}</p>
        </div>
        <div className="flex flex-col gap-3 rounded-2xl border border-[#e5ebf3] bg-white p-5 sm:flex-row sm:items-center">
          <label className="flex-1">
            <span className="sr-only">Search colors</span>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search colors..." className={fieldClass} />
          </label>
          <button type="button" onClick={() => openForm("new")} className="flex h-10 items-center justify-center gap-2 rounded-lg bg-[#273c31] px-4 text-sm font-semibold text-white hover:bg-[#1c3025]">
            <Icon name="plus" size={16} /> Add Color
          </button>
        </div>
      </div>
      {error && <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error} <button type="button" className="underline" onClick={() => void load()}>Retry</button></p>}
      {!colors ? !error && <p role="status">Loading colors…</p> : filtered?.length === 0 ? (
        <p className="rounded-xl border border-dashed p-10 text-center text-sm text-[#667085]">No colors found.</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {filtered?.map((color) => (
            <li key={color.id} className="rounded-2xl border border-[#e5ebf3] bg-white p-5 shadow-sm">
              <div className="flex justify-between gap-2">
                <span aria-hidden="true" className="size-12 rounded-full border border-[#e5e9ef] bg-[#e5e7eb]" style={color.hex ? { backgroundColor: color.hex } : undefined} />
                <div className="flex gap-1">
                  <IconButton label={`Edit ${color.name}`} onClick={() => openForm(color)}><Icon name="edit" size={15} /></IconButton>
                  <IconButton label={`Delete ${color.name}`} onClick={() => { setFormError(""); setDeleting(color); }}><Icon name="trash" size={15} /></IconButton>
                </div>
              </div>
              <h2 className="mt-4 font-semibold text-[#182334]">{color.name}</h2>
              <p className="mt-1 text-xs text-[#8a9bb5]">{color.hex ?? "No hex code set"}</p>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <Modal title={editing === "new" ? "Add color" : "Edit color"} description="Changing a color name updates its product variants and images." onClose={() => setEditing(null)} closeDisabled={saving} width="max-w-md">
          <form onSubmit={save} className="space-y-4 p-5">
            <label className="block text-xs font-medium text-[#475467]">Color name<input required maxLength={255} value={name} onChange={(event) => setName(event.target.value)} className={`mt-1 ${fieldClass}`} /></label>
            <div className="block text-xs font-medium text-[#475467]">
              <label htmlFor="catalog-color-hex">Hex code</label>
              <span className="mt-1 flex items-center gap-2">
                <input id="catalog-color-hex" required pattern="#[0-9a-fA-F]{6}" value={hex} onChange={(event) => setHex(event.target.value)} placeholder="#FF0000" className={fieldClass} />
                <input type="color" aria-label="Choose a color" value={/^#[0-9a-f]{6}$/i.test(hex) ? hex : "#000000"} onChange={(event) => setHex(event.target.value)} className="h-10 w-12 shrink-0 cursor-pointer rounded border border-[#dfe4eb] bg-white p-1" />
              </span>
            </div>
            {formError && <p role="alert" className="text-sm text-rose-700">{formError}</p>}
            <div className="flex justify-end gap-2"><button type="button" disabled={saving} onClick={() => setEditing(null)} className="rounded-lg border px-4 py-2 text-sm disabled:opacity-40">Cancel</button><button type="submit" disabled={saving} className="rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">{saving ? "Saving…" : "Save color"}</button></div>
          </form>
        </Modal>
      )}
      {deleting && (
        <Modal title={`Delete ${deleting.name}?`} description="Colors used by products cannot be deleted." onClose={() => setDeleting(null)} closeDisabled={saving} width="max-w-md">
          <div className="space-y-4 p-5">
            {formError && <p role="alert" className="text-sm text-rose-700">{formError}</p>}
            <div className="flex justify-end gap-2"><button type="button" disabled={saving} onClick={() => setDeleting(null)} className="rounded-lg border px-4 py-2 text-sm disabled:opacity-40">Cancel</button><button type="button" disabled={saving} onClick={() => void remove()} className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">{saving ? "Deleting…" : "Delete color"}</button></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
