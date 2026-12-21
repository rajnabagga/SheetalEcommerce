import sanitizeHtml from "sanitize-html";
import { promotionImageSchema } from "../banners/homepage-promotion.js";

export const MAX_PAGE_HTML_LENGTH = 2_000_000;

export function sanitizePageHtml(value: string) {
  return sanitizeHtml(value, {
    allowedTags: [
      "p",
      "br",
      "strong",
      "em",
      "s",
      "u",
      "ul",
      "ol",
      "li",
      "h2",
      "h3",
      "blockquote",
      "hr",
      "code",
      "pre",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
      "a",
      "span",
      "img",
    ],
    allowedAttributes: {
      a: ["href"],
      th: ["colspan", "rowspan"],
      td: ["colspan", "rowspan"],
      span: ["style"],
      img: ["src", "alt", "title"],
    },
    allowedStyles: {
      span: {
        color: [
          /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i,
          /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/i,
        ],
      },
    },
    allowedSchemesByTag: { img: ["data"] },
    exclusiveFilter: (frame) =>
      frame.tag === "img" &&
      !promotionImageSchema.shape.imageUrl.safeParse(frame.attribs.src).success,
    allowedSchemes: ["http", "https"],
    allowProtocolRelative: false,
  });
}
