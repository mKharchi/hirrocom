export type OrderStatus =
  | "PENDING"
  | "CONFIRMED"
  | "PREPARING"
  | "READY"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED";

export type ReductionType = "PERCENTAGE" | "FIXED";

export type SafeOrderItem = {
  id: number;
  productId: number;
  productReference: number;
  productName: string;
  quantity: number;
  unitPrice: string;
};

export type SafeOrderUser = {
  id: number;
  name: string;
  username: string;
};

export type SafeOrder = {
  id: number;
  commercialId: number;
  commercial: SafeOrderUser | null;
  preparedById: number | null;
  preparedBy: SafeOrderUser | null;
  customerName: string;
  customerPhone: string;
  wilaya: string;
  commune: string;
  subtotalAmount: string;
  reductionType: ReductionType | null;
  reductionValue: string | null;
  reductionAmount: string;
  totalAmount: string;
  status: OrderStatus;
  bonNumber: string | null;
  items: SafeOrderItem[];
  createdAt: Date;
  updatedAt: Date;
};
