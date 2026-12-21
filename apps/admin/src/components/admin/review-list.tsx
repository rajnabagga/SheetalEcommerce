"use client";

import { useEffect, useState, type FormEvent } from "react";
import { PageHeading, Pagination, ReviewStars, StatusPill } from "@/components/admin/ui";
import { getAuthData, getAuthPage, patchAuthData, postAuthData } from "@/lib/auth-client";

type Review = {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  status: string;
  product: { name: string } | null;
  user: { firstName: string | null } | null;
};

const pageSize = 20;

type Purchase = {
  id: string;
  productNameSnapshot: string;
  order: { orderNumber: string; user: { firstName: string | null; email: string | null } };
};
type ReviewContent = { rating: number; title: string; body: string };
const inputClass = "mt-1 block w-full rounded-lg border border-[#d6dce4] px-3 py-2 text-sm";

function ReviewForm({ initial, busy, onSave, onCancel }: {
  initial?: ReviewContent;
  busy: boolean;
  onSave: (content: ReviewContent) => Promise<void>;
  onCancel: () => void;
}) {
  const [rating, setRating] = useState(initial?.rating ?? 5);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const [validationError, setValidationError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim() && !body.trim()) {
      setValidationError("Enter a title or review text.");
      return;
    }
    setValidationError("");
    void onSave({ rating, title: title.trim(), body: body.trim() });
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-3">
      <label className="block text-sm font-medium">Rating
        <select value={rating} onChange={(event) => setRating(Number(event.target.value))} disabled={busy} className={inputClass}>
          {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value} {value === 1 ? "star" : "stars"}</option>)}
        </select>
      </label>
      <label className="block text-sm font-medium">Title
        <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={180} disabled={busy} className={inputClass} />
      </label>
      <label className="block text-sm font-medium">Review text
        <textarea value={body} onChange={(event) => setBody(event.target.value)} maxLength={4000} rows={4} disabled={busy} className={inputClass} />
      </label>
      {validationError && <p role="alert" className="text-sm text-rose-700">{validationError}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="rounded-lg bg-[#17352a] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving..." : "Save review"}</button>
        <button type="button" disabled={busy} onClick={onCancel} className="rounded-lg border border-[#d6dce4] px-3 py-2 text-sm font-semibold disabled:opacity-50">Cancel</button>
      </div>
    </form>
  );
}

