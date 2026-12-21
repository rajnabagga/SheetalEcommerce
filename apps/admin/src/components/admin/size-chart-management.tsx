"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ConfirmDialog, IconButton, Modal, PageHeading } from "@/components/admin/ui";
import { Icon } from "@/components/admin/icon";
import {
  ApiRequestError,
  deleteAuthData,
  getAuthData,
  postAuthData,
  putAuthData,
} from "@/lib/auth-client";
import { prepareImage } from "@/lib/prepare-image";

type ChartData = { name: string; columns: string[]; rows: string[][] };
type Chart = ChartData & { id: string; _count: { categories: number } };

const fieldClass =
  "h-10 w-full rounded-lg border border-[#e3e7ed] bg-white px-3 text-sm text-[#182334] outline-none focus:border-[#273c31]";
const buttonClass =
  "rounded-lg border border-[#dfe4eb] px-3 py-2 text-sm text-[#344054] hover:bg-[#f7f8fa] disabled:opacity-40";

function blankChart(): ChartData {
  return { name: "", columns: ["Size", "Length", "Waist"], rows: [["", "", ""]] };
}

export function SizeChartManagement() {
  const [charts, setCharts] = useState<Chart[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Chart | "new" | null>(null);
  const [draft, setDraft] = useState<ChartData>(blankChart);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Chart | null>(null);
  const [existingImage, setExistingImage] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageRemoved, setImageRemoved] = useState(false);
  const [imageLoading, setImageLoading] = useState(false);
  const [imageError, setImageError] = useState("");
  const [imageRetry, setImageRetry] = useState(0);

  const load = useCallback(async () => {
    try {
      setCharts(await getAuthData<Chart[]>("/size-charts"));
      setError("");
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not load size charts.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void load();
  }, [load]);

  useEffect(() => {
    if (!editing || editing === "new") return;
    let active = true;
    getAuthData<{ measurementImage: string | null }>(
      `/size-charts/manage/${editing.id}/measurement-image`,
    )
      .then(({ measurementImage }) => {
        if (active) {
          setExistingImage(measurementImage);
          setImageError("");
          setImageLoading(false);
        }
      })
      .catch((caught: unknown) => {
        if (active) {
          setImageError(
            caught instanceof Error
              ? caught.message
              : "Could not load the measurement image.",
          );
          setImageLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [editing, imageRetry]);

  function openForm(chart: Chart | "new") {
    setDraft(
      chart === "new"
        ? blankChart()
        : {
            name: chart.name,
            columns: [...chart.columns],
            rows: chart.rows.map((row) => [...row]),
          },
    );
    setFormError("");
    setExistingImage(null);
    setImageFile(null);
    setImageRemoved(false);
    setImageError("");
    setImageLoading(chart !== "new");
    setEditing(chart);
  }

  function moveColumn(from: number, to: number) {
    if (
      from <= 0 ||
      to <= 0 ||
      from >= draft.columns.length ||
      to >= draft.columns.length ||
      from === to
    )
      return;
    setDraft((current) => {
      const move = (values: string[]) => {
        const next = [...values];
        const [item] = next.splice(from, 1);
        next.splice(to, 0, item);
        return next;
      };
      return {
        ...current,
        columns: move(current.columns),
        rows: current.rows.map(move),
      };
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    setSaving(true);
    setFormError("");
    try {
      const newImage = imageFile ? await prepareImage(imageFile) : undefined;
      const payload = {
        ...draft,
        ...(newImage
          ? { measurementImage: newImage }
          : imageRemoved
            ? { measurementImage: null }
            : {}),
      };
      if (editing === "new") await postAuthData("/size-charts", payload);
      else await putAuthData(`/size-charts/${editing.id}`, payload);
      setEditing(null);
      await load();
    } catch (caught) {
      setFormError(
        caught instanceof ApiRequestError && caught.issues.length
          ? caught.issues[0].message
          : caught instanceof Error
            ? caught.message
            : "Could not save the size chart.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await deleteAuthData(`/size-charts/${deleting.id}`);
      setDeleting(null);
      await load();
    } catch (caught) {
      setDeleting(null);
      setError(
        caught instanceof Error ? caught.message : "Could not delete the size chart.",
      );
    }
  }

  return (
    <div>
      <PageHeading
        eyebrow="Administration"
        title="Size charts"
        description="Create reusable charts and assign them to categories."
      >
        <button
          type="button"
          onClick={() => openForm("new")}
          className="flex h-10 items-center gap-2 rounded-lg bg-[#273c31] px-4 text-sm font-semibold text-white"
        >
          <Icon name="plus" size={16} /> Add size chart
        </button>
      </PageHeading>
      {error && (
        <p
          role="alert"
          className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700"
        >
          {error}{" "}
          <button type="button" className="underline" onClick={() => void load()}>
            Retry
          </button>
        </p>
      )}
      {loading ? (
        <p role="status">Loading size charts…</p>
      ) : charts.length === 0 ? (
        !error && (
          <p className="rounded-xl border border-dashed p-10 text-center text-sm text-[#667085]">
            No size charts yet.
          </p>
        )
      ) : (
        <ul className="grid gap-3">
          {charts.map((chart) => (
            <li
              key={chart.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e7eaf0] bg-white p-4"
            >
              <div>
                <h2 className="font-semibold">{chart.name}</h2>
                <p className="mt-1 text-xs text-[#667085]">
                  {chart.rows.length} rows · {chart.columns.length} columns ·{" "}
                  {chart._count.categories} categories
                </p>
              </div>
              <div className="flex gap-2">
                <IconButton
                  label={`Edit ${chart.name}`}
                  onClick={() => openForm(chart)}
                >
                  <Icon name="edit" size={16} />
                </IconButton>
                <IconButton
                  label={`Delete ${chart.name}`}
                  onClick={() => setDeleting(chart)}
                >
                  <Icon name="trash" size={16} />
                </IconButton>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <Modal
          title={editing === "new" ? "New size chart" : "Edit size chart"}
          description={
            editing === "new"
              ? "Rename and reorder up to 8 columns. Measurements must be in inches."
              : `Changes apply to all ${editing._count.categories} assigned categories. Measurements must be in inches.`
          }
          width="max-w-6xl"
          onClose={() => setEditing(null)}
        >
          <form onSubmit={submit} className="grid gap-5 p-5 sm:p-6">
            <label className="grid gap-1 text-sm font-medium">
              Chart name
              <input
                required
                maxLength={160}
                className={fieldClass}
                placeholder="e.g. Women's tops"
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </label>
            <section className="grid gap-2 text-sm">
              <label htmlFor="size-chart-measurement-image" className="font-medium">
                How to measure image
              </label>
              <input
                id="size-chart-measurement-image"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  if (file) {
                    setImageFile(file);
                    setImageRemoved(false);
                  }
                  event.currentTarget.value = "";
                }}
              />
              <p className="text-xs text-[#667085]">
                Optional. Shown in the How to Measure tab for categories using this
                chart. JPEG, PNG or WebP up to 20 MB.
              </p>
              {imageLoading && (
                <p role="status" className="text-xs text-[#667085]">
                  Loading existing image…
                </p>
              )}
              {imageError && (
                <p role="alert" className="text-xs text-rose-700">
                  {imageError}{" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => {
                      setImageLoading(true);
                      setImageRetry((value) => value + 1);
                    }}
                  >
                    Retry
                  </button>
                </p>
              )}
              {existingImage && !imageFile && !imageRemoved && (
                <div className="flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element -- stored admin upload preview */}
                  <img
                    src={existingImage}
                    alt="Current how to measure image"
                    className="max-h-40 max-w-full rounded border object-contain"
                  />
                  <button
                    type="button"
                    className="text-xs text-rose-700 underline"
                    onClick={() => setImageRemoved(true)}
                  >
                    Remove image
                  </button>
                </div>
              )}
              {imageRemoved && (
                <p className="text-xs text-[#667085]">
                  Image will be removed when saved.{" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => setImageRemoved(false)}
                  >
                    Undo
                  </button>
                </p>
              )}
              {imageFile && (
                <p className="text-xs text-[#667085]">
                  Selected: {imageFile.name}{" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => setImageFile(null)}
                  >
                    Clear selection
                  </button>
                </p>
              )}
            </section>
            <section className="rounded-xl border border-[#e3e7ed] bg-[#f8f9fb] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold">Columns</h3>
                  <p className="text-xs text-[#667085]">
                    Drag or use arrows to reorder. The first column stays in place.
                  </p>
                </div>
                <button
                  type="button"
                  className={buttonClass}
                  disabled={draft.columns.length >= 8}
                  onClick={() =>
                    setDraft((current) => ({
                      ...current,
                      columns: [...current.columns, ""],
                      rows: current.rows.map((row) => [...row, ""]),
                    }))
                  }
                >
                  + Add column
                </button>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {draft.columns.map((column, index) => (
                  <div
                    key={index}
                    draggable={index > 0}
                    onDragStart={(event) =>
                      event.dataTransfer.setData("text/plain", String(index))
                    }
                    onDragOver={(event) => {
                      if (index > 0) event.preventDefault();
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const value = event.dataTransfer.getData("text/plain");
                      if (/^\d+$/.test(value)) moveColumn(Number(value), index);
                    }}
                    className="rounded-lg border border-[#e3e7ed] bg-white p-3"
                  >
                    <div className="mb-2 flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold uppercase text-[#667085]">
                        Header {index + 1}
                        {index === 0 ? " (locked)" : ""}
                      </span>
                      {index > 0 && (
                        <span className="flex gap-1">
                          <button
                            type="button"
                            aria-label={`Move column ${index + 1} left`}
                            disabled={index === 1}
                            className={buttonClass}
                            onClick={() => moveColumn(index, index - 1)}
                          >
                            ←
                          </button>
                          <button
                            type="button"
                            aria-label={`Move column ${index + 1} right`}
                            disabled={index === draft.columns.length - 1}
                            className={buttonClass}
                            onClick={() => moveColumn(index, index + 1)}
                          >
                            →
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove column ${index + 1}`}
                            disabled={draft.columns.length <= 2}
                            className={buttonClass}
                            onClick={() =>
                              setDraft((current) => ({
                                ...current,
                                columns: current.columns.filter((_, i) => i !== index),
                                rows: current.rows.map((row) =>
                                  row.filter((_, i) => i !== index),
                                ),
                              }))
                            }
                          >
                            ×
                          </button>
                        </span>
                      )}
                    </div>
                    <input
                      aria-label={`Header ${index + 1}`}
                      required
                      maxLength={80}
                      className={fieldClass}
                      value={column}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          columns: current.columns.map((item, i) =>
                            i === index ? event.target.value : item,
                          ),
                        }))
                      }
                    />
                  </div>
                ))}
              </div>
            </section>
            <section>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold">Size rows</h3>
                <button
                  type="button"
                  className={buttonClass}
                  disabled={draft.rows.length >= 100}
                  onClick={() =>
                    setDraft((current) => ({
                      ...current,
                      rows: [...current.rows, current.columns.map(() => "")],
                    }))
                  }
                >
                  + Add row
                </button>
              </div>
              <p className="mt-1 text-xs text-[#667085]">
                Enter positive inches or a range, such as 32-34. Use unique size labels.
              </p>
              <div className="mt-3 overflow-x-auto rounded-lg border border-[#e3e7ed]">
                <table className="w-full min-w-[600px] text-left text-sm">
                  <thead className="bg-[#f8f9fb]">
                    <tr>
                      {draft.columns.map((column, index) => (
                        <th key={index} scope="col" className="p-3">
                          {column || `Header ${index + 1}`}
                        </th>
                      ))}
                      <th scope="col" className="p-3">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {draft.rows.map((row, rowIndex) => (
                      <tr key={rowIndex} className="border-t border-[#e3e7ed]">
                        {row.map((value, colIndex) => (
                          <td key={colIndex} className="min-w-32 p-2">
                            <input
                              aria-label={`Row ${rowIndex + 1} ${draft.columns[colIndex] || `column ${colIndex + 1}`}`}
                              required
                              maxLength={colIndex === 0 ? 80 : 40}
                              inputMode={colIndex === 0 ? "text" : "decimal"}
                              placeholder={colIndex === 0 ? "S, M, L" : "Inches"}
                              className={fieldClass}
                              value={value}
                              onChange={(event) =>
                                setDraft((current) => ({
                                  ...current,
                                  rows: current.rows.map((item, i) =>
                                    i === rowIndex
                                      ? item.map((cell, j) =>
                                          j === colIndex ? event.target.value : cell,
                                        )
                                      : item,
                                  ),
                                }))
                              }
                            />
                          </td>
                        ))}
                        <td className="p-2">
                          <button
                            type="button"
                            aria-label={`Remove row ${rowIndex + 1}`}
                            className={buttonClass}
                            disabled={draft.rows.length <= 1}
                            onClick={() =>
                              setDraft((current) => ({
                                ...current,
                                rows: current.rows.filter((_, i) => i !== rowIndex),
                              }))
                            }
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            {formError && (
              <p role="alert" className="text-sm text-rose-700">
                {formError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className={buttonClass}
                onClick={() => setEditing(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
              >
                {saving ? "Saving…" : editing === "new" ? "Create chart" : "Save chart"}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {deleting && (
        <ConfirmDialog
          destructive
          title="Delete size chart?"
          description={
            deleting._count.categories
              ? `"${deleting.name}" is assigned to ${deleting._count.categories} categories. Remove the assignments before deleting it.`
              : `Delete "${deleting.name}"? This cannot be undone.`
          }
          confirmLabel="Delete"
          onConfirm={() => void confirmDelete()}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
