"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import type { CatalogProduct } from "@/lib/catalog-product";
import { inchesToCentimetres } from "@/lib/size-chart";
import { apiBaseUrl } from "@/lib/api-base-url";

type Category = CatalogProduct["categories"][number]["category"];
type Tab = "chart" | "measure";

function MeasurementImage({ category }: { category: Category }) {
  const [failed, setFailed] = useState(false);
  const chart = category.sizeChart;
  if (!chart?.hasMeasurementImage) return null;
  const source = `${apiBaseUrl}/size-charts/${encodeURIComponent(chart.id)}/measurement-image?v=${encodeURIComponent(chart.updatedAt)}`;
  return (
    <section className="mb-6">
      <h3 className="mb-2 font-semibold">
        {category.name} — {chart.name}
      </h3>
      {failed ? (
        <p role="alert">The measurement image could not be loaded.</p>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- image is served by the configured API
        <img
          src={source}
          alt={`How to measure for ${chart.name} in ${category.name}`}
          loading="lazy"
          onError={() => setFailed(true)}
          className="max-h-[600px] max-w-full object-contain"
        />
      )}
    </section>
  );
}

export function ProductSizeChart({ categories }: { categories: Category[] }) {
  const charts = categories
    .filter(
      (category) => category.isActive && !category.deletedAt && category.sizeChart,
    )
    .sort((a, b) => a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug));
  const dialog = useRef<HTMLDialogElement>(null);
  const chartTab = useRef<HTMLButtonElement>(null);
  const measureTab = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [tab, setTab] = useState<Tab>("chart");
  const [unit, setUnit] = useState<"in" | "cm">("in");

  function changeTab(next: Tab) {
    setTab(next);
    (next === "chart" ? chartTab : measureTab).current?.focus();
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      changeTab(tab === "chart" ? "measure" : "chart");
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      changeTab(event.key === "Home" ? "chart" : "measure");
    }
  }

  if (!charts.length) {
    return (
      <p className="max-w-40 text-right text-xs text-[#77776f]">
        Size chart is not available for this product.
      </p>
    );
  }

  return (
    <>
      <button
        type="button"
        className="shrink-0 text-sm font-medium underline"
        onClick={() => dialog.current?.showModal()}
      >
        Size chart
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        onClose={() => {
          setTab("chart");
          setUnit("in");
        }}
        className="m-auto max-h-[90vh] w-[min(94vw,900px)] overflow-y-auto rounded-sm bg-white p-5 text-[#344054] shadow-xl backdrop:bg-black/50 sm:p-8"
      >
        <div className="relative text-center">
          <button
            type="button"
            aria-label="Close size chart"
            onClick={() => dialog.current?.close()}
            className="absolute right-0 top-0 flex size-9 items-center justify-center border border-[#8e8e88] text-xl"
          >
            ×
          </button>
          <h2
            id={`${id}-title`}
            className="pr-10 font-[var(--font-heading)] text-3xl text-[#b58e50] sm:pr-0"
          >
            Size Chart
          </h2>
          <p className="mx-auto mt-3 max-w-2xl text-sm text-[#667085]">
            Use these measurements to find your fit. Check the product details for
            whether measurements refer to the body or garment.
          </p>
        </div>
        <div
          role="tablist"
          aria-label="Size chart information"
          className="mt-7 flex justify-center border-y border-[#e5e7eb]"
        >
          <button
            ref={chartTab}
            type="button"
            role="tab"
            id={`${id}-chart-tab`}
            aria-controls={`${id}-chart-panel`}
            aria-selected={tab === "chart"}
            tabIndex={tab === "chart" ? 0 : -1}
            onClick={() => setTab("chart")}
            onKeyDown={onTabKeyDown}
            className={`border-b-2 px-5 py-3 text-sm font-semibold ${tab === "chart" ? "border-[#ff5b27] text-[#ff5b27]" : "border-transparent text-[#667085]"}`}
          >
            Size Chart
          </button>
          <button
            ref={measureTab}
            type="button"
            role="tab"
            id={`${id}-measure-tab`}
            aria-controls={`${id}-measure-panel`}
            aria-selected={tab === "measure"}
            tabIndex={tab === "measure" ? 0 : -1}
            onClick={() => setTab("measure")}
            onKeyDown={onTabKeyDown}
            className={`border-b-2 px-5 py-3 text-sm font-semibold ${tab === "measure" ? "border-[#ff5b27] text-[#ff5b27]" : "border-transparent text-[#667085]"}`}
          >
            How to Measure
          </button>
        </div>
        <div
          role="tabpanel"
          id={`${id}-chart-panel`}
          aria-labelledby={`${id}-chart-tab`}
          hidden={tab !== "chart"}
          className="min-h-52"
        >
          <div
            className="mt-5 flex justify-end"
            role="group"
            aria-label="Measurement unit"
          >
            {(["in", "cm"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={unit === option}
                onClick={() => setUnit(option)}
                className={`border border-[#e0e3e7] px-4 py-2 text-sm font-semibold uppercase ${unit === option ? "bg-[#ff6b00] text-white" : "bg-white text-[#667085]"}`}
              >
                {option}
              </button>
            ))}
          </div>
          {charts.map(
            (category) =>
              category.sizeChart && (
                <section key={category.slug} className="mt-5">
                  <h3 className="text-sm font-semibold">
                    {category.name} — {category.sizeChart.name}
                  </h3>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[400px] border-collapse text-center text-sm">
                      <thead>
                        <tr className="border-b border-[#e5e7eb]">
                          {category.sizeChart.columns.map((column, index) => (
                            <th key={index} scope="col" className="px-3 py-3">
                              {column}
                              {index > 0 ? ` (${unit})` : ""}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {category.sizeChart.rows.map((row, rowIndex) => (
                          <tr key={rowIndex} className="even:bg-[#f7f8f9]">
                            {row.map((value, index) =>
                              index === 0 ? (
                                <th key={index} scope="row" className="px-3 py-3">
                                  {value}
                                </th>
                              ) : (
                                <td key={index} className="px-3 py-3 text-[#667085]">
                                  {unit === "cm" ? inchesToCentimetres(value) : value}
                                </td>
                              ),
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ),
          )}
          <p className="mt-4 text-xs text-[#667085]">
            Centimetre values are converted from inches and rounded to two decimal
            places.
          </p>
        </div>
        <div
          role="tabpanel"
          id={`${id}-measure-panel`}
          aria-labelledby={`${id}-measure-tab`}
          hidden={tab !== "measure"}
          tabIndex={0}
          className="min-h-52 py-6 text-sm leading-6 text-[#667085]"
        >
          {charts.map((category) => (
            <MeasurementImage
              key={`${category.slug}-${category.sizeChart?.updatedAt}`}
              category={category}
            />
          ))}
          <p>
            Use a flexible measuring tape. Keep it level and comfortably snug, without
            pulling it tight.
          </p>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>
              <strong>Bust or chest:</strong> measure around the fullest part, keeping
              the tape level.
            </li>
            <li>
              <strong>Waist:</strong> measure around your natural waist without holding
              your breath.
            </li>
            <li>
              <strong>Hip:</strong> measure around the fullest part of your hips.
            </li>
            <li>
              <strong>Length:</strong> measure the length described for the item, from
              the relevant starting point to the hem.
            </li>
          </ul>
          <p className="mt-3">
            Compare your measurements with the chart and check the product details for
            any fit notes.
          </p>
        </div>
      </dialog>
    </>
  );
}
