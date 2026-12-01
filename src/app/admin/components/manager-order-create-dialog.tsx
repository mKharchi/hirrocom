"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { OrderCatalogue } from "@/app/components/order-catalogue";
import { OrderCart } from "@/app/components/order-cart";
import type { SafeUser, UserRole } from "@/lib/auth/types";
import {
  addToCart,
  calculatePreviewSubtotal,
  computeOrderReduction,
  decrementCartLine,
  formatOrderAmount,
  formatReductionLabel,
  getReductionFieldError,
  incrementCartLine,
  normalizeReductionAmountInput,
  removeFromCart,
  setCartLineQuantity,
  type CartLine,
} from "@/lib/orders/cart";
import type { SafeProduct } from "@/lib/products/types";
import { productKeys } from "@/lib/query/keys";
import { ALGERIA_WILAYAS, getCommunesForWilaya } from "@/lib/geo/algeria";

const selectStyle = {
  width: "100%",
  marginTop: ".35rem",
  padding: ".7rem .75rem",
  border: "1px solid var(--border)",
  borderRadius: "8px",
  background: "white",
  font: "inherit",
} as const;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function readErrorMessage(payload: unknown, fallback: string) {
  const record = asRecord(payload);
  const error = asRecord(record?.error);
  const message = error?.message ?? record?.message;
  return typeof message === "string" && message.trim() ? message : fallback;
}

function extractFirstValidationError(details: Record<string, unknown> | null): string | null {
  if (!details) return null;
  const fieldErrors = asRecord(details.fieldErrors);
  if (fieldErrors) {
    for (const messages of Object.values(fieldErrors)) {
      if (Array.isArray(messages) && typeof messages[0] === "string" && messages[0].trim()) {
        return messages[0];
      }
    }
  }
  const formErrors = details.formErrors;
  if (Array.isArray(formErrors) && typeof formErrors[0] === "string" && formErrors[0].trim()) {
    return formErrors[0];
  }
  return null;
}

function readCreateOrderError(
  status: number,
  payload: unknown,
  productsById: ReadonlyMap<number, SafeProduct>
): string {
  const record = asRecord(payload);
  const error = asRecord(record?.error);
  const details = asRecord(error?.details);

  if (status === 409) {
    const productIds = Array.isArray(details?.productIds)
      ? details.productIds.filter((id): id is number => typeof id === "number")
      : [];
    if (productIds.length > 0) {
      const labels = productIds.map((id) => {
        const product = productsById.get(id);
        return product ? `${product.name} (#${id})` : `#${id}`;
      });
      return `Un ou plusieurs produits ne sont plus disponibles : ${labels.join(", ")}.`;
    }
  }

  const fieldMessage = extractFirstValidationError(details);
  if (fieldMessage) return fieldMessage;
  return readErrorMessage(payload, "La commande n'a pas pu être créée.");
}

const PHONE_PATTERN = /^[0-9+()\s-]{6,20}$/;

export function ManagerOrderCreateDialog({
  userId,
  commercials,
  userRole,
  onSuccess,
  onClose,
}: {
  userId: number;
  commercials: SafeUser[];
  userRole: UserRole;
  onSuccess: (createdOrderId: number) => void;
  onClose: () => void;
}) {
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    modalRef.current?.focus();
  }, []);

  return (
    <div
      className="manager-order-overlay"
      role="presentation"
      onClick={onClose}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div
        ref={modalRef}
        className="manager-order-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-create-title"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="manager-order-modal-header">
          <div>
            <h2 id="order-create-title" style={{ marginBottom: ".25rem" }}>
              Nouvelle commande
            </h2>
            <p className="muted" style={{ marginBottom: 0, fontSize: ".9rem" }}>
              {userRole === "SUPERADMIN"
                ? "Sélectionnez des produits dans le catalogue puis complétez les informations de commande (vous êtes responsable par défaut)."
                : "Sélectionnez des produits dans le catalogue puis attribuez un commercial responsable."}
            </p>
          </div>
          <button
            type="button"
            className="button-secondary button-small"
            onClick={onClose}
            aria-label="Fermer la fenêtre de création de commande"
          >
            Fermer
          </button>
        </div>

        <ManagerOrderCreateForm
          userId={userId}
          commercials={commercials}
          userRole={userRole}
          onSuccess={onSuccess}
          onCancel={onClose}
        />
      </div>
    </div>
  );
}

