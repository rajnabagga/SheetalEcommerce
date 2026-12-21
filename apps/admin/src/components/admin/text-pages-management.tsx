"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { AboutPageLayout } from "@sheetal/types";
import { ConfirmDialog, Modal } from "@/components/admin/ui";
import { AboutPageFields } from "@/components/admin/about-page-fields";
import { RichTextField } from "@/components/admin/rich-text-field";
import type { RichTextValue } from "@/components/admin/rich-text-field";
import {
  ApiRequestError,
  deleteAuthData,
  getAuthData,
  patchAuthData,
  postAuthData,
} from "@/lib/auth-client";

type TextPage = {
  id: string;
  slug: string;
  title: string;
  contentHtml: string;
  isPublished: boolean;
  updatedAt: string;
  aboutLayout?: AboutPageLayout;
};

const fieldClass =
  "w-full rounded-lg border border-[#dfe4eb] bg-white px-3 py-2 text-sm text-[#344054] outline-none focus:border-[#86a58e]";

const suggestions = [
  "Terms of use",
  "Privacy center",
  "About us",
  "Shipping policy",
  "Return & refund policy",
];

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

export function TextPagesManagement() {
  const [pages, setPages] = useState<TextPage[] | null>(null);
  const [editing, setEditing] = useState<TextPage | "new" | null>(null);
  const [deleting, setDeleting] = useState<TextPage | null>(null);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [content, setContent] = useState<RichTextValue>({ text: "", html: null });
  const [isPublished, setIsPublished] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [aboutLayout, setAboutLayout] = useState<AboutPageLayout | null>(null);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    getAuthData<TextPage[]>("/text-pages/manage/all")
      .then((data) => {
        if (!cancelled) setPages(data);
      })
      .catch((caught: unknown) => {
        if (!cancelled)
          setError(caught instanceof Error ? caught.message : "Could not load pages.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function openForm(page: TextPage | "new", presetTitle = "") {
    const isNew = page === "new";
    setTitle(isNew ? presetTitle : page.title);
    setSlug(isNew ? slugify(presetTitle) : page.slug);
    setSlugTouched(!isNew);
    setContent(
      isNew
        ? { text: "", html: null }
        : { text: page.contentHtml, html: page.contentHtml },
    );
    setIsPublished(isNew ? true : page.isPublished);
    setAboutLayout(isNew ? null : page.aboutLayout ?? null);
    setFormError("");
    setEditing(page);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || busy || uploading) return;
    setBusy(true);
    setFormError("");
    setNotice("");
    try {
      const input = {
        title: title.trim(),
        slug: slug.trim(),
        contentHtml: content.html ?? "",
        isPublished,
        ...(slug.trim() === "about-us" && aboutLayout ? { aboutLayout } : {}),
      };
      const saved =
        editing === "new"
          ? await postAuthData<TextPage>("/text-pages", input)
          : await patchAuthData<TextPage>(`/text-pages/${editing.id}`, input);
      setPages((current) => {
        if (!current) return current;
        const next =
          editing === "new"
            ? [...current, saved]
            : current.map((page) => (page.id === saved.id ? saved : page));
        return next.sort((a, b) => a.title.localeCompare(b.title));
      });
      setEditing(null);
      setNotice("Page saved.");
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.issues.length) {
        const labels: Record<string, string> = {
          title: "Title",
          slug: "Page URL",
          contentHtml: "Content",
        };
        setFormError(
          caught.issues
            .map(({ path, message }) => `${labels[path] ?? path}: ${message}`)
            .join(" "),
        );
      } else {
        setFormError(caught instanceof Error ? caught.message : "Could not save page.");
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
      await deleteAuthData(`/text-pages/${deleting.id}`);
      setPages(
        (current) => current && current.filter((page) => page.id !== deleting.id),
      );
      setNotice("Page removed.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not remove page.");
    } finally {
      setDeleting(null);
      setBusy(false);
    }
  }

  const missingSuggestions = suggestions.filter(
    (name) => !pages?.some((page) => page.slug === slugify(name)),
  );

  return (
    <section
      aria-labelledby="text-pages-heading"
      className="rounded-2xl border border-[#e8ebf0] bg-white p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 id="text-pages-heading" className="text-lg font-semibold text-[#283548]">
            Text pages
          </h1>
          <p className="mt-1 text-sm text-[#667085]">
            Write policies and information pages. Each page is published at{" "}
            <code>/pages/&lt;url&gt;</code> on the storefront; link to it from the
            footer or menus. The homepage About SBS button links to the published
            page with URL <code>about-us</code>.
          </p>
        </div>
        <button
          type="button"
          disabled={!pages || busy}
          onClick={() => openForm("new")}
          className="rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          Add page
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
      {pages && missingSuggestions.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-[#667085]">
          <span>Quick start:</span>
          {missingSuggestions.map((name) => (
            <button
              key={name}
              type="button"
              disabled={busy}
              onClick={() => openForm("new", name)}
              className="rounded-full border border-[#dfe4eb] px-3 py-1 text-[#344054] hover:bg-[#f3f5f8]"
            >
              + {name}
            </button>
          ))}
        </div>
      )}
      {!pages ? (
        <p className="mt-4 text-sm text-[#667085]">
          {error ? "Pages could not be loaded." : "Loading pages…"}
        </p>
      ) : pages.length === 0 ? (
        <p className="mt-4 text-sm text-[#667085]">No pages added yet.</p>
      ) : (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-[#667085]">
              <tr>
                <th className="py-2 pr-3 font-medium">Title</th>
                <th className="py-2 pr-3 font-medium">URL</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 pr-3 font-medium">Updated</th>
                <th className="py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {pages.map((page) => (
                <tr key={page.id} className="border-t border-[#edf0f4]">
                  <td className="py-3 pr-3 font-medium text-[#344054]">{page.title}</td>
                  <td className="py-3 pr-3 text-[#667085]">/pages/{page.slug}</td>
                  <td className="py-3 pr-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${
                        page.isPublished
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {page.isPublished ? "Published" : "Draft"}
                    </span>
                  </td>
                  <td className="py-3 pr-3 text-[#667085]">
                    {new Date(page.updatedAt).toLocaleDateString()}
                  </td>
                  <td className="space-x-4 py-3 text-right">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => openForm(page)}
                      className="text-[#273c31] underline"
                    >
                      Edit<span className="sr-only"> {page.title}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setDeleting(page)}
                      className="text-rose-700 underline"
                    >
                      Remove<span className="sr-only"> {page.title}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <Modal
          title={editing === "new" ? "Add page" : "Edit page"}
          description="Published pages are visible on the storefront immediately."
          width="max-w-4xl"
          closeDisabled={busy || uploading}
          onClose={() => {
            if (!busy && !uploading) setEditing(null);
          }}
        >
          <form onSubmit={save} className="grid gap-4 p-5 sm:p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1 text-sm font-medium text-[#344054]">
                Title
                <input
                  required
                  maxLength={180}
                  disabled={busy || uploading}
                  className={fieldClass}
                  value={title}
                  onChange={(event) => {
                    setTitle(event.target.value);
                    if (!slugTouched) setSlug(slugify(event.target.value));
                  }}
                />
              </label>
              <label className="grid gap-1 text-sm font-medium text-[#344054]">
                Page URL
                <input
                  required
                  maxLength={120}
                  disabled={busy || uploading}
                  className={fieldClass}
                  value={slug}
                  onChange={(event) => {
                    setSlugTouched(true);
                    setSlug(slugify(event.target.value));
                  }}
                />
                <span className="text-xs font-normal text-[#667085]">
                  /pages/{slug || "your-page"}
                </span>
              </label>
            </div>
            {aboutLayout && slug === "about-us" ? (
              <AboutPageFields
                journeyContent={
                  <RichTextField
                    label="Journey content"
                    onUploadingChange={setUploading}
                    disabled={busy || uploading}
                    value={content}
                    onChange={setContent}
                    enableTablesAndLinks
                  />
                }
                value={aboutLayout}
                onChange={setAboutLayout}
                disabled={busy || uploading}
                onUploadingChange={setUploading}
                onError={setFormError}
                onImageChange={(key, update) =>
                  setAboutLayout((current) => current && ({
                    ...current,
                    ...(key === "homepage"
                      ? { homepage: { ...current.homepage, image: { ...current.homepage.image, ...update } } }
                      : { [key]: { ...current[key], ...update } }),
                  }))
                }
              />
            ) : (
              <RichTextField
                label="Content"
                onUploadingChange={setUploading}
                disabled={busy || uploading}
                value={content}
                onChange={setContent}
                enableTablesAndLinks
              />
            )}
            <label className="flex items-center gap-2 text-sm text-[#344054]">
              <input
                type="checkbox"
                checked={isPublished}
                disabled={busy || uploading}
                onChange={(event) => setIsPublished(event.target.checked)}
              />
              Published (uncheck to keep as a draft)
            </label>
            {formError && (
              <p role="alert" className="text-sm text-rose-700">
                {formError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy || uploading}
                onClick={() => setEditing(null)}
                className="rounded-lg border border-[#e3e7ed] px-4 py-2 text-sm text-[#4f5b6d]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || uploading}
                className="rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {uploading ? "Preparing image…" : busy ? "Saving…" : "Save page"}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {deleting && (
        <ConfirmDialog
          destructive
          title="Remove page?"
          description={`Remove "${deleting.title}"? Its storefront URL will stop working.`}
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
