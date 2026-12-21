import type { AboutPageImage, AboutPageLayout } from "@sheetal/types";
import Link from "next/link";
import { TextPageBody } from "@/components/storefront/managed-text";

function PageImage({
  image,
  className,
  priority = false,
}: {
  image: AboutPageImage;
  className: string;
  priority?: boolean;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded data URLs and local defaults
    <img
      src={image.src}
      alt={image.alt}
      className={className}
      loading={priority ? "eager" : "lazy"}
    />
  );
}

export function AboutTextPage({
  title,
  contentHtml,
  layout,
}: {
  title: string;
  contentHtml: string;
  layout: AboutPageLayout;
}) {
  return (
    <article>
      <PageImage
        image={layout.hero}
        priority
        className="h-48 w-full object-cover sm:h-[clamp(240px,31vw,440px)]"
      />
      <div className="border-b border-[#e9d8b7] bg-[#fafafa] px-5 py-5 text-center text-[#80551d]">
        <h1 className="break-words font-serif text-2xl sm:text-3xl">{title}</h1>
        <nav aria-label="Breadcrumb" className="mt-2 text-xs">
          <Link href="/" className="hover:underline">
            Home
          </Link>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">{title}</span>
        </nav>
      </div>
      <section className="bg-[#f8f8f8] px-5 py-12 sm:px-8 sm:py-16 lg:py-20">
        <div className="mx-auto grid max-w-[1440px] items-center gap-8 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)] lg:gap-16">
          <PageImage
            image={layout.journeyImage}
            className="mx-auto max-h-[570px] w-full max-w-[500px] object-contain"
          />
          <div>
            <h2 className="flex items-center gap-4 break-words font-serif text-3xl text-[#80551d] sm:text-4xl">
              <span aria-hidden="true" className="h-px w-10 shrink-0 bg-[#bd9951]" />
              {layout.journeyHeading}
              <span aria-hidden="true" className="h-px w-10 shrink-0 bg-[#bd9951]" />
            </h2>
            <TextPageBody html={contentHtml} />
          </div>
        </div>
      </section>
      <section className="bg-white px-5 py-12 sm:px-8 sm:py-16">
        <div className="mx-auto max-w-[1440px]">
          <PageImage
            image={layout.storyImage}
            className="mx-auto aspect-[3/2] w-full max-w-[900px] rounded-[36px] object-cover"
          />
          <div className="mx-auto mt-12 max-w-[1100px] text-center">
            <h2 className="break-words font-serif text-3xl leading-tight text-[#80551d] sm:text-4xl">
              {layout.storyHeading}
            </h2>
            <div className="mx-auto mt-5 max-w-[850px]">
              <TextPageBody html={layout.storyHtml} />
            </div>
          </div>
          <div className="mt-14 grid items-center gap-8 md:grid-cols-2 lg:mt-20 lg:gap-12">
            <PageImage
              image={layout.craftImage}
              className="aspect-[3/2] w-full rounded-[36px] object-cover"
            />
            <div>
              <h2 className="break-words font-serif text-3xl text-[#80551d] sm:text-4xl">
                {layout.craftHeading}
              </h2>
              <div className="mt-5">
                <TextPageBody html={layout.craftHtml} />
              </div>
            </div>
          </div>
        </div>
      </section>
    </article>
  );
}