async function fetchAvailableProducts(): Promise<SafeProduct[]> {
  const response = await fetch("/api/v1/products?available=true&limit=100", {
    cache: "no-store",
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(payload?.data)) {
    throw new Error(
      readErrorMessage(payload, "Impossible de charger le catalogue produits.")
    );
  }
  return (payload.data as SafeProduct[]).filter((product) => product.isAvailable);
}

function ManagerOrderCreateForm({
  userId,
  commercials,
  userRole,
  onSuccess,
  onCancel,
}: {
  userId: number;
  commercials: SafeUser[];
  userRole: UserRole;
  onSuccess: (createdOrderId: number) => void;
  onCancel: () => void;
}) {
  const formId = useId();
  const isSuperadmin = userRole === "SUPERADMIN";
  const requiresCommercial = !isSuperadmin && userRole !== "COMMERCIAL";

  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [cartSnapshots, setCartSnapshots] = useState<Record<number, SafeProduct>>({});
  const [cart, setCart] = useState<CartLine[]>([]);
  const [commercialId, setCommercialId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [wilaya, setWilaya] = useState("");
  const [commune, setCommune] = useState("");
  const [notes, setNotes] = useState("");
  const [reductionInput, setReductionInput] = useState("0");

  const communesOptions = useMemo(
    () => getCommunesForWilaya(wilaya),
    [wilaya]
  );
  const productsQuery = useQuery({
    queryKey: productKeys.list(userId, userRole, { available: "true", limit: 100 }),
    queryFn: fetchAvailableProducts,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  const products = useMemo(() => productsQuery.data ?? [], [productsQuery.data]);
  const productsLoading = productsQuery.isPending || productsQuery.isFetching;
  const productsError =
    productsQuery.error instanceof Error ? productsQuery.error.message : "";

  const productsById = useMemo(() => {
    const map = new Map<number, SafeProduct>();
    for (const cached of Object.values(cartSnapshots)) {
      map.set(cached.id, { ...cached, isAvailable: false });
    }
    for (const product of products) {
      map.set(product.id, product);
    }
    return map;
  }, [cartSnapshots, products]);

  const previewSubtotal = useMemo(
    () => calculatePreviewSubtotal(cart, productsById),
    [cart, productsById]
  );

  const normalizedReductionInput = normalizeReductionAmountInput(reductionInput);

  const reductionPreview = useMemo(
    () => computeOrderReduction(previewSubtotal, "FIXED", normalizedReductionInput),
    [previewSubtotal, normalizedReductionInput]
  );

  const reductionInputError = getReductionFieldError(
    "FIXED",
    reductionInput,
    previewSubtotal
  );

  function handleAddProduct(productId: number) {
    const product = productsById.get(productId);
    if (!product || product.stockQuantity <= 0) return;
    const existing = cart.find((line) => line.productId === productId);
    if (existing && existing.quantity >= product.stockQuantity) return;
    setCartSnapshots((prev) => ({ ...prev, [productId]: product }));
    setCart((prev) => addToCart(prev, productId, 1));
    setError("");
  }

  function handleIncrement(productId: number) {
    const maximum = productsById.get(productId)?.stockQuantity ?? 1;
    setCart((prev) => {
      const line = prev.find((item) => item.productId === productId);
      return line && line.quantity >= maximum ? prev : incrementCartLine(prev, productId);
    });
    setError("");
  }

  function handleDecrement(productId: number) {
    setCart((prev) => decrementCartLine(prev, productId));
    setError("");
  }

  function handleSetQuantity(productId: number, quantity: number) {
    const maximum = productsById.get(productId)?.stockQuantity ?? 1;
    setCart((prev) => setCartLineQuantity(prev, productId, Math.min(quantity, maximum)));
    setError("");
  }

  function handleRemove(productId: number) {
    setCart((prev) => removeFromCart(prev, productId));
    setError("");
  }

  function resetState() {
    setCart([]);
    setCartSnapshots({});
    setCommercialId("");
    setCustomerName("");
    setCustomerPhone("");
    setWilaya("");
    setCommune("");
    setNotes("");
    setReductionInput("0");
    setError("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (requiresCommercial && !commercialId) {
      setError("Veuillez sélectionner un commercial responsable.");
      return;
    }
    if (cart.length === 0) {
      setError("Ajoutez au moins un produit au panier.");
      return;
    }
    if (customerName.trim().length < 2) {
      setError("Le nom du client doit comporter au moins 2 caractères.");
      return;
    }
    if (!PHONE_PATTERN.test(customerPhone.trim())) {
      setError("Le numéro de téléphone est invalide.");
      return;
    }
    if (wilaya.trim().length < 2) {
      setError("La wilaya est requise.");
      return;
    }
    if (commune.trim().length < 2) {
      setError("La commune est requise.");
      return;
    }
    if (reductionInputError) {
      setError("");
      return;
    }

    setPending(true);
    setError("");

    const reductionValue = Number(normalizedReductionInput.trim());

    const body: {
      items: CartLine[];
      customerName: string;
      customerPhone: string;
      wilaya: string;
      commune: string;
      commercialId?: number;
      notes?: string;
      reductionType: "FIXED";
      reductionValue: number;
    } = {
      items: cart.map((line) => ({
        productId: line.productId,
        quantity: line.quantity,
      })),
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      wilaya: wilaya.trim(),
      commune: commune.trim(),
      reductionType: "FIXED",
      reductionValue,
    };

    if (commercialId) {
      body.commercialId = Number(commercialId);
    }
    if (notes.trim()) {
      body.notes = notes.trim();
    }

    try {
      const response = await fetch("/api/v1/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        setError(readCreateOrderError(response.status, payload, productsById));
        if (response.status === 409) {
          void productsQuery.refetch();
        }
        return;
      }

      const record = asRecord(payload);
      const data = asRecord(record?.data);
      const createdId = typeof data?.id === "number" ? data.id : 0;

      resetState();
      onSuccess(createdId);
    } catch {
      setError("Une erreur inattendue est survenue lors de la création de la commande.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="manager-order-layout">
      <OrderCatalogue
        products={products}
        cart={cart}
        onAdd={handleAddProduct}
        loading={productsLoading}
        error={productsError}
        onRetry={() => void productsQuery.refetch()}
        disabled={pending}
      />

      <OrderCart
        cart={cart}
        productsById={productsById}
        onIncrement={handleIncrement}
        onDecrement={handleDecrement}
        onSetQuantity={handleSetQuantity}
        onRemove={handleRemove}
        disabled={pending}
      >
        <form
          className="stack"
          style={{ gap: ".75rem", marginTop: ".35rem" }}
          onSubmit={handleSubmit}
          noValidate
        >
          <label htmlFor={`${formId}-owner`}>
            {isSuperadmin ? "Responsable de la commande" : "Commercial responsable"}
            <select
              id={`${formId}-owner`}
              value={commercialId}
              onChange={(event) => setCommercialId(event.target.value)}
              required={requiresCommercial}
              disabled={pending}
              style={selectStyle}
            >
              <option value="">
                {isSuperadmin
                  ? "Moi-même (Superadmin)"
                  : "— Sélectionner un commercial —"}
              </option>
              {commercials.map((commercial) => (
                <option key={commercial.id} value={commercial.id}>
                  {commercial.name} (@{commercial.username})
                </option>
              ))}
            </select>
          </label>

          <label htmlFor={`${formId}-name`}>
            Nom du client
            <input
              id={`${formId}-name`}
              name="customerName"
              autoComplete="name"
              value={customerName}
              onChange={(event) => setCustomerName(event.target.value)}
              required
              minLength={2}
              maxLength={150}
              disabled={pending}
              placeholder="ex: Amina Benali"
            />
          </label>

          <label htmlFor={`${formId}-phone`}>
            Téléphone
            <input
              id={`${formId}-phone`}
              name="customerPhone"
              type="tel"
              autoComplete="tel"
              value={customerPhone}
              onChange={(event) => setCustomerPhone(event.target.value)}
              required
              pattern="[0-9+()\s-]{6,20}"
              disabled={pending}
              placeholder="ex: 0550 12 34 56"
            />
          </label>
          {(userRole === "SUPERADMIN" || userRole === "ORDER_MANAGER") ? (
            <label htmlFor={`${formId}-notes`}>
              Notes / remarques <span className="muted">(facultatif)</span>
              <textarea
                id={`${formId}-notes`}
                name="notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={5000}
                rows={4}
                disabled={pending}
                placeholder="Numéro de bon, consignes ou autres remarques…"
              />
            </label>
          ) : null}
          <label htmlFor={`${formId}-wilaya`}>
            Wilaya
            <select
              id={`${formId}-wilaya`}
              name="wilaya"
              required
              value={wilaya}
              disabled={pending}
              onChange={(e) => {
                setWilaya(e.target.value);
                setCommune("");
              }}
              aria-label="Sélectionner une wilaya"
            >
              <option value="">Sélectionnez une wilaya…</option>
              {ALGERIA_WILAYAS.map((w) => (
                <option key={w.code} value={w.name}>
                  {w.label}
                </option>
              ))}
            </select>
          </label>

          <label htmlFor={`${formId}-commune`}>
            Commune
            <select
              id={`${formId}-commune`}
              name="commune"
              required
              value={commune}
              onChange={(e) => setCommune(e.target.value)}
              disabled={pending || !wilaya}
              aria-label="Sélectionner une commune"
            >
              <option value="">
                {wilaya
                  ? "Sélectionnez une commune…"
                  : "Sélectionnez d'abord une wilaya"}
              </option>
              {communesOptions.map((communeName) => (
                <option key={communeName} value={communeName}>
                  {communeName}
                </option>
              ))}
            </select>
          </label>

          <div
            style={{
              border: "1px solid var(--border)",
              borderRadius: "10px",
              padding: "0.75rem 0.9rem",
            }}
          >
            <label htmlFor={`${formId}-reduction`} style={{ marginBottom: 0 }}>
              Réduction commerciale DA
              <input
                id={`${formId}-reduction`}
                name="reductionValue"
                type="number"
                min={0}
                step="1"
                max={previewSubtotal}
                inputMode="decimal"
                value={reductionInput}
                onChange={(event) => {
                  setReductionInput(event.target.value);
                  setError("");
                }}
                disabled={pending}
                placeholder="ex: 500"
              />
            </label>
            {reductionInputError ? (
              <span
                className="form-error"
                role="alert"
                style={{ display: "block", marginTop: "0.35rem" }}
              >
                {reductionInputError}
              </span>
            ) : null}
          </div>

          <div style={{ display: "grid", gap: "0.35rem", fontSize: "0.9rem" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "0.75rem",
              }}
            >
              <span className="muted">Sous-total</span>
              <span>{formatOrderAmount(reductionPreview.subtotal)}</span>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "0.75rem",
              }}
            >
              <span className="muted">
                {formatReductionLabel(
                  "FIXED",
                  reductionInput.trim() === ""
                    ? null
                    : Number(normalizedReductionInput)
                )}
              </span>
              <span>
                {reductionPreview.reductionAmount > 0
                  ? `− ${formatOrderAmount(reductionPreview.reductionAmount)}`
                  : formatOrderAmount(0)}
              </span>
            </div>
          </div>

          <div className="cart-total" style={{ fontSize: "1rem", marginTop: 0 }}>
            <span>Total à payer</span>
            <span>{formatOrderAmount(reductionPreview.total)}</span>
          </div>

          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}

          <div style={{ display: "flex", gap: ".6rem", marginTop: ".35rem", flexWrap: "wrap" }}>
            <button type="submit" disabled={pending} style={{ flex: 1 }}>
              {pending ? "Création…" : "Créer la commande"}
            </button>
            <button
              type="button"
              className="button-secondary"
              disabled={pending}
              onClick={onCancel}
            >
              Annuler
            </button>
          </div>
        </form>
      </OrderCart>
    </div>
  );
}

