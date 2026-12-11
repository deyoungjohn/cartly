import { z } from "zod";
import { slugIncludesProductName } from "@/lib/slug";

const baseProductSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().min(2).max(2000),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase kebab-case"),
  priceDisplay: z
    .string()
    .trim()
    .regex(/^\d+(?:\.\d{1,8})?$/, "Invalid decimal price"),
  priceAmount: z
    .string()
    .trim()
    .regex(/^\d+$/, "Minor unit amount must be an integer string"),
  asset: z.enum(["CKB", "SUSD", "CUSD", "RUSD"]),
  imageUrl: z.string().url().optional(),
});

export const createDigitalProductSchema = baseProductSchema.extend({
  type: z.literal("DIGITAL"),
  fileName: z.string().trim().min(1).max(255),
  fileSizeBytes: z.number().int().positive().max(25 * 1024 * 1024),
  fileMimeType: z.string().trim().min(1).max(128),
  fileSha256: z.string().regex(/^[a-f0-9]{64}$/i, "Invalid SHA-256 hex digest"),
});

export const createPhysicalProductSchema = baseProductSchema.extend({
  type: z.literal("PHYSICAL"),
  stockCount: z
    .number()
    .int("Inventory count must be a whole number")
    .min(1, "Inventory count must be at least 1"),
  showInventory: z.boolean().default(true),
  collectShippingAddress: z.literal(true),
});

export const createProductSchema = z
  .discriminatedUnion("type", [
    createDigitalProductSchema,
    createPhysicalProductSchema,
  ])
  .superRefine((data, ctx) => {
    if (!slugIncludesProductName(data.slug, data.title)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["slug"],
        message: "Product slug must include the normalized product name",
      });
    }
  });

export type CreateProductInput = z.infer<typeof createProductSchema>;
