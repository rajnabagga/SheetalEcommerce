"use client";

import type { AboutPageImage, AboutPageLayout } from "@sheetal/types";
import type { ReactNode } from "react";
import { useRef } from "react";
import { RichTextField } from "@/components/admin/rich-text-field";
import { prepareImage } from "@/lib/prepare-image";
import journeyImage from "../../../../storefront/public/banners/about-sbs-model.png";
import jugniImage from "../../../../storefront/public/banners/hero-jugni.png";
import sherwaniImage from "../../../../storefront/public/banners/hero-sherwani.png";

const fieldClass =
  "w-full rounded-lg border border-[#dfe4eb] bg-white px-3 py-2 text-sm text-[#344054]";
type ImageKey = "hero" | "journeyImage" | "storyImage" | "craftImage" | "homepage";
const builtInPreviews: Record<string, string> = {
  "/banners/about-sbs-model.png": journeyImage.src,
  "/banners/hero-jugni.png": jugniImage.src,
  "/banners/hero-sherwani.png": sherwaniImage.src,
};

export function AboutPageFields({
  value,
  onChange,
  disabled,
  onUploadingChange,
  onError,
  onImageChange,
  journeyContent,
}: {
  value: AboutPageLayout;
  onChange: (value: AboutPageLayout) => void;
  disabled: boolean;
  onUploadingChange: (uploading: boolean) => void;
  onError: (message: string) => void;
  onImageChange: (key: ImageKey, update: Partial<AboutPageImage>) => void;
  journeyContent: ReactNode;
}) {
  const fileInputs = useRef<Partial<Record<ImageKey, HTMLInputElement | null>>>({});

  function imageField(key: ImageKey, label: string, hint: string) {
    const image = key === "homepage" ? value.homepage.image : value[key];
    function updateImage(update: Partial<AboutPageImage>) {
      onImageChange(key, update);
    }
    return (
      <div className="grid gap-2 rounded-lg border border-[#e3e7ed] p-3">
        <p className="text-sm font-semibold text-[#344054]">{label}</p>
        <p className="text-xs text-[#667085]">
          {hint} Images are resized automatically; any aspect ratio is accepted.
        </p>
        {/* eslint-disable-next-line @next/next/no-img-element -- local and uploaded previews */}
        <img
          src={builtInPreviews[image.src] ?? image.src}
          alt={`${label} preview`}
          className="h-40 w-full rounded bg-[#f7f9fc] object-contain"
        />
        <div>
          <button
            type="button"
            disabled={disabled}
            aria-label={`Upload ${label.toLowerCase()}`}
            onClick={() => fileInputs.current[key]?.click()}
            className="rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1c3025] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#273c31] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Upload image
          </button>
          <input
            ref={(element) => { fileInputs.current[key] = element; }}
            type="file"
            accept="image/*"
            aria-label={`${label} file`}
            hidden
            disabled={disabled}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              onError("");
              onUploadingChange(true);
              try {
                updateImage({
                  src: await prepareImage(file, "jpeg", { fitToLimit: true }),
                  alt: "",
                });
              } catch (error) {
                onError(
                  error instanceof Error
                    ? error.message
                    : "Could not prepare the image.",
                );
              } finally {
                onUploadingChange(false);
              }
            }}
          />
        </div>
        <label className="grid gap-1 text-sm text-[#344054]">
          {label} alternative text
          <input
            className={fieldClass}
            maxLength={180}
            value={image.alt}
            disabled={disabled}
            onChange={(event) => updateImage({ alt: event.target.value })}
          />
          <span className="text-xs text-[#667085]">
            Describe the image, or leave empty if decorative.
          </span>
        </label>
      </div>
    );
  }

  return (
    <div className="grid gap-5">
      <fieldset
        disabled={disabled}
        className="grid gap-4 rounded-lg border border-[#dfe4eb] p-4"
      >
        <legend className="px-2 text-base font-semibold text-[#344054]">
          Homepage About Us section
        </legend>
        <p className="text-sm text-[#667085]">
          These fields affect only the homepage, not the full About Us page. Use
          Homepage section visibility to show or hide this section.
        </p>
        <label className="grid gap-1 text-sm text-[#344054]">
          Homepage heading
          <input
            required
            maxLength={180}
            className={fieldClass}
            value={value.homepage.heading}
            onChange={(event) =>
              onChange({
                ...value,
                homepage: { ...value.homepage, heading: event.target.value },
              })
            }
          />
        </label>
        <label className="grid gap-1 text-sm text-[#344054]">
          Homepage subtitle
          <input
            maxLength={180}
            className={fieldClass}
            value={value.homepage.subtitle}
            onChange={(event) =>
              onChange({
                ...value,
                homepage: { ...value.homepage, subtitle: event.target.value },
              })
            }
          />
        </label>
        <label className="grid gap-1 text-sm text-[#344054]">
          Homepage description
          <textarea
            required
            maxLength={5000}
            rows={5}
            className={fieldClass}
            value={value.homepage.description}
            onChange={(event) =>
              onChange({
                ...value,
                homepage: { ...value.homepage, description: event.target.value },
              })
            }
          />
        </label>
        {imageField("homepage", "Homepage image", "Recommended: portrait image.")}
        <label className="grid gap-1 text-sm text-[#344054]">
          Homepage button label
          <input
            required
            maxLength={60}
            className={fieldClass}
            value={value.homepage.buttonLabel}
            onChange={(event) =>
              onChange({
                ...value,
                homepage: { ...value.homepage, buttonLabel: event.target.value },
              })
            }
          />
          <span className="text-xs text-[#667085]">
            Links to /pages/about-us. Publish the About Us page to make the destination
            available.
          </span>
        </label>
      </fieldset>
      <h3 className="text-base font-semibold text-[#344054]">Full About Us page</h3>
      {imageField("hero", "Top banner", "Recommended: wide landscape image.")}
      {imageField("journeyImage", "Journey image", "Recommended: portrait image.")}
      <label className="grid gap-1 text-sm text-[#344054]">
        Journey heading
        <input
          required
          maxLength={180}
          className={fieldClass}
          value={value.journeyHeading}
          disabled={disabled}
          onChange={(event) =>
            onChange({ ...value, journeyHeading: event.target.value })
          }
        />
      </label>
      {journeyContent}
      {imageField("storyImage", "Story image", "Recommended: landscape image.")}
      <label className="grid gap-1 text-sm text-[#344054]">
        Story heading
        <input
          required
          maxLength={180}
          className={fieldClass}
          value={value.storyHeading}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, storyHeading: event.target.value })}
        />
      </label>
      <RichTextField
        label="Story content"
        onUploadingChange={onUploadingChange}
        disabled={disabled}
        value={{ text: value.storyHtml, html: value.storyHtml }}
        onChange={(content) => onChange({ ...value, storyHtml: content.html ?? "" })}
        enableTablesAndLinks
      />
      {imageField("craftImage", "Craftsmanship image", "Recommended: landscape image.")}
      <label className="grid gap-1 text-sm text-[#344054]">
        Craftsmanship heading
        <input
          required
          maxLength={180}
          className={fieldClass}
          value={value.craftHeading}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, craftHeading: event.target.value })}
        />
      </label>
      <RichTextField
        label="Craftsmanship content"
        onUploadingChange={onUploadingChange}
        disabled={disabled}
        value={{ text: value.craftHtml, html: value.craftHtml }}
        onChange={(content) => onChange({ ...value, craftHtml: content.html ?? "" })}
        enableTablesAndLinks
      />
    </div>
  );
}
