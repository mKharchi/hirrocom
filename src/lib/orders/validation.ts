import { z } from "zod";

const customerName = z
  .string()
  .trim()
  .min(2, "Le nom du client doit comporter au moins 2 caractères.")
  .max(150, "Le nom du client est trop long.");

const customerPhone = z
  .string()
  .trim()
  .regex(/^[0-9+()\s-]{6,20}$/, "Le numéro de téléphone est invalide.");

const wilaya = z
  .string()
  .trim()
  .min(2, "La wilaya est requise.")
  .max(100, "La wilaya est trop longue.");

const commune = z
  .string()
  .trim()
  .min(2, "La commune est requise.")
  .max(100, "La commune est trop longue.");

/** Optional free-form order note. Surrounding whitespace is normalized only. */
export const notesSchema = z
  .string()
  .trim()
  .max(5000, "Les remarques ne doivent pas dépasser 5 000 caractères.");

export const optionalNotesSchema = notesSchema
  .transform((value) => value === "" ? undefined : value)
  .optional();

export const confirmOrderSchema = z.object({
  notes: optionalNotesSchema,
});

export const editOrderNotesSchema = z.object({
  notes: notesSchema,
});

const orderItem = z.object({
  productId: z.coerce
    .number()
    .int("L'identifiant du produit doit être un entier.")
    .positive("L'identifiant du produit doit être supérieur à 0."),
  quantity: z.coerce
    .number()
    .int("La quantité doit être un nombre entier.")
    .positive("La quantité doit être supérieure à 0."),
});

export const createOrderSchema = z
  .object({
    items: z
      .array(orderItem)
      .min(1, "La commande doit contenir au moins un produit.")
      .max(100, "Trop de produits dans la commande.")
      .refine(
        (items) => new Set(items.map((item) => item.productId)).size === items.length,
        "Un même produit ne peut apparaître qu'une seule fois dans la commande."
      ),
    customerName,
    customerPhone,
    wilaya,
    commune,
    // Required only when a superadmin or order manager creates an order on behalf of a commercial.
    commercialId: z.coerce.number().int().positive().optional(),
    notes: optionalNotesSchema,
    reductionType: z.enum(["PERCENTAGE", "FIXED"]).nullable().optional(),
    reductionValue: z.coerce
      .number()
      .min(0, "La valeur de la réduction doit être supérieure ou égale à 0.")
      .nullable()
      .optional(),
  })
  .refine(
    (data) => {
      if (data.reductionType === "PERCENTAGE" && data.reductionValue != null) {
        return data.reductionValue <= 100;
      }
      return true;
    },
    {
      message: "Le pourcentage de réduction ne peut pas dépasser 100 %.",
      path: ["reductionValue"],
    }
  );

export type CreateOrderInput = z.input<typeof createOrderSchema>;

const exchangeReturnItem = z.object({
  productId: z.coerce.number().int().positive(),
  quantity: z.coerce.number().int().positive(),
  sellableQuantity: z.coerce.number().int().min(0),
}).refine((item) => item.sellableQuantity <= item.quantity, {
  message: "La quantité vendable ne peut pas dépasser la quantité retournée.",
  path: ["sellableQuantity"],
});

export const exchangeOrderSchema = z.object({
  returnedItems: z.array(exchangeReturnItem).max(100).refine(
    (items) => new Set(items.map((item) => item.productId)).size === items.length,
    "Un même produit retourné ne peut apparaître qu'une seule fois."
  ),
  replacementItems: z.array(orderItem).max(100).refine(
    (items) => new Set(items.map((item) => item.productId)).size === items.length,
    "Un même produit de remplacement ne peut apparaître qu'une seule fois."
  ),
}).refine((data) => data.returnedItems.length > 0 || data.replacementItems.length > 0, {
  message: "Un échange doit comporter un retour ou un remplacement.",
});

export type ExchangeOrderInput = z.input<typeof exchangeOrderSchema>;

const carrierReturnItem = z.object({
  productId: z.coerce.number().int().positive(),
  returnedQuantity: z.coerce.number().int().min(0),
  sellableQuantity: z.coerce.number().int().min(0),
}).refine((item) => item.sellableQuantity <= item.returnedQuantity, {
  message: "La quantité vendable ne peut pas dépasser la quantité retournée.",
  path: ["sellableQuantity"],
});

export const receiveReturnSchema = z.object({
  returnedItems: z.array(carrierReturnItem)
    .min(1, "Au moins un article doit être déclaré au retour.")
    .max(100)
    .refine(
      (items) => new Set(items.map((item) => item.productId)).size === items.length,
      "Un même produit ne peut apparaître qu'une seule fois."
    ),
  notes: optionalNotesSchema,
});

export type ReceiveReturnInput = z.input<typeof receiveReturnSchema>;

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "La date doit être au format AAAA-MM-JJ.")
  .refine(
    (value) => !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)),
    "La date est invalide."
  );

export const listOrdersQuerySchema = z.object({
  status: z
    .enum(["PENDING", "CONFIRMED", "PREPARING", "READY", "SHIPPED", "DELIVERED", "CANCELLED", "CANCELLED_AFTER_SHIPMENT", "RETURNED"])
    .optional(),
  commercialId: z.coerce.number().int().positive().optional(),
  preparedById: z.coerce.number().int().positive().optional(),
  // `commercial` is the name used in the iteration plan; `commercialId` is
  // what the admin console sends. Both are accepted for the same filter.
  commercial: z.coerce.number().int().positive().optional(),
  search: z.string().trim().min(1).optional(),
  wilaya: z.string().trim().min(1).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  cursor: z.coerce.number().int().positive().optional(),
  bucket: z.enum(["today", "earlier"]).optional(),
});

export type ListOrdersQuery = z.input<typeof listOrdersQuerySchema>;
export type OrderFilters = z.output<typeof listOrdersQuerySchema>;

/**
 * Parses order list/export query params, dropping blank values so that
 * `?status=&search=` behaves like an absent filter instead of failing
 * coercion.
 */
export function parseOrderFilters(searchParams: URLSearchParams): OrderFilters {
  const raw: Record<string, string> = {};
  for (const [key, value] of searchParams.entries()) {
    if (value.trim() !== "") raw[key] = value;
  }
  return listOrdersQuerySchema.parse(raw);
}
