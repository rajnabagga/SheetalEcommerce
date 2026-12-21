"use client";

import { useEffect, useState } from "react";
import { getAuthData, putAuthData } from "@/lib/auth-client";

type HeaderItem = {
  id: string;
  name: string;
  isActive: boolean;
  showInHeader: boolean;
  navOrder: number;
};
type FooterLink = { label: string; href: string; hidden?: boolean };
type FooterSettings = {
  quickLinksTitle: string;
  quickLinks: FooterLink[];
  policiesTitle: string;
  policyLinks: FooterLink[];
} & Record<string, unknown>;

type Row = { key: string; label: string; hint?: string; visible: boolean };

function move<T>(list: T[], from: number, to: number) {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function MenuList({
  rows,
  onMove,
  onToggle,
}: {
  rows: Row[];
  onMove: (from: number, to: number) => void;
  onToggle: (index: number) => void;
}) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  if (rows.length === 0)
    return <p className="mt-4 text-sm text-[#667085]">Nothing to show yet.</p>;

  function endDrag() {
    setDragIndex(null);
    setOverIndex(null);
  }

  return (
    <ul className="mt-4 divide-y divide-[#eef0f4] rounded-xl border border-[#e8ebf0]">
      {rows.map((row, index) => (
        <li
          key={row.key}
          draggable
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", String(index));
            setDragIndex(index);
          }}
          onDragOver={(event) => {
            if (dragIndex === null) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            if (overIndex !== index) setOverIndex(index);
          }}
          onDrop={(event) => {
            event.preventDefault();
            if (dragIndex !== null && dragIndex !== index) onMove(dragIndex, index);
            endDrag();
          }}
          onDragEnd={endDrag}
          className={`flex cursor-grab items-center gap-3 bg-white px-3 py-2.5 active:cursor-grabbing ${dragIndex === index ? "opacity-40" : ""} ${
            overIndex === index && dragIndex !== null && dragIndex !== index
              ? dragIndex < index
                ? "border-b-2 border-b-[#345b41]"
                : "border-t-2 border-t-[#345b41]"
              : ""
          }`}
        >
          <span
            role="button"
            tabIndex={0}
            aria-label={`Reorder ${row.label}. Drag, or press Alt plus arrow up or down.`}
            onKeyDown={(event) => {
              if (!event.altKey) return;
              if (event.key === "ArrowUp" && index > 0) {
                event.preventDefault();
                onMove(index, index - 1);
              } else if (event.key === "ArrowDown" && index < rows.length - 1) {
                event.preventDefault();
                onMove(index, index + 1);
              }
            }}
            className="select-none px-1 text-lg leading-none text-[#98a2b3] hover:text-[#283548]"
          >
            ⋮⋮
          </span>
          <span className="w-6 text-center text-xs text-[#98a2b3]">{index + 1}</span>
          <div className="min-w-0 flex-1">
            <p
              className={`truncate text-sm font-medium ${row.visible ? "text-[#283548]" : "text-[#98a2b3] line-through"}`}
            >
              {row.label}
            </p>
            {row.hint && <p className="truncate text-xs text-[#98a2b3]">{row.hint}</p>}
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={row.visible}
            aria-label={`${row.visible ? "Hide" : "Show"} ${row.label}`}
            onClick={() => onToggle(index)}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${row.visible ? "bg-[#345b41]" : "bg-[#d0d5dd]"}`}
          >
            <span
              className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${row.visible ? "left-[22px]" : "left-0.5"}`}
            />
          </button>
        </li>
      ))}
    </ul>
  );
}
function Message({ error, notice }: { error: string; notice: string }) {
  return (
    <>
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
    </>
  );
}

const saveButton =
  "mt-5 rounded-lg bg-[#345b41] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#2a4a35] disabled:opacity-60";

