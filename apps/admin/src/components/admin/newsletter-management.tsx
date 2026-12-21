"use client";

import type { NewsletterSubscriptionRecord } from "@sheetal/types";
import { useEffect, useState } from "react";
import { DataTable, PageHeading, Pagination, StatusPill } from "@/components/admin/ui";
import { getAuthPage } from "@/lib/auth-client";

export function NewsletterManagement() {
  const [items, setItems] = useState<NewsletterSubscriptionRecord[] | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: String(page), limit: "20" });
    if (status) params.set("status", status);
    if (query) params.set("search", query);
    getAuthPage<NewsletterSubscriptionRecord>(`/newsletter/subscribers?${params}`)
      .then(({ data, meta }) => {
        if (!active) return;
        setItems(data);
        setTotal(meta.total);
        setLoading(false);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setItems(null);
        setError(
          caught instanceof Error ? caught.message : "Could not load subscribers.",
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, status, query, reload]);

  function refresh() {
    setLoading(true);
    setError("");
    setReload((value) => value + 1);
  }

  return (
    <>
      <PageHeading
        title="Newsletter subscribers"
        description="View subscription and unsubscribe status. No campaigns are sent from this screen."
      >
        <button
          type="button"
          disabled={loading}
          onClick={refresh}
          className="rounded-lg border border-[#dfe4eb] px-3 py-2 text-sm disabled:opacity-50"
        >
          Refresh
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
      <section className="overflow-hidden rounded-2xl border border-[#e8ebf0] bg-white">
        <form
          className="flex flex-wrap gap-3 p-5"
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            setQuery(search.trim());
            refresh();
          }}
        >
          <input
            aria-label="Search subscriber email"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            maxLength={320}
            placeholder="Search email"
            className="min-w-52 flex-1 rounded-lg border border-[#dfe4eb] px-3 py-2 text-sm"
          />
          <select
            aria-label="Subscription status"
            value={status}
            onChange={(event) => {
              setPage(1);
              setStatus(event.target.value);
              setLoading(true);
              setError("");
            }}
            className="rounded-lg border border-[#dfe4eb] px-3 py-2 text-sm"
          >
            <option value="">All statuses</option>
            <option value="PENDING">Pending confirmation</option>
            <option value="SUBSCRIBED">Subscribed</option>
            <option value="UNSUBSCRIBED">Unsubscribed</option>
          </select>
          <button
            type="submit"
            className="rounded-lg border border-[#dfe4eb] px-3 py-2 text-sm hover:bg-[#f5f7f8]"
          >
            Search
          </button>
        </form>
        {loading ? (
          <p role="status" className="p-5 text-sm text-[#667085]">
            Loading subscribers...
          </p>
        ) : items?.length ? (
          <DataTable>
            <thead className="bg-[#f8fafb] text-xs text-[#667085]">
              <tr>
                {["Email", "Status", "Requested", "Subscribed", "Unsubscribed"].map(
                  (heading) => (
                    <th key={heading} className="px-5 py-3 font-medium">
                      {heading}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-t border-[#edf0f4]">
                  <td className="px-5 py-4">{item.email}</td>
                  <td className="px-5 py-4">
                    <StatusPill status={item.status} />
                  </td>
                  <td className="px-5 py-4">
                    {new Date(item.requestedAt).toLocaleString()}
                  </td>
                  <td className="px-5 py-4">
                    {item.subscribedAt
                      ? new Date(item.subscribedAt).toLocaleString()
                      : "—"}
                  </td>
                  <td className="px-5 py-4">
                    {item.unsubscribedAt
                      ? new Date(item.unsubscribedAt).toLocaleString()
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        ) : (
          <p className="p-5 text-sm text-[#667085]">
            {error
              ? "Subscribers could not be loaded. Use Refresh to try again."
              : "No subscribers found."}
          </p>
        )}
        {items && (
          <Pagination
            page={page}
            pageSize={20}
            totalItems={total}
            onPageChange={(value) => {
              setPage(value);
              setLoading(true);
              setError("");
            }}
          />
        )}
      </section>
    </>
  );
}