export function ReviewList() {
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ reviews: Review[]; total: number } | null>(null);
  const [error, setError] = useState(false);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [updating, setUpdating] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [orderNumber, setOrderNumber] = useState("");
  const [purchases, setPurchases] = useState<Purchase[] | null>(null);
  const [purchase, setPurchase] = useState<Purchase | null>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    let active = true;
    getAuthPage<Review>(`/reviews/moderation?page=${page}&limit=${pageSize}`)
      .then(({ data, meta }) => {
        if (active) {
          setResult({ reviews: data, total: meta.total });
          setError(false);
        }
      })
      .catch((caught: unknown) => {
        console.error("Could not load reviews:", caught);
        if (active) setError(true);
      });
    return () => { active = false; };
  }, [page, reload]);

  async function searchPurchases(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (searching || updating) return;
    setSearching(true);
    setPurchase(null);
    setPurchases(null);
    setActionError("");
    try {
      const data = await getAuthData<Purchase[]>(`/reviews/moderation/eligible-purchases?orderNumber=${encodeURIComponent(orderNumber.trim())}`);
      setPurchases(data);
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "The order could not be found.");
    } finally {
      setSearching(false);
    }
  }

  async function saveReview(content: ReviewContent, reviewId?: string) {
    if (updating || (!reviewId && !purchase)) return;
    setUpdating(reviewId ?? "new");
    setActionError("");
    setNotice("");
    const data = { rating: content.rating, ...(content.title ? { title: content.title } : {}), ...(content.body ? { body: content.body } : {}) };
    try {
      if (reviewId) {
        const updated = await patchAuthData<{ rating: number; title: string | null; body: string | null }>(`/reviews/${encodeURIComponent(reviewId)}/content`, data);
        setResult((current) => current && {
          ...current,
          reviews: current.reviews.map((review) => review.id === reviewId ? { ...review, ...updated } : review),
        });
        setEditing(null);
        setNotice("Review updated. It is still awaiting approval.");
      } else if (purchase) {
        await postAuthData("/reviews/moderation", { ...data, orderItemId: purchase.id });
        setAdding(false);
        setPurchase(null);
        setPurchases(null);
        setOrderNumber("");
        setPage(1);
        setResult(null);
        setReload((value) => value + 1);
        setNotice("Review added. It is awaiting approval.");
      }
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "The review could not be saved.");
    } finally {
      setUpdating(null);
    }
  }

  async function moderate(id: string, status: "PUBLISHED" | "REJECTED") {
    if (updating) return;
    setUpdating(id);
    setActionError("");
    setNotice("");
    try {
      const updated = await patchAuthData<{ status: "PUBLISHED" | "REJECTED" }>(
        `/reviews/${encodeURIComponent(id)}/moderation`,
        { status },
      );
      setResult((current) => current && {
        ...current,
        reviews: current.reviews.map((review) =>
          review.id === id ? { ...review, status: updated.status } : review,
        ),
      });
      setNotice(status === "PUBLISHED" ? "Review published." : "Review rejected.");
    } catch (caught) {
      console.error("Could not moderate review:", caught);
      setActionError(caught instanceof Error ? caught.message : "The review could not be updated. Please try again.");
    } finally {
      setUpdating(null);
    }
  }

  return (
    <section className="mt-6">
      <PageHeading eyebrow="Store workspace" title="Reviews" description="Approve or reject customer feedback before it appears on the storefront." />
      {!adding && <button type="button" disabled={updating !== null || editing !== null} onClick={() => { setAdding(true); setActionError(""); setNotice(""); }} className="mb-4 rounded-lg bg-[#101b36] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Add customer review</button>}
      {adding && (
        <div className="mb-5 rounded-2xl border border-[#e5ebf3] bg-white p-5">
          <h2 className="font-semibold">Add customer review</h2>
          <p className="mt-1 text-sm text-[#526783]">Enter feedback provided by the customer. Search for their delivered order and select a product. The review requires approval.</p>
          <form onSubmit={searchPurchases} className="mt-3 flex flex-wrap items-end gap-2">
            <label className="flex-1 text-sm font-medium">Order number
              <input required maxLength={40} value={orderNumber} onChange={(event) => { setOrderNumber(event.target.value); setPurchases(null); setPurchase(null); }} disabled={searching || updating !== null} className={inputClass} />
            </label>
            <button type="submit" disabled={searching || updating !== null} className="rounded-lg border border-[#d6dce4] px-3 py-2 text-sm font-semibold disabled:opacity-50">{searching ? "Searching..." : "Find purchases"}</button>
          </form>
          {purchases && purchases.length === 0 && <p className="mt-3 text-sm text-[#526783]">No eligible purchases found. The order must be delivered and linked to a customer account.</p>}
          {purchases && purchases.length > 0 && (
            <div className="mt-3 space-y-2">
              <p className="text-sm font-medium">Choose a purchased product:</p>
              {purchases.map((item) => <button key={item.id} type="button" onClick={() => setPurchase(item)} disabled={updating !== null} aria-pressed={purchase?.id === item.id} className={`block w-full rounded-lg border px-3 py-2 text-left text-sm disabled:opacity-50 ${purchase?.id === item.id ? "border-[#17352a] bg-[#f0f7f3]" : "border-[#d6dce4]"}`}>
                {item.productNameSnapshot} — {item.order.user.firstName || "Customer"}{item.order.user.email ? ` (${item.order.user.email})` : ""}
              </button>)}
            </div>
          )}
          {purchase ? <ReviewForm key={purchase.id} busy={updating !== null} onSave={(content) => saveReview(content)} onCancel={() => { setAdding(false); setPurchase(null); setPurchases(null); }} /> : (
            <button type="button" disabled={searching || updating !== null} onClick={() => { setAdding(false); setPurchases(null); }} className="mt-3 text-sm font-semibold underline disabled:opacity-50">Cancel</button>
          )}
        </div>
      )}
      {notice && <p role="status" className="mb-4 text-sm text-green-700">{notice}</p>}
      {actionError && <p role="alert" className="mb-4 text-sm text-rose-700">{actionError}</p>}
      {error ? <p role="alert" className="text-sm text-rose-700">Reviews could not be loaded. Check your permissions and try again.</p> : !result ? (
        <p role="status" className="text-sm text-[#778296]">Loading reviews…</p>
      ) : (
        <div className="rounded-2xl border border-[#e5ebf3] bg-white">
          {result.reviews.length === 0 ? <p className="p-5 text-sm text-[#778296]">No reviews found.</p> : (
            <ul className="divide-y divide-[#edf1f6]">
              {result.reviews.map((review) => (
                <li key={review.id} className="p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-[#142039]">{review.user?.firstName || "Customer"}</p>
                    <div className="flex items-center gap-3"><StatusPill status={review.status} /><ReviewStars rating={review.rating} /></div>
                  </div>
                  {review.title && <p className="mt-2 text-sm font-medium text-[#526783]">{review.title}</p>}
                  {review.body && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[#778ba7]">{review.body}</p>}
                  <p className="mt-2 text-xs text-[#8a9bb5]">{review.product?.name ?? "Product unavailable"}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {review.status === "PENDING" && editing !== review.id && (
                      <button type="button" disabled={updating !== null || editing !== null || adding} onClick={() => { setEditing(review.id); setActionError(""); setNotice(""); }} className="rounded-lg border border-[#d6dce4] px-3 py-2 text-sm font-semibold text-[#526783] disabled:opacity-50">Edit</button>
                    )}
                    {review.status !== "PUBLISHED" && (
                      <button type="button" disabled={updating !== null || editing !== null || adding} onClick={() => void moderate(review.id, "PUBLISHED")} className="rounded-lg bg-[#17352a] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
                        {updating === review.id ? "Updating..." : "Approve"}
                      </button>
                    )}
                    {review.status !== "REJECTED" && (
                      <button type="button" disabled={updating !== null || editing !== null || adding} onClick={() => void moderate(review.id, "REJECTED")} className="rounded-lg border border-[#d6dce4] px-3 py-2 text-sm font-semibold text-[#526783] disabled:opacity-50">
                        {updating === review.id ? "Updating..." : "Reject"}
                      </button>
                    )}
                  </div>
                  {editing === review.id && <ReviewForm initial={{ rating: review.rating, title: review.title ?? "", body: review.body ?? "" }} busy={updating !== null} onSave={(content) => saveReview(content, review.id)} onCancel={() => setEditing(null)} />}
                </li>
              ))}
            </ul>
          )}
          {!adding && !editing && updating === null && <Pagination page={page} pageSize={pageSize} totalItems={result.total} onPageChange={(next) => {
            if (next !== page) { setResult(null); setError(false); setPage(next); }
          }} />}
        </div>
      )}
    </section>
  );
}
