import { z } from "zod";

export const healthStatusSchema = z.object({
  status: z.literal("ok"),
  service: z.string().min(1),
});

export type HealthStatusInput = z.input<typeof healthStatusSchema>;
export type HealthStatusOutput = z.output<typeof healthStatusSchema>;

export const appointmentFormSchema = z.object({
  name: z.string().trim().min(2, "Please enter your name.").max(200),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(320)
    .pipe(z.email("Enter a valid email address.")),
  contact: z
    .string()
    .trim()
    .min(7)
    .max(25)
    .regex(/^\+?[\d ()-]+$/, "Enter a valid contact number.")
    .refine(
      (value) => value.replace(/\D/g, "").length >= 7,
      "Enter a valid contact number.",
    ),
  address: z.string().trim().min(5, "Please enter your address.").max(1000),
  city: z.string().trim().min(2, "Please enter your city.").max(120),
  pincode: z
    .string()
    .trim()
    .regex(/^[1-9]\d{5}$/, "Enter a valid 6-digit pincode."),
  requirement: z.string().trim().max(5000).default(""),
});

export const appointmentRequestSchema = appointmentFormSchema.extend({
  submissionKey: z.uuid().toLowerCase(),
});
