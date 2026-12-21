"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ConfirmDialog, Modal } from "@/components/admin/ui";
import {
  ApiRequestError,
  deleteAuthData,
  getAuthData,
  patchAuthData,
  postAuthData,
} from "@/lib/auth-client";
import { prepareImage } from "@/lib/prepare-image";

type Testimonial = {
  id: string;
  name: string;
  quote: string;
  imageUrl: string | null;
};

const fieldClass =
  "w-full rounded-lg border border-[#dfe4eb] bg-white px-3 py-2 text-sm text-[#344054] outline-none focus:border-[#86a58e]";

export function TestimonialsManagement() {
  const [testimonials, setTestimonials] = useState<Testimonial[] | null>(null);
  const [editing, setEditing] = useState<Testimonial | "new" | null>(null);
  const [deleting, setDeleting] = useState<Testimonial | null>(null);
  const [name, setName] = useState("");
  const [quote, setQuote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  useEffect(() => {
    let cancelled = false;
    getAuthData<Testimonial[]>("/testimonials")
      .then((data) => {
        if (!cancelled) setTestimonials(data);
      })
      .catch((caught: unknown) => {
        if (!cancelled)
          setError(
            caught instanceof Error ? caught.message : "Could not load testimonials.",
          );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function openForm(item: Testimonial | "new") {
    setName(item === "new" ? "" : item.name);
    setQuote(item === "new" ? "" : item.quote);
    setFile(null);
    setPhotoPreview(null);
    setRemoveImage(false);
    setFormError("");
    setEditing(item);
  }

  function closeForm() {
    setEditing(null);
    setFile(null);
    setPhotoPreview(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    setBusy(true);
    setFormError("");
    setNotice("");
    try {
      const imageUrl = file
        ? await prepareImage(file)
        : editing === "new" || removeImage
          ? null
          : editing.imageUrl;
      const input = { name: name.trim(), quote: quote.trim(), imageUrl };
      const saved =
        editing === "new"
          ? await postAuthData<Testimonial>("/testimonials", input)
          : await patchAuthData<Testimonial>(`/testimonials/${editing.id}`, input);
      setTestimonials(
        (current) =>
          current &&
          (editing === "new"
            ? [...current, saved]
            : current.map((item) => (item.id === saved.id ? saved : item))),
      );
      closeForm();
      setNotice("Testimonial saved.");
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.issues.length) {
        const labels: Record<string, string> = {
          name: "Customer name",
          quote: "Testimonial",
          imageUrl: "Image",
        };
        setFormError(
          caught.issues
            .map(({ path, message }) => `${labels[path] ?? path}: ${message}`)
            .join(" "),
        );
      } else {
        setFormError(
          caught instanceof Error ? caught.message : "Could not save testimonial.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await deleteAuthData(`/testimonials/${deleting.id}`);
      setTestimonials(
        (current) => current && current.filter((item) => item.id !== deleting.id),
      );
      setNotice("Testimonial removed.");
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not remove testimonial.",
      );
    } finally {
      setDeleting(null);
      setBusy(false);
    }
  }

  const displayedPhoto =
    photoPreview ?? (editing && editing !== "new" && !removeImage ? editing.imageUrl : null);

  return (
    <section
      aria-labelledby="testimonials-admin-heading"
      className="mb-8 rounded-2xl border border-[#e8ebf0] bg-white p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2
            id="testimonials-admin-heading"
            className="text-lg font-semibold text-[#283548]"
          >
            Customer testimonials
          </h2>
          <p className="mt-1 text-sm text-[#667085]">
            Manage the customer stories shown below Instagram Diaries. Testimonials
            appear in the order added.
          </p>
        </div>
        <button
          type="button"
          disabled={!testimonials || busy}
          onClick={() => openForm("new")}
          className="rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          Add testimonial
        </button>
      </div>
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700"
        >
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-4 text-sm text-[#345b41]">
          {notice}
        </p>
      )}
      {!testimonials ? (
        <p className="mt-4 text-sm text-[#667085]">
          {error ? "Testimonials could not be loaded." : "Loading testimonials…"}
        </p>
      ) : testimonials.length === 0 ? (
        <p className="mt-4 text-sm text-[#667085]">No testimonials added yet.</p>
      ) : (
        <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {testimonials.map((item) => (
            <li
              key={item.id}
              className="min-w-0 rounded-lg border border-[#e8ebf0] p-4"
            >
              {item.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- uploaded image data
                <img
                  src={item.imageUrl}
                  alt=""
                  className="mb-3 size-20 rounded-lg object-cover"
                />
              )}
              <p className="font-medium text-[#344054]">{item.name}</p>
              <p className="mt-2 line-clamp-3 whitespace-pre-line text-sm text-[#667085]">
                {item.quote}
              </p>
              <div className="mt-3 flex gap-4 text-sm">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openForm(item)}
                  className="text-[#273c31] underline"
                >
                  Edit<span className="sr-only"> {item.name}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setDeleting(item)}
                  className="text-rose-700 underline"
                >
                  Remove<span className="sr-only"> {item.name}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <Modal
          title={editing === "new" ? "Add testimonial" : "Edit testimonial"}
          description="Add a customer name, their words, and an optional photo."
          onClose={() => {
            if (!busy) closeForm();
          }}
        >
          <form onSubmit={save} className="grid gap-4 p-5 sm:p-6">
            <label className="grid gap-1 text-sm font-medium text-[#344054]">
              Customer name
              <input
                required
                maxLength={160}
                disabled={busy}
                className={fieldClass}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm font-medium text-[#344054]">
              Testimonial
              <textarea
                required
                maxLength={1000}
                rows={5}
                disabled={busy}
                className={fieldClass}
                value={quote}
                onChange={(event) => setQuote(event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm font-medium text-[#344054]">
              Customer photo (optional)
              <input
                type="file"
                accept="image/*"
                disabled={busy}
                onChange={(event) => {
                  const selected = event.target.files?.[0] ?? null;
                  setFile(selected);
                  setPhotoPreview(selected ? URL.createObjectURL(selected) : null);
                  setRemoveImage(false);
                  setFormError("");
                }}
                className="text-sm"
              />
              <span className="text-xs font-normal text-[#667085]">
                Images are resized before saving. Maximum source file size: 20 MB.
              </span>
            </label>
            {displayedPhoto && (
              // eslint-disable-next-line @next/next/no-img-element -- local file preview or saved uploaded image
              <img
                src={displayedPhoto}
                alt="Customer photo preview"
                className="size-40 rounded-lg border border-[#dfe4eb] bg-[#f7f9fc] object-contain"
                onError={() => setFormError("The customer photo could not be previewed. Please choose a valid image.")}
              />
            )}
            {editing !== "new" && editing.imageUrl && !file && (
              <label className="flex items-center gap-2 text-sm text-[#344054]">
                <input
                  type="checkbox"
                  checked={removeImage}
                  disabled={busy}
                  onChange={(event) => setRemoveImage(event.target.checked)}
                />
                Remove current photo
              </label>
            )}
            {formError && (
              <p role="alert" className="text-sm text-rose-700">
                {formError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={closeForm}
                className="rounded-lg border border-[#e3e7ed] px-4 py-2 text-sm text-[#4f5b6d]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy ? "Saving…" : "Save testimonial"}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {deleting && (
        <ConfirmDialog
          destructive
          title="Remove testimonial?"
          description={`Remove the testimonial from "${deleting.name}"?`}
          confirmLabel="Remove"
          onConfirm={() => void remove()}
          onClose={() => {
            if (!busy) setDeleting(null);
          }}
        />
      )}
    </section>
  );
}
