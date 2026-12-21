"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiGet } from "@/lib/storefront-api";

type DiaryImage = {
  id: string;
  name: string;
  imageUrl: string;
  destinationUrl: string;
};

export function InstagramDiaries() {
  const [images, setImages] = useState<DiaryImage[] | null>(null);
  const [error, setError] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const track = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let cancelled = false;
    apiGet<DiaryImage[]>("/instagram-diaries")
      .then((data) => {
        if (!cancelled) setImages(data);
      })
      .catch((caught: unknown) => {
        console.error("Could not load Instagram Diaries:", caught);
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const element = track.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      setOverflow(element.scrollWidth > element.clientWidth + 1);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [images]);

  const move = useCallback((direction: 1 | -1) => {
    const element = track.current;
    if (!element || element.children.length < 2) return;
    const maximum = element.scrollWidth - element.clientWidth;
    const atStart = element.scrollLeft <= 1;
    const atEnd = element.scrollLeft >= maximum - 1;
    const first = element.children[0].getBoundingClientRect();
    const second = element.children[1].getBoundingClientRect();
    const step = second.left - first.left;
    const next =
      direction === 1 && atEnd
        ? 0
        : direction === -1 && atStart
          ? maximum
          : element.scrollLeft + direction * step;
    element.scrollTo({
      left: next,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }, []);

  useEffect(() => {
    if (!overflow || paused || hovered || focused) return;
    const timer = window.setInterval(() => {
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) move(1);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [overflow, paused, hovered, focused, move]);

  return (
    <section
      aria-labelledby="instagram-diaries-heading"
      className="bg-[#fafafa] py-14 sm:py-20"
    >
      <div className="mx-auto max-w-[1800px] px-5 sm:px-8 lg:px-12">
        <div className="flex items-center justify-center gap-4 sm:gap-8">
          <span aria-hidden="true" className="hidden h-px w-14 bg-[#8a5a14] sm:block" />
          <h2
            id="instagram-diaries-heading"
            className="text-center font-[var(--font-heading)] text-3xl uppercase text-[#6b430c] sm:text-5xl"
          >
            Instagram Diaries
          </h2>
          <span aria-hidden="true" className="hidden h-px w-14 bg-[#8a5a14] sm:block" />
        </div>
        <p className="mt-4 text-center text-sm text-[#596579] sm:text-base">
          Follow our journey and stay updated with the latest trends and styles.
        </p>
        {error ? (
          <p role="alert" className="mt-8 text-center text-sm text-rose-700">
            Instagram Diaries could not be loaded.
          </p>
        ) : !images ? (
          <p role="status" className="mt-8 text-center text-sm text-[#667085]">
            Loading Instagram Diaries…
          </p>
        ) : images.length === 0 ? (
          <p className="mt-8 text-center text-sm text-[#667085]">
            New stories coming soon.
          </p>
        ) : (
          <div
            className="relative mt-8 sm:mt-10"
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onFocusCapture={() => setFocused(true)}
            onBlurCapture={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
            }}
          >
            <ul
              ref={track}
              tabIndex={0}
              aria-label="Instagram Diaries images"
              className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 [scrollbar-width:none] sm:gap-5 [&::-webkit-scrollbar]:hidden"
            >
              {images.map((image) => (
                <li
                  key={image.id}
                  className="w-[75%] shrink-0 snap-start sm:w-[31%] lg:w-[21%]"
                >
                  <a
                    href={image.destinationUrl}
                    className="group block overflow-hidden rounded-xl bg-[#eee8df] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6b430c]"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- uploaded image data */}
                    <img
                      src={image.imageUrl}
                      alt={image.name}
                      loading="lazy"
                      className="aspect-[3/4] w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
                    />
                  </a>
                </li>
              ))}
            </ul>
            {overflow && (
              <>
                <button
                  type="button"
                  onClick={() => move(-1)}
                  aria-label="Previous Instagram Diaries images"
                  className="absolute left-1 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-xl text-[#273c31] shadow hover:bg-white"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => move(1)}
                  aria-label="Next Instagram Diaries images"
                  className="absolute right-1 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-xl text-[#273c31] shadow hover:bg-white"
                >
                  ›
                </button>
                <button
                  type="button"
                  onClick={() => setPaused((current) => !current)}
                  aria-label={`${paused ? "Play" : "Pause"} Instagram Diaries slideshow`}
                  className="absolute bottom-4 right-3 rounded bg-white/90 px-3 py-1 text-xs text-[#273c31] shadow hover:bg-white"
                >
                  {paused ? "Play" : "Pause"}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
