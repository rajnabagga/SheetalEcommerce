"use client";

import { useEffect, useState } from "react";
import { apiGet } from "@/lib/storefront-api";

type Testimonial = {
  id: string;
  name: string;
  quote: string;
  imageUrl: string | null;
};

export function Testimonials() {
  const [testimonials, setTestimonials] = useState<Testimonial[] | null>(null);
  const [error, setError] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    let cancelled = false;
    apiGet<Testimonial[]>("/testimonials")
      .then((data) => {
        if (!cancelled) setTestimonials(data);
      })
      .catch((caught: unknown) => {
        console.error("Could not load testimonials:", caught);
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const testimonial = testimonials?.[active];

  return (
    <section
      aria-labelledby="testimonials-heading"
      className="bg-[#f7f7f7] px-5 py-16 sm:px-8 sm:py-20 lg:px-12"
    >
      <div className="mx-auto max-w-[1800px] lg:grid lg:grid-cols-[minmax(260px,1fr)_2fr] lg:items-center">
        <div className="mb-10 lg:mb-0 lg:border-r lg:border-[#d3d9df] lg:py-2 lg:pr-10">
          <p className="text-2xl tracking-wide text-[#ad751e] sm:text-3xl">
            Your Words
          </p>
          <h2
            id="testimonials-heading"
            className="mt-5 max-w-md font-[var(--font-heading)] text-4xl uppercase leading-tight text-[#6b430c] sm:text-5xl"
          >
            What Our
            <br />
            Customers Say
          </h2>
        </div>
        <div className="lg:pl-12">
          {error ? (
            <p role="alert" className="text-sm text-rose-700">
              Testimonials could not be loaded.
            </p>
          ) : !testimonials ? (
            <p role="status" className="text-sm text-[#667085]">
              Loading testimonials…
            </p>
          ) : !testimonial ? (
            <p className="text-sm text-[#667085]">Customer stories coming soon.</p>
          ) : (
            <>
              <div
                aria-live="polite"
                aria-atomic="true"
                className="relative flex flex-col gap-7 sm:flex-row sm:items-start sm:gap-10"
              >
                <span
                  aria-hidden="true"
                  className="absolute -left-2 -top-7 font-serif text-8xl leading-none text-[#b6852c] sm:-left-10"
                >
                  “
                </span>
                <div className="relative mx-auto h-64 w-44 shrink-0 overflow-hidden rounded-[50%/34%] border-4 border-white bg-[#ebe4d9] shadow-lg sm:mx-0 sm:h-80 sm:w-52">
                  {testimonial.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded image data
                    <img
                      src={testimonial.imageUrl}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div
                      aria-hidden="true"
                      className="flex h-full items-center justify-center font-[var(--font-heading)] text-6xl text-[#ad751e]"
                    >
                      {testimonial.name.charAt(0).toUpperCase()}
                    </div>
                  )}
                </div>
                <blockquote className="relative max-w-2xl pr-8 pt-2">
                  <span
                    aria-hidden="true"
                    className="absolute -right-2 -top-5 font-serif text-8xl leading-none text-[#b6852c]"
                  >
                    ”
                  </span>
                  <p className="whitespace-pre-line text-base leading-relaxed text-[#596579] sm:text-lg">
                    “{testimonial.quote}”
                  </p>
                  <footer className="mt-8 text-sm font-semibold uppercase tracking-wide text-[#161616]">
                    {testimonial.name}
                  </footer>
                </blockquote>
              </div>
              {testimonials.length > 1 && (
                <div
                  className="mt-5 flex flex-wrap justify-center"
                  aria-label="Choose a testimonial"
                >
                  {testimonials.map((item, index) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActive(index)}
                      aria-label={`Show testimonial ${index + 1} of ${testimonials.length}`}
                      aria-current={index === active ? "true" : undefined}
                      className="flex size-9 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-[#6b430c]"
                    >
                      <span
                        className={`size-3 rounded-full ${index === active ? "bg-[#8a5a2c]" : "bg-[#c9c9c9]"}`}
                      />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
