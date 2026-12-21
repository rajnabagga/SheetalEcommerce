"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/admin/icon";
import { getAuthData, patchAuthData } from "@/lib/auth-client";

const sections = [
  { key: "heroBanner", label: "Home Banner", description: "Main hero and slider banner" },
  { key: "aboutSbs", label: "About SBS", description: "Brand introduction section" },
  { key: "hiddenBeauty", label: "Hidden Beauty", description: "Category showcase" },
  { key: "trending", label: "Trending This Week", description: "Trending products carousel" },
  { key: "newArrivals", label: "New Arrivals", description: "Latest product additions" },
  { key: "collections", label: "Collections", description: "Curated collection showcase" },
  { key: "collectionPromotion", label: "Collection Promotion", description: "Lookbook section with sliders" },
  { key: "instagramDiaries", label: "Instagram Diaries", description: "Instagram image carousel" },
  { key: "testimonials", label: "Testimonials", description: "Customer stories" },
  { key: "articles", label: "Latest Blogs", description: "Recent articles" },
] as const;

type SectionKey = (typeof sections)[number]["key"];
type Visibility = Record<SectionKey, boolean>;

export function HomepageVisibilityManagement() {
  const [visibility, setVisibility] = useState<Visibility | null>(null);
  const [topInfoEnabled, setTopInfoEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState<SectionKey | "topInfo" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getAuthData<Visibility>("/homepage-visibility"),
      getAuthData<{ enabled: boolean }>("/top-info-banner"),
    ])
      .then(([values, topInfo]) => {
        if (sections.some(({ key }) => typeof values[key] !== "boolean") ||
            typeof topInfo.enabled !== "boolean") {
          throw new Error("The server returned invalid section visibility settings.");
        }
        if (!cancelled) {
          setVisibility(values);
          setTopInfoEnabled(topInfo.enabled);
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : "Could not load section visibility.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function toggle(key: SectionKey | "topInfo", enabled: boolean) {
    setSaving(key);
    setError("");
    setNotice("");
    try {
      if (key === "topInfo") {
        const result = await patchAuthData<{ enabled: boolean }>("/top-info-banner", { enabled });
        setTopInfoEnabled(result.enabled);
      } else {
        const result = await patchAuthData<{ section: SectionKey; enabled: boolean }>(
          `/homepage-visibility/${key}`,
          { enabled },
        );
        setVisibility((current) => current && { ...current, [result.section]: result.enabled });
      }
      setNotice("Section visibility saved.");
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : "Could not update section visibility.");
    } finally {
      setSaving(null);
    }
  }

  const rows = visibility && topInfoEnabled !== null
    ? [
        { key: "topInfo" as const, label: "Top Info Bar", description: "Announcement strip above the navigation; shown sitewide", enabled: topInfoEnabled },
        ...sections.map((section) => ({ ...section, enabled: visibility[section.key] })),
      ]
    : [];

  return (
    <section
      className="mb-8 rounded-2xl border border-[#e8ebf0] bg-white p-5 sm:p-6"
      aria-labelledby="homepage-visibility-heading"
    >
      <h2 id="homepage-visibility-heading" className="text-lg font-semibold text-[#283548]">
        Homepage sections
      </h2>
      <p className="mt-1 text-sm text-[#667085]">
        Choose which sections appear. Changes save automatically.
      </p>
      {error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="mt-4 text-sm text-[#345b41]">{notice}</p>}
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-[#667085]">
          {error ? "Section visibility could not be loaded." : "Loading section visibility…"}
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-[#edf0f4]">
          {rows.map((row) => (
            <li key={row.key} className="flex items-center gap-4 py-4">
              <span aria-hidden="true" className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${row.enabled ? "bg-emerald-100 text-emerald-600" : "bg-[#f2f4f7] text-[#98a2b3]"}`}>
                <Icon name="eye" size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#283548]">{row.label}</p>
                <p className="mt-1 text-xs text-[#98a2b3]">{row.description}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-label={row.label}
                aria-checked={row.enabled}
                disabled={saving !== null}
                onClick={() => void toggle(row.key, !row.enabled)}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-60 ${row.enabled ? "bg-[#00b982]" : "bg-[#d0d5dd]"}`}
              >
                <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${row.enabled ? "left-[22px]" : "left-0.5"}`} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
