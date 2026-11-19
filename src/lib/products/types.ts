export type SafeProduct = {
  id: number;
  name: string;
  price: string;
  isAvailable: boolean;
  pictureUrl: string | null;
  createdById: number | null;
  createdAt: Date;
  updatedAt: Date;
};
