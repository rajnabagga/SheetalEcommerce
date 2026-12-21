import { z } from "zod";
import { promotionImageSchema } from "../banners/homepage-promotion.js";
import { diaryDestinationSchema } from "../banners/instagram-diaries.js";

export const FOOTER_SETTING_KEY = "storefront.footer";

const pngLogoSchema = z
  .string()
  .max(600_000)
  .refine((value) => {
    if (!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
    const bytes = Buffer.from(value.slice("data:image/png;base64,".length), "base64");
    return (
      bytes.length >= 20 &&
      bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
      bytes
        .subarray(-12)
        .equals(Buffer.from([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]))
    );
  }, "Upload a valid PNG image under 450 KB.");

const footerLinkSchema = z.object({
  label: z.string().trim().min(1).max(80),
  href: diaryDestinationSchema,
  hidden: z.boolean().optional(),
});

export const footerSchema = z.object({
  brandName: z.string().trim().min(1).max(100),
  brandDescription: z.string().trim().max(300),
  logoUrl: z.union([pngLogoSchema, promotionImageSchema.shape.imageUrl]).nullable(),
  quickLinksTitle: z.string().trim().min(1).max(80),
  quickLinks: z.array(footerLinkSchema).max(24),
  policiesTitle: z.string().trim().min(1).max(80),
  policyLinks: z.array(footerLinkSchema).max(24),
  newsletterTitle: z.string().trim().min(1).max(100),
  newsletterDescription: z.string().trim().max(300),
  paymentNote: z.string().trim().max(200),
  copyright: z.string().trim().min(1).max(200),
  bottomText: z.string().trim().max(200),
});

export const defaultFooter = {
  brandName: "Studio By Sheetal",
  brandDescription: "Thoughtful little things for all the days that make a life.",
  logoUrl: null,
  quickLinksTitle: "Quick links",
  quickLinks: [
    { label: "Shop all", href: "/products" },
    { label: "New arrivals", href: "/products?sort=new" },
    { label: "Our story", href: "/about" },
    { label: "Blog", href: "/articles" },
    { label: "FAQs", href: "/faq" },
    { label: "Contact", href: "/contact" },
    { label: "My account", href: "/account" },
    { label: "Track an order", href: "/track-order" },
    { label: "Follow along on Instagram", href: "https://www.instagram.com/" },
  ],
  policiesTitle: "Policies",
  policyLinks: [
    { label: "Privacy policy", href: "/privacy" },
    { label: "Terms & conditions", href: "/terms" },
  ],
  newsletterTitle: "Subscribe to our newsletter",
  newsletterDescription:
    "New things, little rituals, and the occasional note just because.",
  paymentNote: "Payment options available at checkout",
  copyright: "© 2026 Sheetal. Made for the way you move.",
  bottomText: "Thoughtful design, easy everyday living.",
};
