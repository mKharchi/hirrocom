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

const stockQuantity = z.coerce
  .number()
  .int("Le stock doit être un nombre entier.")
  .nonnegative("Le stock ne peut pas être négatif.");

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
  stockQuantity: stockQuantity.optional().default(0),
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
  stockQuantity: stockQuantity.optional(),
  isAvailable: z.boolean().optional(),
  pictureUrl: pictureUrl.optional(),
}).refine((value) => value.stockQuantity !== 0 || value.isAvailable !== true, {
  message: "Un produit sans stock ne peut pas être disponible à la vente.",
  path: ["isAvailable"],
});

export type CreateProductInput = z.input<typeof createProductSchema>;
export type UpdateProductInput = z.input<typeof updateProductSchema>;
