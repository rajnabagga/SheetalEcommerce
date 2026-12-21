"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { apiGet } from "@/lib/storefront-api";

type PromotionImage = { id: string; name: string; imageUrl: string };
type Promotion = {
  text: {
    eyebrow: string;
    title: string;
    description: string;
    buttonLabel: string;
    buttonHref: string;
  };
  left: PromotionImage[];
  right: PromotionImage[];
};

function ImageGallery({ images, label }: { images: PromotionImage[]; label: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (paused || hovered || focused || images.length < 2) return;
    const timer = window.setInterval(() => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const element = track.current;
      if (!element) return;
      const next =
        (Math.round(element.scrollLeft / element.clientWidth) + 1) % images.length;
      element.scrollTo({ left: next * element.clientWidth, behavior: "smooth" });
    }, 6000);
    return () => window.clearInterval(timer);
  }, [images.length, paused, hovered, focused]);

  function show(index: number) {
    const element = track.current;
    if (!element) return;
    element.scrollTo({
      left: ((index + images.length) % images.length) * element.clientWidth,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }

  return (
    <div
      role="group"
      aria-label={label}
      className="relative min-w-0 overflow-hidden rounded-xl bg-[#eee8df]"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      {images.length ? (
        <>
          <div
            ref={track}
            tabIndex={0}
            aria-label={`${label} slides`}
            onScroll={(event) => {
              const element = event.currentTarget;
              if (element.clientWidth)
                setActive(Math.round(element.scrollLeft / element.clientWidth));
            }}
            className="flex aspect-[3/2] snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:h-full lg:aspect-auto"
          >
            {images.map((image, index) => (
              <div
                key={image.id}
                role="group"
                aria-roledescription="slide"
                aria-label={`${index + 1} of ${images.length}`}
                className="w-full shrink-0 snap-center"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- uploaded image data */}
                <img
                  src={image.imageUrl}
                  alt={image.name}
                  className="h-full w-full object-cover"
                  loading="lazy"
                />
              </div>
            ))}
          </div>
          {images.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => show(active - 1)}
                aria-label={`Previous ${label} image`}
                className="absolute left-3 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-xl text-[#273c31] shadow hover:bg-white"
              >
                ‹
              </button>
              <button
                type="button"
                onClick={() => show(active + 1)}
                aria-label={`Next ${label} image`}
                className="absolute right-3 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-xl text-[#273c31] shadow hover:bg-white"
              >
                ›
              </button>
              <button
                type="button"
                onClick={() => setPaused((current) => !current)}
                aria-label={`${paused ? "Play" : "Pause"} ${label} slideshow`}
                className="absolute bottom-3 right-3 rounded bg-white/90 px-3 py-1 text-xs text-[#273c31] shadow hover:bg-white"
              >
                {paused ? "Play" : "Pause"}
              </button>
            </>
          )}
        </>
      ) : (
        <div className="flex aspect-[3/2] items-center justify-center text-sm text-[#766750] lg:h-full lg:aspect-auto">
          No image uploaded
        </div>
      )}
    </div>
  );
}

export function CollectionPromotion() {
  const [promotion, setPromotion] = useState<Promotion | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiGet<Promotion>("/homepage-promotion")
      .then((data) => {
        if (!cancelled) setPromotion(data);
      })
      .catch((caught: unknown) => {
        console.error("Could not load collection promotion:", caught);
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error)
    return (
      <p
        role="alert"
        className="bg-[#fafafa] px-5 py-8 text-center text-sm text-rose-700"
      >
        The collection promotion could not be loaded.
      </p>
    );
  if (!promotion)
    return (
      <p
        role="status"
        className="bg-[#fafafa] px-5 py-8 text-center text-sm text-[#667085]"
      >
        Loading collection promotion…
      </p>
    );

  const { text } = promotion;
  return (
    <section
      aria-label="Collection promotion"
      className="bg-[#fafafa] px-5 py-12 sm:px-8 sm:py-16"
    >
      <div className="mx-auto grid max-w-[1800px] gap-5 lg:grid-cols-3 lg:items-stretch lg:gap-8">
        <ImageGallery images={promotion.left} label="Left promotion gallery" />
        <div className="relative flex min-h-[320px] flex-col items-center justify-center rounded-2xl border border-[#d6a64a] px-7 py-10 text-center shadow-[0_12px_25px_rgba(0,0,0,0.10)] lg:min-h-[380px]">
          <p className="text-sm text-[#1f2d3d] sm:text-base">{text.eyebrow}</p>
          <h2 className="mt-5 font-[var(--font-heading)] text-3xl text-[#6b430c] sm:text-4xl">
            {text.title}
          </h2>
          <p className="mt-6 max-w-sm text-base leading-7 text-[#596579]">
            {text.description}
          </p>
          <Link
            href={text.buttonHref}
            className="mt-6 rounded border border-[#1f2d3d] px-9 py-3 text-xs uppercase tracking-[0.18em] text-[#1f2d3d] hover:bg-[#1f2d3d] hover:text-white"
          >
            {text.buttonLabel}
          </Link>
        </div>
        <ImageGallery images={promotion.right} label="Right promotion gallery" />
      </div>
    </section>
  );
}
