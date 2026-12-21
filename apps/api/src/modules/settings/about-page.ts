import { z } from "zod";
import { promotionImageSchema } from "../banners/homepage-promotion.js";
import { MAX_PAGE_HTML_LENGTH, sanitizePageHtml } from "./sanitize-page-html.js";

export const aboutPageKey = (id: string) => `text-page.about.${id}`;

const defaultImages = [
  "/banners/hero-jugni.png",
  "/banners/about-sbs-model.png",
  "/banners/hero-sherwani.png",
] as const;

const imageSchema = z
  .object({
    src: z
      .string()
      .refine(
        (value) =>
          defaultImages.some((image) => image === value) ||
          promotionImageSchema.shape.imageUrl.safeParse(value).success,
        "Upload a valid image.",
      ),
    alt: z.string().trim().max(180),
  })
  .strict();

const htmlSchema = z.string().max(MAX_PAGE_HTML_LENGTH).transform(sanitizePageHtml);

export const defaultHomepageAbout = {
  heading: "About SBS",
  subtitle: "Innovate the Outfit",
  description:
    "Studio By Sheetal: a designer studio passionate about timeless elegance. Sheetal crafts exquisite sarees, suits, and Indo-Western outfits with meticulous attention to detail, luxurious fabrics, and contemporary flair. Each piece blends traditional charm with modern silhouettes, tailored to celebrate individuality.",
  image: {
    src: "/banners/about-sbs-model.png",
    alt: "Model in an emerald green embroidered lehenga with a Studio By Sheetal seal",
  },
  buttonLabel: "Explore more",
};

export const homepageAboutSchema = z
  .object({
    heading: z.string().trim().min(1).max(180),
    subtitle: z.string().trim().max(180),
    description: z.string().trim().min(1).max(5000),
    image: imageSchema,
    buttonLabel: z.string().trim().min(1).max(60),
  })
  .strict();

export const aboutPageLayoutSchema = z
  .object({
    homepage: homepageAboutSchema.default(defaultHomepageAbout),
    hero: imageSchema,
    journeyImage: imageSchema,
    journeyHeading: z.string().trim().min(1).max(180),
    storyImage: imageSchema,
    storyHeading: z.string().trim().min(1).max(180),
    storyHtml: htmlSchema,
    craftImage: imageSchema,
    craftHeading: z.string().trim().min(1).max(180),
    craftHtml: htmlSchema,
  })
  .strict();

export const defaultAboutPageLayout = {
  homepage: defaultHomepageAbout,
  hero: { src: "/banners/hero-jugni.png", alt: "Studio By Sheetal collection" },
  journeyImage: {
    src: "/banners/about-sbs-model.png",
    alt: "Studio By Sheetal model in an embroidered lehenga",
  },
  journeyHeading: "Our Journey",
  storyImage: {
    src: "/banners/hero-sherwani.png",
    alt: "Model wearing an embroidered sherwani",
  },
  storyHeading: "Thoughtful pieces for every day",
  storyHtml:
    "<p>Our aim is to make thoughtful things you’ll keep close, wear often, and make your own.</p>",
  craftImage: { src: "/banners/hero-jugni.png", alt: "Studio By Sheetal occasionwear" },
  craftHeading: "Craftsmanship at the core",
  craftHtml:
    "<p>We choose the details, materials, and silhouettes with care, so the things we make feel right beyond the first wear.</p>",
};
