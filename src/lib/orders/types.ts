export type OrderStatus =
  | "PENDING"
  | "CONFIRMED"
  | "PREPARING"
  | "READY"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED"
  | "CANCELLED_AFTER_SHIPMENT"
  | "RETURNED";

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

export type SafeOrderExchangeReturn = SafeOrderItem & {
  returnedQuantity: number;
  sellableQuantity: number;
};

export type SafeOrderExchange = {
  id: number;
  actorId: number;
  actor: SafeOrderUser | null;
  previousStatus: OrderStatus;
  nextStatus: OrderStatus;
  previousItems: SafeOrderItem[];
  newItems: SafeOrderItem[];
  returnedItems: SafeOrderExchangeReturn[];
  replacementItems: SafeOrderItem[];
  previousTotalAmount: string;
  newTotalAmount: string;
  createdAt: Date;
};

/** Exchange shape safe for JSON/client transport — `createdAt` is an ISO string. */
export type SerializedOrderExchange = Omit<SafeOrderExchange, "createdAt"> & {
  createdAt: string;
};

export type SafeCarrierReturnItem = {
  productId: number;
  productReference: number;
  productName: string;
  returnedQuantity: number;
  sellableQuantity: number;
};

export type SafeOrderCarrierReturn = {
  id: number;
  actorId: number;
  actor: SafeOrderUser | null;
  returnedItems: SafeCarrierReturnItem[];
  notes: string | null;
  createdAt: Date;
};

/** Carrier-return shape safe for JSON transport — `createdAt` is an ISO string. */
export type SerializedOrderCarrierReturn = Omit<SafeOrderCarrierReturn, "createdAt"> & {
  createdAt: string;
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
  notes: string | null;
  items: SafeOrderItem[];
  exchanges?: SafeOrderExchange[];
  carrierReturns?: SafeOrderCarrierReturn[];
  createdAt: Date;
  updatedAt: Date;
};