export function NavigationManagement() {
  const [header, setHeader] = useState<HeaderItem[] | null>(null);
  const [footer, setFooter] = useState<FooterSettings | null>(null);
  const [headerState, setHeaderState] = useState({
    busy: false,
    error: "",
    notice: "",
  });
  const [footerState, setFooterState] = useState({
    busy: false,
    error: "",
    notice: "",
  });

  useEffect(() => {
    let cancelled = false;
    getAuthData<HeaderItem[]>("/categories/manage")
      .then((data) => {
        if (cancelled) return;
        setHeader(
          [...data].sort(
            (a, b) => a.navOrder - b.navOrder || a.name.localeCompare(b.name),
          ),
        );
      })
      .catch((caught: unknown) => {
        if (!cancelled)
          setHeaderState((state) => ({
            ...state,
            error:
              caught instanceof Error ? caught.message : "Could not load header menu.",
          }));
      });
    getAuthData<FooterSettings>("/footer")
      .then((data) => {
        if (!cancelled) setFooter(data);
      })
      .catch((caught: unknown) => {
        if (!cancelled)
          setFooterState((state) => ({
            ...state,
            error:
              caught instanceof Error ? caught.message : "Could not load footer menu.",
          }));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function saveHeader() {
    if (!header) return;
    setHeaderState({ busy: true, error: "", notice: "" });
    try {
      await putAuthData("/categories/navigation/layout", {
        items: header.map((item) => ({ id: item.id, showInHeader: item.showInHeader })),
      });
      setHeaderState({
        busy: false,
        error: "",
        notice: "Header menu saved. Reload the storefront to see it.",
      });
    } catch (caught) {
      setHeaderState({
        busy: false,
        error: caught instanceof Error ? caught.message : "Could not save header menu.",
        notice: "",
      });
    }
  }

  async function saveFooter() {
    if (!footer) return;
    setFooterState({ busy: true, error: "", notice: "" });
    try {
      const saved = await putAuthData<FooterSettings>("/footer", footer);
      setFooter(saved);
      setFooterState({
        busy: false,
        error: "",
        notice: "Footer menu saved. Reload the storefront to see it.",
      });
    } catch (caught) {
      setFooterState({
        busy: false,
        error: caught instanceof Error ? caught.message : "Could not save footer menu.",
        notice: "",
      });
    }
  }

  function footerRows(group: "quickLinks" | "policyLinks"): Row[] {
    return (footer?.[group] ?? []).map((link, index) => ({
      key: `${group}-${index}-${link.href}`,
      label: link.label,
      hint: link.href,
      visible: !link.hidden,
    }));
  }

  function updateFooter(
    group: "quickLinks" | "policyLinks",
    update: (links: FooterLink[]) => FooterLink[],
  ) {
    setFooter((current) => current && { ...current, [group]: update(current[group]) });
  }

  const card = "mb-8 rounded-2xl border border-[#e8ebf0] bg-white p-5 sm:p-6";

  return (
    <>
      <section aria-labelledby="header-menu-heading" className={card}>
        <h2 id="header-menu-heading" className="text-lg font-semibold text-[#283548]">
          Header menu
        </h2>
        <p className="mt-1 text-sm text-[#667085]">
          Categories shown in the storefront header, in this order. Items that don’t
          fit appear under “More”. Hiding an item here only removes it from the
          header menu.
        </p>
        <Message error={headerState.error} notice={headerState.notice} />
        {!header ? (
          !headerState.error && (
            <p className="mt-4 text-sm text-[#667085]">Loading header menu…</p>
          )
        ) : (
          <>
            <MenuList
              rows={header.map((item) => ({
                key: item.id,
                label: item.name,
                hint: item.isActive
                  ? undefined
                  : "Inactive category — not shown on the store",
                visible: item.showInHeader,
              }))}
              onMove={(from, to) => setHeader((list) => list && move(list, from, to))}
              onToggle={(index) =>
                setHeader(
                  (list) =>
                    list &&
                    list.map((item, i) =>
                      i === index
                        ? { ...item, showInHeader: !item.showInHeader }
                        : item,
                    ),
                )
              }
            />
            <button
              type="button"
              className={saveButton}
              disabled={headerState.busy}
              onClick={() => void saveHeader()}
            >
              {headerState.busy ? "Saving…" : "Save header menu"}
            </button>
          </>
        )}
      </section>

      <section aria-labelledby="footer-menu-heading" className={card}>
        <h2 id="footer-menu-heading" className="text-lg font-semibold text-[#283548]">
          Footer menu
        </h2>
        <p className="mt-1 text-sm text-[#667085]">
          Show, hide and reorder footer links. To change link text or URLs, use Footer
          settings under Website settings.
        </p>
        <Message error={footerState.error} notice={footerState.notice} />
        {!footer ? (
          !footerState.error && (
            <p className="mt-4 text-sm text-[#667085]">Loading footer menu…</p>
          )
        ) : (
          <>
            {(
              [
                ["quickLinks", footer.quickLinksTitle],
                ["policyLinks", footer.policiesTitle],
              ] as const
            ).map(([group, title]) => (
              <div key={group} className="mt-5">
                <h3 className="text-sm font-semibold text-[#283548]">{title}</h3>
                <MenuList
                  rows={footerRows(group)}
                  onMove={(from, to) =>
                    updateFooter(group, (links) => move(links, from, to))
                  }
                  onToggle={(index) =>
                    updateFooter(group, (links) =>
                      links.map((link, i) =>
                        i === index ? { ...link, hidden: !link.hidden } : link,
                      ),
                    )
                  }
                />
              </div>
            ))}
            <button
              type="button"
              className={saveButton}
              disabled={footerState.busy}
              onClick={() => void saveFooter()}
            >
              {footerState.busy ? "Saving…" : "Save footer menu"}
            </button>
          </>
        )}
      </section>
    </>
  );
}
