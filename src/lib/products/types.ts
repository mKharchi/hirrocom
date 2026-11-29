export type SafeProduct = {
  id: number;
  reference: number;
  name: string;
  price: string;
  isAvailable: boolean;
  stockQuantity: number;
  pictureUrl: string | null;
  archivedAt: Date | null;
  createdById: number | null;
  createdAt: Date;
  updatedAt: Date;
};

export type DeleteProductResult =
  | { ok: true; mode: "deleted" | "archived"; id: number }
  | { ok: false; reason: "not_found" };
