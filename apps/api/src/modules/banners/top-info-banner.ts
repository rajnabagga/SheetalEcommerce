import { z } from "zod";

export const TOP_INFO_BANNER_SETTING_KEY = "homepage.top-info-banner";

export const topInfoBannerSchema = z.object({
  enabled: z.boolean(),
  message: z.string().trim().min(1).max(200),
  linkLabel: z.string().trim().min(1).max(60),
  linkHref: z.string().trim().max(500).regex(/^\/(?!\/)[^\s\\]*$/, {
    message: "Enter a site path beginning with /.",
  }),
}).strict();

export const topInfoBannerPatchSchema = topInfoBannerSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "Provide at least one banner field to update.",
);

export const defaultTopInfoBanner = {
  enabled: true,
  message: "Check back soon for fresh offers.",
  linkLabel: "Shop Now",
  linkHref: "/products",
};
