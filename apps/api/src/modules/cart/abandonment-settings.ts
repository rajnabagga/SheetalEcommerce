import { z } from "zod";

export const abandonmentSettingKey = "cart.abandonment";
const delaySchema = z.number().int().min(1).max(720);

export const abandonmentSettingsSchema = z.object({
  enabled: z.boolean(),
  delayHours: z.array(delaySchema).min(1).max(720),
}).refine(
  ({ delayHours }) => new Set(delayHours).size === delayHours.length,
  { message: "Reminder delays must be unique.", path: ["delayHours"] },
).transform((settings) => ({
  ...settings,
  delayHours: [...settings.delayHours].sort((a, b) => a - b),
}));

export function abandonmentSettings(value: unknown) {
  if (value == null) return { enabled: false, delayHours: [24] };
  const legacy = z.object({ enabled: z.boolean(), delayHours: delaySchema }).safeParse(value);
  return legacy.success
    ? { enabled: legacy.data.enabled, delayHours: [legacy.data.delayHours] }
    : abandonmentSettingsSchema.parse(value);
}
