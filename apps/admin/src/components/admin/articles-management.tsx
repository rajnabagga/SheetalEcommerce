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

type Article = {
  id: string;
  title: string;
  body: string;
  imageUrl: string;
  createdAt: string;
};

const fieldClass =
  "w-full rounded-lg border border-[#dfe4eb] bg-white px-3 py-2 text-sm text-[#344054] outline-none focus:border-[#86a58e]";

export function ArticlesManagement() {
  const [articles, setArticles] = useState<Article[] | null>(null);
  const [editing, setEditing] = useState<Article | "new" | null>(null);
  const [deleting, setDeleting] = useState<Article | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    getAuthData<Article[]>("/articles")
      .then((data) => {
        if (!cancelled) setArticles(data);
      })
      .catch((caught: unknown) => {
        if (!cancelled)
          setError(
            caught instanceof Error ? caught.message : "Could not load articles.",
          );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function openForm(article: Article | "new") {
    setTitle(article === "new" ? "" : article.title);
    setBody(article === "new" ? "" : article.body);
    setFile(null);
    setFormError("");
    setEditing(article);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    setBusy(true);
    setFormError("");
    setNotice("");
    try {
      if (editing === "new" && !file) throw new Error("Choose a cover image.");
      const imageUrl = file
        ? await prepareImage(file)
        : editing === "new"
          ? ""
          : editing.imageUrl;
      const input = { title: title.trim(), body: body.trim(), imageUrl };
      const saved =
        editing === "new"
          ? await postAuthData<Article>("/articles", input)
          : await patchAuthData<Article>(`/articles/${editing.id}`, input);
      setArticles(
        (current) =>
          current &&
          (editing === "new"
            ? [saved, ...current]
            : current.map((article) => (article.id === saved.id ? saved : article))),
      );
      setEditing(null);
      setNotice("Article saved.");
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.issues.length) {
        const labels: Record<string, string> = {
          title: "Title",
          body: "Article text",
          imageUrl: "Cover image",
        };
        setFormError(
          caught.issues
            .map(({ path, message }) => `${labels[path] ?? path}: ${message}`)
            .join(" "),
        );
      } else {
        setFormError(
          caught instanceof Error ? caught.message : "Could not save article.",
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
      await deleteAuthData(`/articles/${deleting.id}`);
      setArticles(
        (current) => current && current.filter((article) => article.id !== deleting.id),
      );
      setNotice("Article removed.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not remove article.");
    } finally {
      setDeleting(null);
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="articles-admin-heading"
      className="mb-8 rounded-2xl border border-[#e8ebf0] bg-white p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2
            id="articles-admin-heading"
            className="text-lg font-semibold text-[#283548]"
          >
            Articles &amp; blogs
          </h2>
          <p className="mt-1 text-sm text-[#667085]">
            Publish articles below testimonials. Newest articles appear first; editing
            does not change their order.
          </p>
        </div>
        <button
          type="button"
          disabled={!articles || busy}
          onClick={() => openForm("new")}
          className="rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          Add article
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
      {!articles ? (
        <p className="mt-4 text-sm text-[#667085]">
          {error ? "Articles could not be loaded." : "Loading articles…"}
        </p>
      ) : articles.length === 0 ? (
        <p className="mt-4 text-sm text-[#667085]">No articles added yet.</p>
      ) : (
        <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {articles.map((article) => (
            <li
              key={article.id}
              className="min-w-0 rounded-lg border border-[#e8ebf0] p-4"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- uploaded image data */}
              <img
                src={article.imageUrl}
                alt=""
                className="mb-3 h-32 w-full rounded-lg object-cover"
              />
              <p className="break-words font-medium text-[#344054]">{article.title}</p>
              <p className="mt-2 line-clamp-3 whitespace-pre-line text-sm text-[#667085]">
                {article.body}
              </p>
              <div className="mt-3 flex gap-4 text-sm">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openForm(article)}
                  className="text-[#273c31] underline"
                >
                  Edit<span className="sr-only"> {article.title}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setDeleting(article)}
                  className="text-rose-700 underline"
                >
                  Remove<span className="sr-only"> {article.title}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <Modal
          title={editing === "new" ? "Add article" : "Edit article"}
          description="Add a title, article text, and cover image. Saving publishes it on the storefront."
          onClose={() => {
            if (!busy) setEditing(null);
          }}
        >
          <form onSubmit={save} className="grid gap-4 p-5 sm:p-6">
            <label className="grid gap-1 text-sm font-medium text-[#344054]">
              Title
              <input
                required
                maxLength={180}
                disabled={busy}
                className={fieldClass}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm font-medium text-[#344054]">
              Article text
              <textarea
                required
                maxLength={20000}
                rows={8}
                disabled={busy}
                className={fieldClass}
                value={body}
                onChange={(event) => setBody(event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm font-medium text-[#344054]">
              {editing === "new" ? "Cover image" : "Replace cover image (optional)"}
              <input
                type="file"
                accept="image/*"
                required={editing === "new"}
                disabled={busy}
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                className="text-sm"
              />
              <span className="text-xs font-normal text-[#667085]">
                Images are resized before saving. Maximum source file size: 20 MB.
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
                {busy ? "Saving…" : "Save article"}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {deleting && (
        <ConfirmDialog
          destructive
          title="Remove article?"
          description={`Remove "${deleting.title}" from the storefront?`}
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
