"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

export function OrderDeepLinkSync({
  onOrderId,
}: {
  onOrderId: (orderId: number) => void;
}) {
  const searchParams = useSearchParams();
  const rawOrderId = searchParams.get("orderId");
  const lastHandledRef = useRef<string | null>(null);

  useEffect(() => {
    if (!rawOrderId) {
      lastHandledRef.current = null;
      return;
    }
    if (rawOrderId === lastHandledRef.current) return;

    const numericId = Number(rawOrderId);
    if (!Number.isInteger(numericId) || numericId <= 0) return;

    lastHandledRef.current = rawOrderId;
    onOrderId(numericId);
  }, [onOrderId, rawOrderId]);

  return null;
}
