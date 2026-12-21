"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiGet, StorefrontApiError } from "@/lib/storefront-api";

type Article = {
  id: string;
  title: string;
  body: string;
  imageUrl: string;
  createdAt: string;
};

function ArticleDate({ date }: { date: string }) {
  return (
    <time dateTime={date} className="text-sm text-[#283548]">
      {new Intl.DateTimeFormat("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(date))}
    </time>
  );
}

function ArticleCard({ article, featured }: { article: Article; featured?: boolean }) {
  return (
    <article className={`relative min-w-0 pb-12 ${featured ? "lg:row-span-2" : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- admin-uploaded image data */}
      <img
        src={article.imageUrl}
        alt=""
        loading="lazy"
        className={`w-full rounded-lg object-cover ${featured ? "aspect-[4/3] lg:h-[520px]" : "aspect-[16/8] lg:h-52"}`}
      />
      <div
        className={`relative -mt-12 ml-auto w-[86%] rounded-3xl bg-white/95 p-5 shadow-lg sm:p-6 ${featured ? "sm:ml-8 sm:w-[72%]" : "lg:-mt-32 lg:w-[58%]"}`}
      >
        <ArticleDate date={article.createdAt} />
        <h3 className="mt-3 break-words font-[var(--font-heading)] text-xl leading-snug text-[#242424]">
          {article.title}
        </h3>
        <Link
          href={`/articles/${article.id}`}
          className="mt-5 inline-flex items-center gap-3 text-xs font-medium uppercase tracking-wide text-[#596579] hover:text-[#6b430c] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#6b430c]"
        >
          <span aria-hidden="true" className="h-px w-10 bg-current" /> Explore more{" "}
          <span className="sr-only">: {article.title}</span>
        </Link>
      </div>
    </article>
  );
}

export function Articles({ all = false }: { all?: boolean }) {
  const [articles, setArticles] = useState<Article[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiGet<Article[]>(all ? "/articles" : "/articles?limit=4")
      .then((data) => {
        if (!cancelled) setArticles(data);
      })
      .catch((caught: unknown) => {
        console.error("Could not load articles:", caught);
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [all]);

  const visible = all ? articles : articles?.slice(0, 3);
  return (
    <section
      aria-labelledby="articles-heading"
      className="bg-[#f7f7f7] px-5 py-14 sm:px-8 sm:py-20 lg:px-12"
    >
      <div className="mx-auto max-w-[1500px]">
        <div className="flex items-center justify-center gap-4">
          <span aria-hidden="true" className="hidden h-px w-12 bg-[#98703b] sm:block" />
          {all ? (
            <h1
              id="articles-heading"
              className="text-center font-[var(--font-heading)] text-4xl text-[#6b430c] sm:text-5xl"
            >
              Latest Articles &amp; Blogs
            </h1>
          ) : (
            <h2
              id="articles-heading"
              className="text-center font-[var(--font-heading)] text-4xl text-[#6b430c] sm:text-5xl"
            >
              Latest Articles &amp; Blogs
            </h2>
          )}
          <span aria-hidden="true" className="hidden h-px w-12 bg-[#98703b] sm:block" />
        </div>
        {error ? (
          <p role="alert" className="mt-8 text-center text-sm text-rose-700">
            Articles could not be loaded.
          </p>
        ) : !visible ? (
          <p role="status" className="mt-8 text-center text-sm text-[#667085]">
            Loading articles…
          </p>
        ) : visible.length === 0 ? (
          <p className="mt-8 text-center text-sm text-[#667085]">
            New articles coming soon.
          </p>
        ) : (
          <>
            <div className="mt-10 grid gap-2 lg:grid-cols-2 lg:gap-x-8">
              {visible.map((article, index) => (
                <ArticleCard
                  key={article.id}
                  article={article}
                  featured={index === 0 && !all}
                />
              ))}
            </div>
            {!all && articles && articles.length > 3 && (
              <div className="text-center">
                <Link
                  href="/articles"
                  className="inline-block border-b border-[#6b430c] pb-1 text-sm font-medium text-[#6b430c]"
                >
                  View all articles
                </Link>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export function ArticleDetail({ id }: { id: string }) {
  const [article, setArticle] = useState<Article | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    apiGet<Article>(`/articles/${encodeURIComponent(id)}`)
      .then((data) => {
        if (!cancelled) setArticle(data);
      })
      .catch((caught: unknown) => {
        console.error("Could not load article:", caught);
        if (!cancelled)
          setError(
            caught instanceof StorefrontApiError &&
              (caught.status === 404 || caught.status === 400)
              ? "This article could not be found."
              : "This article could not be loaded.",
          );
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <div className="mx-auto max-w-[1000px] px-5 py-12 sm:px-8 sm:py-16">
      <Link href="/articles" className="text-sm text-[#6b430c] underline">
        All articles
      </Link>
      {error ? (
        <p role="alert" className="mt-8 text-rose-700">
          {error}
        </p>
      ) : !article ? (
        <p role="status" className="mt-8 text-[#667085]">
          Loading article…
        </p>
      ) : (
        <article className="mt-8">
          <ArticleDate date={article.createdAt} />
          <h1 className="mt-3 break-words font-[var(--font-heading)] text-4xl text-[#6b430c] sm:text-5xl">
            {article.title}
          </h1>
          {/* eslint-disable-next-line @next/next/no-img-element -- admin-uploaded image data */}
          <img
            src={article.imageUrl}
            alt=""
            className="mt-8 max-h-[600px] w-full rounded-lg object-cover"
          />
          <div className="mt-8 whitespace-pre-wrap break-words text-base leading-8 text-[#475467]">
            {article.body}
          </div>
        </article>
      )}
    </div>
  );
}
