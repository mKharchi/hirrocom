import { z } from "zod";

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

export const createCommercialSchema = z.object({
  name: z.string().trim().min(2, "Le nom est requis.").max(120, "Le nom est trop long."),
  username,
  password,
});

export type LoginInput = z.infer<typeof loginSchema>;
export type CreateCommercialInput = z.infer<typeof createCommercialSchema>;
