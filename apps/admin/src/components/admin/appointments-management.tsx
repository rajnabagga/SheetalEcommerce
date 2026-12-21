"use client";

import type { AppointmentRecord, AppointmentStatus } from "@sheetal/types";
import { useEffect, useState } from "react";
import {
  DataTable,
  Modal,
  PageHeading,
  Pagination,
  StatusPill,
} from "@/components/admin/ui";
import { getAuthPage, patchAuthData, postAuthData } from "@/lib/auth-client";

const buttonClass =
  "rounded-lg border border-[#dfe4eb] px-3 py-2 text-sm font-medium hover:bg-[#f5f7f8] disabled:opacity-50";

export function AppointmentsManagement() {
  const [appointments, setAppointments] = useState<AppointmentRecord[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<AppointmentStatus | "">("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<AppointmentRecord | null>(null);
  const [decision, setDecision] = useState<"ACCEPTED" | "REJECTED" | null>(null);
  const [retryKind, setRetryKind] = useState<"admin" | "customer" | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    getAuthPage<AppointmentRecord>(
      `/appointments?${new URLSearchParams({
        page: String(page),
        limit: "20",
        ...(status ? { status } : {}),
        ...(query ? { search: query } : {}),
      })}`,
    )
      .then((result) => {
        if (!active) return;
        setAppointments(result.data);
        setTotal(result.meta.total);
        setLoading(false);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setAppointments(null);
        setError(
          caught instanceof Error ? caught.message : "Could not load appointments.",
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

  async function update(kind: "decision" | "admin" | "customer") {
    if (!selected || busy || (kind === "decision" && !decision)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved =
        kind === "decision"
          ? await patchAuthData<AppointmentRecord>(`/appointments/${selected.id}`, {
              status: decision,
            })
          : await postAuthData<AppointmentRecord>(
              `/appointments/${selected.id}/retry-email`,
              { kind },
            );
      setSelected(saved);
      setDecision(null);
      setRetryKind(null);
      const emailStatus =
        kind === "admin" ? saved.adminEmailStatus : saved.customerEmailStatus;
      setNotice(
        emailStatus === "SENT"
          ? kind === "decision"
            ? "Appointment updated and customer email sent."
            : "Email sent."
          : emailStatus === "QUEUED"
            ? "Email delivery is in progress or needs review. Refresh before retrying."
            : "Appointment saved, but email delivery failed or could not be confirmed. Check the details before retrying.",
      );
      refresh();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not update the appointment.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeading
        title="Appointments"
        description="Review customization requests, accept or reject them, and track email delivery."
      >
        <button
          type="button"
          className={buttonClass}
          onClick={refresh}
          disabled={loading}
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
      {notice && !selected && (
        <p role="status" className="mb-4 text-sm text-[#345b41]">
          {notice}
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
            aria-label="Search appointments"
            placeholder="Search name, email, phone or city"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            maxLength={200}
            className="min-w-52 flex-1 rounded-lg border border-[#dfe4eb] px-3 py-2 text-sm"
          />
          <select
            aria-label="Appointment status"
            value={status}
            onChange={(event) => {
              setPage(1);
              setStatus(event.target.value as AppointmentStatus | "");
              setLoading(true);
              setError("");
            }}
            className="rounded-lg border border-[#dfe4eb] px-3 py-2 text-sm"
          >
            <option value="">All statuses</option>
            <option value="PENDING">Pending</option>
            <option value="ACCEPTED">Accepted</option>
            <option value="REJECTED">Rejected</option>
          </select>
          <button type="submit" className={buttonClass}>
            Search
          </button>
        </form>
        {loading ? (
          <p role="status" className="p-5 text-sm text-[#667085]">
            Loading appointments...
          </p>
        ) : appointments?.length ? (
          <DataTable>
            <thead className="bg-[#f8fafb] text-xs text-[#667085]">
              <tr>
                {[
                  "Customer",
                  "Contact",
                  "City",
                  "Requested",
                  "Status",
                  "Emails",
                  "",
                ].map((heading) => (
                  <th key={heading} className="px-5 py-3 font-medium">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {appointments.map((item) => (
                <tr key={item.id} className="border-t border-[#edf0f4]">
                  <td className="px-5 py-4">
                    <p className="font-medium">{item.name}</p>
                    <p className="mt-1 text-xs text-[#667085]">{item.email}</p>
                  </td>
                  <td className="px-5 py-4">{item.contact}</td>
                  <td className="px-5 py-4">{item.city}</td>
                  <td className="whitespace-nowrap px-5 py-4">
                    {new Date(item.createdAt).toLocaleDateString()}
                  </td>
                  <td className="px-5 py-4">
                    <StatusPill status={item.status} />
                  </td>
                  <td className="px-5 py-4 text-xs leading-6">
                    Admin: {item.adminEmailStatus}
                    <br />
                    Customer: {item.customerEmailStatus ?? "Awaiting review"}
                  </td>
                  <td className="px-5 py-4">
                    <button
                      type="button"
                      className={buttonClass}
                      onClick={() => {
                        setSelected(item);
                        setDecision(null);
                        setRetryKind(null);
                        setError("");
                        setNotice("");
                      }}
                    >
                      View request
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        ) : (
          <p className="p-5 text-sm text-[#667085]">
            {error
              ? "Appointments could not be loaded. Use Refresh to try again."
              : "No appointments found."}
          </p>
        )}
        {appointments && (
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
      {selected && (
        <Modal
          title="Appointment request"
          onClose={() => {
            setSelected(null);
            setDecision(null);
            setRetryKind(null);
          }}
          closeDisabled={busy}
        >
          <div className="space-y-5 p-5 sm:p-6">
            <StatusPill status={selected.status} />
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              {[
                ["Name", selected.name],
                ["Email", selected.email],
                ["Contact", selected.contact],
                ["Address", selected.address],
                ["City", selected.city],
                ["Pincode", selected.pincode],
                ["Requested", new Date(selected.createdAt).toLocaleString()],
                [
                  "Reviewed",
                  selected.decidedAt
                    ? new Date(selected.decidedAt).toLocaleString()
                    : "Not yet reviewed",
                ],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="mb-1 text-xs text-[#667085]">{label}</dt>
                  <dd className="break-words whitespace-pre-wrap">{value}</dd>
                </div>
              ))}
              <div className="sm:col-span-2">
                <dt className="mb-1 text-xs text-[#667085]">Requirement</dt>
                <dd className="whitespace-pre-wrap break-words">
                  {selected.requirement || "Not provided"}
                </dd>
              </div>
            </dl>
            <div className="space-y-3 rounded-lg bg-[#f8fafb] p-4 text-sm">
              {(["admin", "customer"] as const).map((kind) => {
                const emailStatus =
                  kind === "admin"
                    ? selected.adminEmailStatus
                    : selected.customerEmailStatus;
                const emailError =
                  kind === "admin"
                    ? selected.adminEmailError
                    : selected.customerEmailError;
                return (
                  <div key={kind}>
                    <p>
                      {kind === "admin"
                        ? "Admin notification"
                        : "Customer decision email"}
                      : <strong>{emailStatus ?? "Awaiting review"}</strong>
                    </p>
                    {emailError && (
                      <p className="mt-1 text-xs text-rose-700">
                        {emailError === "EMAIL_DELIVERY_IN_PROGRESS"
                          ? "Delivery is in progress or was interrupted. Wait at least two minutes and check the Gmail sent folder before retrying."
                          : emailError === "EMAIL_DELIVERY_UNKNOWN"
                            ? "Delivery could not be confirmed. Check the Gmail sent folder before retrying."
                            : `${emailError}. Check the API email settings before retrying.`}
                      </p>
                    )}
                    {emailStatus && emailStatus !== "SENT" && (
                      <button
                        type="button"
                        disabled={busy}
                        className={`${buttonClass} mt-2`}
                        onClick={() => setRetryKind(kind)}
                      >
                        Retry {kind} email
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            {retryKind && (
              <div className="space-y-3 rounded-lg border border-[#dfe4eb] p-4">
                <p className="text-sm">
                  Gmail cannot guarantee duplicate-free retries. Check the sent folder
                  before sending this {retryKind} email again.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    className={buttonClass}
                    onClick={() => setRetryKind(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className={`${buttonClass} bg-[#273c31] text-white hover:bg-[#1c3025]`}
                    onClick={() => void update(retryKind)}
                  >
                    Confirm retry
                  </button>
                </div>
              </div>
            )}
            {error && (
              <p role="alert" className="text-sm text-rose-700">
                {error}
              </p>
            )}
            {notice && (
              <p role="status" className="text-sm text-[#345b41]">
                {notice}
              </p>
            )}
            {selected.status === "PENDING" &&
              (decision ? (
                <div className="space-y-3 rounded-lg border border-[#dfe4eb] p-4">
                  <p className="text-sm">
                    {decision === "ACCEPTED" ? "Accept" : "Reject"} this appointment?
                    The customer will be emailed this decision.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      className={buttonClass}
                      onClick={() => setDecision(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className={`${buttonClass} bg-[#273c31] text-white hover:bg-[#1c3025]`}
                      onClick={() => void update("decision")}
                    >
                      {busy ? "Saving..." : "Confirm decision"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-3">
                  <button
                    type="button"
                    className={`${buttonClass} text-emerald-700`}
                    onClick={() => setDecision("ACCEPTED")}
                  >
                    Accept appointment
                  </button>
                  <button
                    type="button"
                    className={`${buttonClass} text-rose-700`}
                    onClick={() => setDecision("REJECTED")}
                  >
                    Reject appointment
                  </button>
                </div>
              ))}
          </div>
        </Modal>
      )}
    </>
  );
}
