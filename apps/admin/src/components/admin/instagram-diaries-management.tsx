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

type DiaryImage = {
  id: string;
  name: string;
  imageUrl: string;
  destinationUrl: string;
};

const fieldClass =
  "w-full rounded-lg border border-[#dfe4eb] bg-white px-3 py-2 text-sm text-[#344054] outline-none focus:border-[#86a58e]";

export function InstagramDiariesManagement() {
  const [images, setImages] = useState<DiaryImage[] | null>(null);
  const [editing, setEditing] = useState<DiaryImage | "new" | null>(null);
  const [deleting, setDeleting] = useState<DiaryImage | null>(null);
  const [name, setName] = useState("");
  const [destinationUrl, setDestinationUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    getAuthData<DiaryImage[]>("/instagram-diaries")
      .then((data) => {
        if (!cancelled) setImages(data);
      })
      .catch((caught: unknown) => {
        if (!cancelled)
          setError(
            caught instanceof Error
              ? caught.message
              : "Could not load Instagram Diaries.",
          );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function openForm(image: DiaryImage | "new") {
    setName(image === "new" ? "" : image.name);
    setDestinationUrl(image === "new" ? "" : image.destinationUrl);
    setFile(null);
    setFormError("");
    setEditing(image);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    setBusy(true);
    setFormError("");
    setNotice("");
    try {
      let saved: DiaryImage;
      if (editing === "new") {
        if (!file) throw new Error("Choose an image to upload.");
        saved = await postAuthData<DiaryImage>("/instagram-diaries", {
          name: name.trim(),
          destinationUrl: destinationUrl.trim(),
          imageUrl: await prepareImage(file),
        });
        setImages((current) => current && [...current, saved]);
      } else {
        saved = await patchAuthData<DiaryImage>(`/instagram-diaries/${editing.id}`, {
          name: name.trim(),
          destinationUrl: destinationUrl.trim(),
        });
        setImages(
          (current) =>
            current && current.map((image) => (image.id === saved.id ? saved : image)),
        );
      }
      setEditing(null);
      setNotice("Instagram Diaries image saved.");
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.issues.length) {
        const labels: Record<string, string> = {
          name: "Image description",
          imageUrl: "Image",
          destinationUrl: "Destination URL",
        };
        setFormError(
          caught.issues
            .map(({ path, message }) => `${labels[path] ?? path}: ${message}`)
            .join(" "),
        );
      } else {
        setFormError(
          caught instanceof Error ? caught.message : "Could not save image.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await deleteAuthData(`/instagram-diaries/${deleting.id}`);
      setImages(
        (current) => current && current.filter((image) => image.id !== deleting.id),
      );
      setNotice("Instagram Diaries image removed.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not remove image.");
    } finally {
      setDeleting(null);
      setBusy(false);
    }
  }

  return (
    <section
      className="mb-8 rounded-2xl border border-[#e8ebf0] bg-white p-5 sm:p-6"
      aria-labelledby="instagram-diaries-admin-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2
            id="instagram-diaries-admin-heading"
            className="text-lg font-semibold text-[#283548]"
          >
            Instagram Diaries
          </h2>
          <p className="mt-1 text-sm text-[#667085]">
            Upload images and set a destination for each one. They appear in upload
            order.
          </p>
        </div>
        <button
          type="button"
          disabled={!images || busy}
          onClick={() => openForm("new")}
          className="rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          Add image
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
      {!images ? (
        <p className="mt-4 text-sm text-[#667085]">
          {error ? "Images could not be loaded." : "Loading images…"}
        </p>
      ) : images.length === 0 ? (
        <p className="mt-4 text-sm text-[#667085]">No images uploaded yet.</p>
      ) : (
        <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {images.map((image) => (
            <li
              key={image.id}
              className="min-w-0 rounded-lg border border-[#e8ebf0] p-3"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- uploaded image data */}
              <img
                src={image.imageUrl}
                alt={image.name}
                className="aspect-[3/4] w-full rounded-lg object-cover"
              />
              <p className="mt-2 truncate text-sm font-medium text-[#344054]">
                {image.name}
              </p>
              <p
                className="mt-1 truncate text-xs text-[#667085]"
                title={image.destinationUrl}
              >
                {image.destinationUrl}
              </p>
              <div className="mt-3 flex gap-4 text-sm">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openForm(image)}
                  className="text-[#273c31] underline"
                >
                  Edit<span className="sr-only"> {image.name}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setDeleting(image)}
                  className="text-rose-700 underline"
                >
                  Remove<span className="sr-only"> {image.name}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <Modal
          title={
            editing === "new"
              ? "Add Instagram Diaries image"
              : "Edit Instagram Diaries image"
          }
          description="Choose a descriptive image name and where it should lead."
          onClose={() => {
            if (!busy) setEditing(null);
          }}
        >
          <form onSubmit={save} className="grid gap-4 p-5 sm:p-6">
            {editing === "new" && (
              <label className="grid gap-1 text-sm font-medium text-[#344054]">
                Image
                <input
                  required
                  type="file"
                  accept="image/*"
                  disabled={busy}
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                  className="text-sm"
                />
              </label>
            )}
            <label className="grid gap-1 text-sm font-medium text-[#344054]">
              Image description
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
              Destination URL
              <input
                required
                maxLength={2000}
                disabled={busy}
                className={fieldClass}
                placeholder="instagram.com/your-post or /products"
                value={destinationUrl}
                onChange={(event) => setDestinationUrl(event.target.value)}
              />
              <span className="text-xs font-normal text-[#667085]">
                Enter a website address or a site path beginning with /.
              </span>
            </label>
            {formError && (
              <p role="alert" className="text-sm text-rose-700">
                {formError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing(null)}
                className="rounded-lg border border-[#e3e7ed] px-4 py-2 text-sm text-[#4f5b6d]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy ? "Saving…" : "Save image"}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {deleting && (
        <ConfirmDialog
          destructive
          title="Remove image?"
          description={`Remove "${deleting.name}" from Instagram Diaries?`}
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
