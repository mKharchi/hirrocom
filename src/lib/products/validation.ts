import { z } from "zod";

const price = z.preprocess(
  (val) => {
    if (typeof val === "number") return val.toFixed(2);
    if (typeof val === "string") return val.trim();
    return val;
  },
  z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, "Le format du prix est invalide (ex: 1200 ou 1200.50).")
    .refine((val) => Number(val) > 0, "Le prix doit être supérieur à 0.")
);

const isAvailable = z.preprocess((val) => {
  if (typeof val === "string") {
    if (val === "true") return true;
    if (val === "false") return false;
  }
  return val;
}, z.boolean().default(true));

const pictureUrl = z.preprocess((val) => {
  if (val === "" || val === undefined) return null;
  return val;
}, z.string().trim().nullable().optional());

export const createProductSchema = z.object({
  reference: z.coerce
    .number()
    .int("L'identifiant doit être un entier.")
    .positive("L'identifiant doit être supérieur à 0."),
  name: z
    .string()
    .trim()
    .min(2, "Le nom doit comporter au moins 2 caractères.")
    .max(200, "Le nom est trop long."),
  price,
  isAvailable: isAvailable.optional().default(true),
  pictureUrl,
});

export const updateProductSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Le nom doit comporter au moins 2 caractères.")
    .max(200, "Le nom est trop long.")
    .optional(),
  price: price.optional(),
  isAvailable: z.boolean().optional(),
  pictureUrl: pictureUrl.optional(),
});

export type CreateProductInput = z.input<typeof createProductSchema>;
export type UpdateProductInput = z.input<typeof updateProductSchema>;
