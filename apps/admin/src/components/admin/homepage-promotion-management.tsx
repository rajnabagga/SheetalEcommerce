"use client";

import { useEffect, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { ConfirmDialog } from "@/components/admin/ui";
import {
  deleteAuthData,
  getAuthData,
  postAuthData,
  putAuthData,
} from "@/lib/auth-client";
import { prepareImage } from "@/lib/prepare-image";

type PromotionText = {
  eyebrow: string;
  title: string;
  description: string;
  buttonLabel: string;
  buttonHref: string;
};
type PromotionImage = { id: string; name: string; imageUrl: string };
type Promotion = {
  text: PromotionText;
  left: PromotionImage[];
  right: PromotionImage[];
};
type Side = "left" | "right";

const fieldClass =
  "w-full rounded-lg border border-[#dfe4eb] bg-white px-3 py-2 text-sm text-[#344054] outline-none focus:border-[#86a58e]";

export function HomepagePromotionManagement() {
  const [promotion, setPromotion] = useState<Promotion | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<PromotionImage | null>(null);

  useEffect(() => {
    let cancelled = false;
    getAuthData<Promotion>("/homepage-promotion")
      .then((data) => {
        if (!cancelled) setPromotion(data);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(
            caught instanceof Error ? caught.message : "Could not load promotion.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function saveText(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!promotion) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const text = await putAuthData<PromotionText>(
        "/homepage-promotion/text",
        promotion.text,
      );
      setPromotion((current) => current && { ...current, text });
      setNotice("Promotion text saved.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save text.");
    } finally {
      setBusy(false);
    }
  }

  async function upload(event: ChangeEvent<HTMLInputElement>, side: Side) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    setBusy(true);
    setError("");
    setNotice("");
    let uploaded = 0;
    try {
      for (const file of files) {
        const imageUrl = await prepareImage(file);
        const name = file.name.trim().slice(0, 160) || "Promotion image";
        const image = await postAuthData<PromotionImage>(
          `/homepage-promotion/images/${side}`,
          {
            name,
            imageUrl,
          },
        );
        setPromotion((current) =>
          current ? { ...current, [side]: [...current[side], image] } : current,
        );
        uploaded++;
      }
      setNotice(`${uploaded} image${uploaded === 1 ? "" : "s"} uploaded.`);
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Could not upload image.";
      setError(`${uploaded ? `${uploaded} uploaded. ` : ""}${message}`);
    } finally {
      setBusy(false);
    }
  }

  async function removeImage() {
    if (!deleting) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await deleteAuthData(`/homepage-promotion/images/${deleting.id}`);
      setPromotion(
        (current) =>
          current && {
            ...current,
            left: current.left.filter((image) => image.id !== deleting.id),
            right: current.right.filter((image) => image.id !== deleting.id),
          },
      );
      setDeleting(null);
      setNotice("Image removed.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not remove image.");
      setDeleting(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="mb-8 rounded-2xl border border-[#e8ebf0] bg-white p-5 sm:p-6"
      aria-labelledby="homepage-promotion-heading"
    >
      <h2
        id="homepage-promotion-heading"
        className="text-lg font-semibold text-[#283548]"
      >
        Collection promotion
      </h2>
      <p className="mt-1 text-sm text-[#667085]">
        Edit the centre panel and upload images for the two scrolling galleries below
        Collections.
      </p>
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
      {!promotion ? (
        <p className="mt-4 text-sm text-[#667085]">
          {error ? "Promotion could not be loaded." : "Loading promotion…"}
        </p>
      ) : (
        <>
          <form onSubmit={saveText} className="mt-5 grid gap-4 sm:grid-cols-2">
            {(
              [
                ["eyebrow", "Introductory text", 120],
                ["title", "Heading", 180],
                ["buttonLabel", "Button label", 60],
                ["buttonHref", "Button link (site path)", 500],
              ] as const
            ).map(([field, label, maxLength]) => (
              <label
                key={field}
                className="grid gap-1 text-sm font-medium text-[#344054]"
              >
                {label}
                <input
                  required
                  disabled={busy}
                  maxLength={maxLength}
                  className={fieldClass}
                  value={promotion.text[field]}
                  pattern={field === "buttonHref" ? "/(?!/)[^\\s\\\\]*" : undefined}
                  onChange={(event) =>
                    setPromotion({
                      ...promotion,
                      text: { ...promotion.text, [field]: event.target.value },
                    })
                  }
                />
              </label>
            ))}
            <label className="grid gap-1 text-sm font-medium text-[#344054] sm:col-span-2">
              Description
              <textarea
                required
                disabled={busy}
                maxLength={500}
                rows={3}
                className={fieldClass}
                value={promotion.text.description}
                onChange={(event) =>
                  setPromotion({
                    ...promotion,
                    text: { ...promotion.text, description: event.target.value },
                  })
                }
              />
            </label>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Save text
              </button>
            </div>
          </form>
          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            {(["left", "right"] as const).map((side) => (
              <div key={side} className="rounded-xl border border-[#e8ebf0] p-4">
                <h3 className="font-semibold capitalize text-[#344054]">
                  {side} image gallery
                </h3>
                <label className="mt-3 block text-sm text-[#475467]">
                  Upload images
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={busy}
                    aria-label={`Upload ${side} gallery images`}
                    onChange={(event) => void upload(event, side)}
                    className="mt-2 block w-full text-sm"
                  />
                </label>
                <p className="mt-2 text-xs text-[#667085]">
                  Images appear in upload order. Choose multiple files if needed.
                </p>
                {promotion[side].length === 0 ? (
                  <p className="mt-4 text-sm text-[#667085]">No images uploaded yet.</p>
                ) : (
                  <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {promotion[side].map((image) => (
                      <li key={image.id} className="min-w-0">
                        {/* eslint-disable-next-line @next/next/no-img-element -- uploaded image data */}
                        <img
                          src={image.imageUrl}
                          alt={image.name}
                          className="aspect-[3/2] w-full rounded-lg object-cover"
                        />
                        <p className="mt-1 truncate text-xs text-[#475467]">
                          {image.name}
                        </p>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setDeleting(image)}
                          className="mt-1 text-xs text-rose-700 underline disabled:opacity-50"
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      {deleting && (
        <ConfirmDialog
          destructive
          title="Remove image?"
          description={`Remove "${deleting.name}" from the promotion gallery?`}
          confirmLabel="Remove"
          onConfirm={() => void removeImage()}
          onClose={() => setDeleting(null)}
        />
      )}
    </section>
  );
}
