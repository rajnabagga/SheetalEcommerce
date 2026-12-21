import { useId } from "react";
import type { ReactNode } from "react";
import { Icon } from "@/components/admin/icon";

const statusStyles = {
  good: "border-emerald-200 bg-emerald-50 text-emerald-700",
  pending: "border-amber-200 bg-amber-50 text-amber-700",
  bad: "border-rose-200 bg-rose-50 text-rose-700",
  neutral: "border-slate-200 bg-slate-50 text-slate-600",
};

export function ReviewStars({ rating }: { rating: number }) {
  return (
    <span role="img" aria-label={`${rating} out of 5 stars`} className="whitespace-nowrap text-base text-[#f6a900]">
      {Array.from({ length: 5 }, (_, index) => <span key={index} aria-hidden="true" className={index < rating ? "" : "text-[#dce2eb]"}>★</span>)}
    </span>
  );
}

export function StatusPill({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  const tone =
    /active|paid|delivered|captured|published|approved|accepted|processed|ready|configured|in stock|returning|shipped|fulfilled/.test(
      normalized,
    )
      ? "good"
      : /pending|processing|scheduled|low stock|needs review|invited|packed|requested|unfulfilled|in transit/.test(
            normalized,
          )
        ? "pending"
        : /cancelled|failed|expired|refunded|archived|out of stock|draft|declined|rejected/.test(
              normalized,
            )
          ? "bad"
          : "neutral";

  return (
    <span
      className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${statusStyles[tone]}`}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {status}
    </span>
  );
}

export function PageHeading({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="mb-7 flex flex-col gap-5 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && (
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#7b8797]">
            {eyebrow}
          </p>
        )}
        <h1 className="text-[26px] font-semibold tracking-[-0.035em] text-[#182334] sm:text-[30px]">
          {title}
        </h1>
        {description && (
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#778296]">
            {description}
          </p>
        )}
      </div>
      {children && <div className="flex shrink-0 flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function DataTable({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] border-collapse text-left text-sm">
        {children}
      </table>
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  totalItems,
  onPageChange,
}: {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const firstItem = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastItem = Math.min(page * pageSize, totalItems);

  return (
    <div className="flex flex-col gap-3 border-t border-[#edf0f4] px-4 py-4 text-xs text-[#778296] sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <p>
        Showing{" "}
        <span className="font-medium text-[#344054]">
          {firstItem}–{lastItem}
        </span>{" "}
        of <span className="font-medium text-[#344054]">{totalItems}</span>
      </p>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page <= 1}
          className="rounded-lg border border-[#e5e9ef] px-3 py-2 font-medium text-[#4f5b6d] transition-colors hover:bg-[#f7f8fa] disabled:cursor-not-allowed disabled:opacity-40"
        >
          Previous
        </button>
        <span className="px-2 text-[#4f5b6d]">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          className="rounded-lg border border-[#e5e9ef] px-3 py-2 font-medium text-[#4f5b6d] transition-colors hover:bg-[#f7f8fa] disabled:cursor-not-allowed disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}

export function Modal({
  title,
  description,
  children,
  onClose,
  width = "max-w-2xl",
  closeDisabled = false,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  onClose: () => void;
  width?: string;
  closeDisabled?: boolean;
}) {
  const titleId = useId();

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-[#101828]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-5"
      onMouseDown={(event) => {
        if (!closeDisabled && event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`max-h-[92vh] w-full overflow-y-auto rounded-t-2xl border border-[#e7eaf0] bg-white shadow-2xl sm:rounded-2xl ${width}`}
      >
        <div className="flex items-start justify-between border-b border-[#edf0f4] px-5 py-5 sm:px-6">
          <div>
            <h2
              id={titleId}
              className="text-lg font-semibold tracking-[-0.02em] text-[#182334]"
            >
              {title}
            </h2>
            {description && (
              <p className="mt-1 text-sm leading-5 text-[#778296]">{description}</p>
            )}
          </div>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={onClose}
            disabled={closeDisabled}
            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-[#768195] transition-colors hover:bg-[#f3f5f8] hover:text-[#344054] disabled:opacity-40"
          >
            <Icon name="close" size={17} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel = "Confirm",
  onConfirm,
  onClose,
  destructive = false,
}: {
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onClose: () => void;
  destructive?: boolean;
}) {
  return (
    <Modal title={title} description={description} onClose={onClose} width="max-w-md">
      <div className="flex justify-end gap-2 px-5 py-4 sm:px-6">
        <button
          type="button"
          onClick={onClose}
          className="h-10 rounded-lg border border-[#e3e7ed] px-4 text-sm font-medium text-[#4f5b6d] transition-colors hover:bg-[#f7f8fa]"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`h-10 rounded-lg px-4 text-sm font-semibold text-white transition-colors ${
            destructive
              ? "bg-rose-600 hover:bg-rose-700"
              : "bg-[#273c31] hover:bg-[#1c3025]"
          }`}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function IconButton({
  label,
  children,
  onClick,
  className = "",
  disabled = false,
}: {
  label: string;
  children: ReactNode;
  onClick?: () => void;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`flex size-9 items-center justify-center rounded-lg border border-[#e5e9ef] text-[#647084] transition-colors hover:bg-[#f4f6f8] hover:text-[#344054] disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
    >
      {children}
    </button>
  );
}
