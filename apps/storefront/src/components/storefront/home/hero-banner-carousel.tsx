"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { apiGet } from "@/lib/storefront-api";

type HeroBanner = {
  id: string;
  name: string;
  imageUrl: string;
  mobileImageUrl?: string | null;
  altText: string | null;
  destinationUrl: string | null;
  contain?: boolean;
};

const HERO_PLACEMENT = "homepage-hero";

// Shown when no banners have been published from admin.
const defaultBanners: HeroBanner[] = [
  {
    id: "default-sherwani",
    name: "Sherwani collection",
    imageUrl: "/banners/hero-sherwani.png",
    altText: "Model wearing an embroidered ivory sherwani with a dupatta",
    destinationUrl: "/search?q=sherwani",
    contain: true,
  },
  {
    id: "default-jugni",
    name: "Jugni — Celebration Essentials",
    imageUrl: "/banners/hero-jugni.png",
    altText: "Jugni celebration essentials: model in a red embroidered kurta set",
    destinationUrl: "/search?q=kurta",
  },
];

function SlideImage({ banner, priority, onLoad, onError }: {
  banner: HeroBanner;
  priority: boolean;
  onLoad?: () => void;
  onError?: () => void;
}) {
  const alt = banner.altText ?? banner.name;
  const loading = priority ? "eager" : "lazy";
  if (banner.contain) {
    // Portrait artwork: blurred copy fills the width, sharp copy is shown whole.
    return (
      <div className="relative h-full w-full overflow-hidden bg-[#e9e2d6]">
        {/* eslint-disable-next-line @next/next/no-img-element -- decorative backdrop */}
        <img
          src={banner.imageUrl}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full scale-110 object-cover opacity-70 blur-2xl"
        />
        {/* eslint-disable-next-line @next/next/no-img-element -- static banner */}
        <img
          src={banner.imageUrl}
          alt={alt}
          loading={loading}
          onLoad={onLoad}
          onError={onError}
          draggable={false}
          className="relative mx-auto h-full w-auto max-w-full object-contain"
        />
      </div>
    );
  }
  return (
    <picture className="block h-full w-full">
      {banner.mobileImageUrl && (
        <source media="(max-width: 767px)" srcSet={banner.mobileImageUrl} />
      )}
      <img
        src={banner.imageUrl}
        alt={alt}
        loading={loading}
        onLoad={onLoad}
        onError={onError}
        draggable={false}
        className="h-full w-full object-cover"
      />
    </picture>
  );
}

function HeroLoader({ overlay = false }: { overlay?: boolean }) {
  return (
    <div
      role="status"
      aria-label="Loading featured banners"
      className={`${overlay ? "absolute inset-0 z-10" : "h-[calc(100svh-95px)] min-h-[420px]"} flex items-center justify-center bg-[#112f23]`}
    >
      <span className="block h-[77px] w-[168px] overflow-hidden motion-safe:animate-pulse" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- display only the logo mark */}
        <img src="/logo.png" alt="" width={168} height={139} className="h-auto w-full max-w-none" />
      </span>
    </div>
  );
}

export function HeroBannerCarousel() {
  const [fetched, setFetched] = useState<HeroBanner[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [firstImageLoaded, setFirstImageLoaded] = useState(false);
  const [active, setActive] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    apiGet<HeroBanner[]>(`/banners?placement=${HERO_PLACEMENT}&limit=6`)
      .then((data) => {
        if (!cancelled) setFetched(data);
      })
      .catch((error: unknown) => {
        console.error("Could not load hero banners:", error);
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const goTo = useCallback((index: number) => {
    const track = trackRef.current;
    if (!track) return;
    track.scrollTo({ left: index * track.clientWidth, behavior: "smooth" });
  }, []);

  if (loadError) {
    return (
      <p role="alert" className="bg-[#112f23] px-5 py-12 text-center text-sm text-white">
        Featured banners could not be loaded. Please try again later.
      </p>
    );
  }

  if (!fetched) {
    return <HeroLoader />;
  }

  const banners = fetched.length > 0 ? fetched : defaultBanners;
  const count = banners.length;
  const firstImageError = () => {
    console.error("Could not load the first hero banner image.");
    setLoadError(true);
  };

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured banners"
      aria-busy={!firstImageLoaded}
      className="relative h-[calc(100svh-95px)] min-h-[420px] bg-[#112f23]"
    >
      <div
        ref={trackRef}
        tabIndex={0}
        inert={!firstImageLoaded}
        onScroll={(event) => {
          const track = event.currentTarget;
          setActive(Math.round(track.scrollLeft / track.clientWidth));
        }}
        className="flex h-full snap-x snap-mandatory overflow-x-auto scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {banners.map((banner, index) => {
          const image = (
            <SlideImage
              banner={banner}
              priority={index === 0}
              onLoad={index === 0 ? () => setFirstImageLoaded(true) : undefined}
              onError={index === 0 ? firstImageError : undefined}
            />
          );
          return (
            <div
              key={banner.id}
              role="group"
              aria-roledescription="slide"
              aria-label={`${index + 1} of ${count}`}
              className="relative h-full w-full shrink-0 snap-center"
            >
              {banner.destinationUrl ? (
                <Link
                  href={banner.destinationUrl}
                  aria-label={banner.name}
                  className="block h-full w-full"
                >
                  {image}
                </Link>
              ) : (
                image
              )}
            </div>
          );
        })}
      </div>

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[clamp(2rem,4.8vw,5.7rem)] bg-[url('/banners/hero-brush-edge.png')] bg-[length:auto_100%] bg-bottom bg-repeat-x"
      />

      {count > 1 && (
        <>
          <button
            type="button"
            disabled={!firstImageLoaded}
            aria-label="Previous banner"
            onClick={() => goTo((active - 1 + count) % count)}
            className="absolute left-3 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-xl text-[#112f23] shadow hover:bg-white sm:left-6"
          >
            ‹
          </button>
          <button
            type="button"
            disabled={!firstImageLoaded}
            aria-label="Next banner"
            onClick={() => goTo((active + 1) % count)}
            className="absolute right-3 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-xl text-[#112f23] shadow hover:bg-white sm:right-6"
          >
            ›
          </button>
          <div className="absolute inset-x-0 bottom-[calc(clamp(2rem,4.8vw,5.7rem)+0.75rem)] flex justify-center gap-2">
            {banners.map((banner, index) => (
              <button
                key={banner.id}
                type="button"
                disabled={!firstImageLoaded}
                aria-label={`Go to banner ${index + 1}`}
                aria-current={index === active}
                onClick={() => goTo(index)}
                className={`h-2.5 rounded-full transition-all ${
                  index === active ? "w-7 bg-[#f7c343]" : "w-2.5 bg-white/70"
                }`}
              />
            ))}
          </div>
        </>
      )}
      {!firstImageLoaded && <HeroLoader overlay />}
    </section>
  );
}
