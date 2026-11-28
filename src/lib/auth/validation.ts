import { z } from "zod";
import { USER_ROLES } from "./types";

const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,64}$/, "Le nom d'utilisateur doit contenir entre 3 et 64 caractères valides.");

const password = z
  .string()
  .min(12, "Le mot de passe doit contenir au moins 12 caractères.")
  .max(128, "Le mot de passe est trop long.");

export const loginSchema = z.object({ username, password: z.string().min(1) });

export const createUserSchema = z.object({
  name: z.string().trim().min(2, "Le nom est requis.").max(120, "Le nom est trop long."),
  username,
  password,
  role: z.enum(USER_ROLES).default("COMMERCIAL"),
});

const optionalPassword = z.preprocess(
  (val) => (val === "" ? undefined : val),
  password.optional()
);

export const updateUserSchema = z
  .object({
    name: z.string().trim().min(2, "Le nom est requis.").max(120, "Le nom est trop long.").optional(),
    username: username.optional(),
    role: z.enum(USER_ROLES).optional(),
    password: optionalPassword,
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.username !== undefined ||
      data.role !== undefined ||
      data.password !== undefined,
    { message: "Au moins un champ doit être modifié." }
  );

// Kept as an alias while existing call sites are migrated.
export const createCommercialSchema = createUserSchema.omit({ role: true });

export type LoginInput = z.infer<typeof loginSchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type CreateCommercialInput = z.infer<typeof createCommercialSchema>;
