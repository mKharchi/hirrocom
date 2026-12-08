"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useStartNavigation } from "@/app/providers";
import type { SafeProduct } from "@/lib/products/types";
import { ALGERIA_WILAYAS, getCommunesForWilaya } from "@/lib/geo/algeria";
import {
  getReductionFieldError,
  normalizeReductionAmountInput,
} from "@/lib/orders/cart";
import {
  computeReduction,
  formatPrice,
  formatReductionLabel,
  lineTotal,
  normalizeReductionType,
  type ReductionType,
} from "./order-ui";

type CartLine = {
  productId: number;
  quantity: number;
};

type CustomerForm = {
  customerName: string;
  customerPhone: string;
  wilaya: string;
  commune: string;
};

type ConfirmedOrder = {
  id: number;
  totalAmount: string;
  customerName: string;
  subtotalAmount?: string | number | null;
  reductionType?: string | null;
  reductionValue?: string | number | null;
  reductionAmount?: string | number | null;
  /** Vrai si le backend n'a pas encore renvoyé les champs de réduction. */
  reductionPending?: boolean;
};

const EMPTY_CUSTOMER: CustomerForm = {
  customerName: "",
  customerPhone: "",
  wilaya: "",
  commune: "",
};

function clampQuantity(value: number, maximum = 999): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(maximum, Math.max(1, Math.trunc(value)));
}

function firstErrorMessage(details: unknown): string | null {
  if (!details || typeof details !== "object") return null;

  const fieldErrors = (details as { fieldErrors?: Record<string, unknown> }).fieldErrors;
  if (fieldErrors && typeof fieldErrors === "object") {
    for (const messages of Object.values(fieldErrors)) {
      if (Array.isArray(messages) && typeof messages[0] === "string") {
        return messages[0];
      }
    }
  }

  const formErrors = (details as { formErrors?: unknown }).formErrors;
  if (Array.isArray(formErrors) && typeof formErrors[0] === "string") {
    return formErrors[0];
  }

  return null;
}

export function CommercialCatalog({
  initialProducts,
}: {
  initialProducts: SafeProduct[];
}) {
  const router = useRouter();
  const startNavigation = useStartNavigation();

  const products = initialProducts;
  const [search, setSearch] = useState<string>("");
  const [filter, setFilter] = useState<string>("all");

  const [cart, setCart] = useState<CartLine[]>([]);
  const [drafts, setDrafts] = useState<Record<number, number>>({});

  const [checkoutOpen, setCheckoutOpen] = useState<boolean>(false);
  const [customer, setCustomer] = useState<CustomerForm>(EMPTY_CUSTOMER);
  const [reductionType, setReductionType] = useState<ReductionType>("FIXED");
  const [reductionInput, setReductionInput] = useState<string>("0");
  const [error, setError] = useState<string>("");
  const [pending, setPending] = useState<boolean>(false);
  const [confirmed, setConfirmed] = useState<ConfirmedOrder | null>(null);

  const productsById = useMemo(() => {
    const map = new Map<number, SafeProduct>();
    products.forEach((product) => map.set(product.id, product));
    return map;
  }, [products]);

  const cartDetails = useMemo(() => {
    return cart.flatMap((line) => {
      const product = productsById.get(line.productId);
      if (!product) return [];
      return [
        {
          product,
          quantity: line.quantity,
          subtotal: lineTotal(product.price, line.quantity),
        },
      ];
    });
  }, [cart, productsById]);

  const cartCount = cartDetails.reduce((total, line) => total + line.quantity, 0);
  const cartTotal = cartDetails.reduce((total, line) => total + line.subtotal, 0);

  const reductionPreview = useMemo(
    () =>
      computeReduction(
        cartTotal,
        reductionType,
        normalizeReductionAmountInput(reductionInput)
      ),
    [cartTotal, reductionType, reductionInput]
  );

  const reductionInputError = getReductionFieldError(
    reductionType,
    reductionInput,
    cartTotal
  );

  const communesOptions = useMemo(
    () => getCommunesForWilaya(customer.wilaya),
    [customer.wilaya]
  );

  const confirmedSummary = useMemo(() => {
    if (!confirmed) return null;

    const subtotal = Number(confirmed.subtotalAmount) || 0;
    const reductionAmount = Number(confirmed.reductionAmount) || 0;
    const rawTotal = Number(confirmed.totalAmount);
    const total = Number.isFinite(rawTotal) ? rawTotal : subtotal - reductionAmount;
    const type = normalizeReductionType(confirmed.reductionType);
    const rawValue = confirmed.reductionValue;
    const value =
      rawValue === null || rawValue === undefined || rawValue === ""
        ? null
        : Number(rawValue);

    return {
      subtotal,
      reductionAmount,
      total,
      hasReduction: reductionAmount > 0,
      reductionLabel: formatReductionLabel(
        type,
        value !== null && Number.isFinite(value) ? value : null
      ),
    };
  }, [confirmed]);

  const filtered = products.filter((p) => {
    const matchesSearch =
      search === "" ||
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      String(p.reference).includes(search);

    const matchesFilter =
      filter === "all" ||
      (filter === "available" && p.isAvailable) ||
      (filter === "unavailable" && !p.isAvailable);

    return matchesSearch && matchesFilter;
  });

  useEffect(() => {
    if (!confirmed) return;
    const timer = setTimeout(() => {
      startNavigation();
      router.push("/commercial/commandes");
    }, 4000);
    return () => clearTimeout(timer);
  }, [confirmed, router, startNavigation]);

  function draftFor(productId: number): number {
    return drafts[productId] ?? 1;
  }

  function remainingStock(productId: number): number {
    const stock = productsById.get(productId)?.stockQuantity ?? 0;
    const inCart = cart.find((line) => line.productId === productId)?.quantity ?? 0;
    return Math.max(0, stock - inCart);
  }

  function updateDraft(productId: number, value: number) {
    setDrafts((prev) => ({ ...prev, [productId]: clampQuantity(value, Math.max(1, remainingStock(productId))) }));
  }

  function addToCart(productId: number) {
    const maximum = productsById.get(productId)?.stockQuantity ?? 1;
    const quantity = clampQuantity(draftFor(productId), Math.max(1, remainingStock(productId)));
    setCart((prev) => {
      const existing = prev.find((line) => line.productId === productId);
      if (existing) {
        return prev.map((line) =>
          line.productId === productId
            ? { ...line, quantity: clampQuantity(line.quantity + quantity, maximum) }
            : line
        );
      }
      return [...prev, { productId, quantity }];
    });
    setDrafts((prev) => ({ ...prev, [productId]: 1 }));
    setError("");
  }

  function setCartQuantity(productId: number, quantity: number) {
    setCart((prev) =>
      prev.map((line) =>
        line.productId === productId
          ? { ...line, quantity: clampQuantity(quantity, productsById.get(productId)?.stockQuantity ?? 1) }
          : line
      )
    );
  }

  function removeFromCart(productId: number) {
    setCart((prev) => prev.filter((line) => line.productId !== productId));
  }

  function openCheckout() {
    if (cartDetails.length === 0) return;
    setError("");
    setConfirmed(null);
    setReductionType("FIXED");
    setReductionInput("0");
    setCheckoutOpen(true);
  }

  function closeCheckout() {
    if (pending) return;
    setCheckoutOpen(false);
    setError("");
  }

  function goToOrders() {
    startNavigation();
    router.push("/commercial/commandes");
    router.refresh();
  }

  async function submitOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (reductionInputError) {
      // Le message est affiché directement sous le champ de réduction.
      setError("");
      return;
    }

    setError("");
    setPending(true);

    const reductionValue =
      reductionType === "NONE"
        ? 0
        : Number(normalizeReductionAmountInput(reductionInput.trim()));
    const snapshot = computeReduction(cartTotal, "FIXED", reductionValue);

    try {
      const response = await fetch("/api/v1/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: cart.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
          })),
          customerName: customer.customerName,
          customerPhone: customer.customerPhone,
          wilaya: customer.wilaya,
          commune: customer.commune,
          // Champs transmis au backend ; `null` correspond à « aucune
          // réduction » (l'enum backend ne connaît que PERCENTAGE / FIXED).
          reductionType: reductionType === "NONE" ? null : reductionType,
          reductionValue: reductionType === "NONE" ? null : reductionValue,
        }),
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        setError(
          firstErrorMessage(payload?.error?.details) ??
            payload?.error?.message ??
            "Impossible d'enregistrer la commande."
        );
        return;
      }

      const order = payload?.data ?? payload;

      // Le backend peut déjà renvoyer les champs de réduction ; sinon on
      // conserve l'aperçu calculé localement pour l'écran de confirmation.
      const serverReduction =
        order.subtotalAmount != null ||
        order.reductionAmount != null ||
        order.reductionValue != null;

      setConfirmed({
        id: order.id,
        totalAmount: serverReduction
          ? order.totalAmount ?? snapshot.total.toFixed(2)
          : snapshot.total.toFixed(2),
        customerName: order.customerName,
        subtotalAmount: order.subtotalAmount ?? snapshot.subtotal.toFixed(2),
        reductionType: serverReduction
          ? order.reductionType ?? reductionType
          : reductionType,
        reductionValue: serverReduction
          ? order.reductionValue ?? (reductionType === "NONE" ? 0 : reductionValue)
          : reductionType === "NONE"
            ? 0
            : reductionValue,
        reductionAmount: order.reductionAmount ?? snapshot.reductionAmount.toFixed(2),
        reductionPending: !serverReduction && reductionType !== "NONE",
      });
      setCart([]);
      setCustomer(EMPTY_CUSTOMER);
      setReductionType("NONE");
      setReductionInput("");
      router.refresh();
    } catch {
      setError("Une erreur inattendue est survenue. Veuillez réessayer.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <div className="commercial-layout">
        <section className="card">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "1rem",
              marginBottom: "1.5rem",
            }}
          >
            <div>
              <h2>Catalogue des produits ({filtered.length})</h2>
              <p className="muted" style={{ margin: 0, fontSize: "0.9rem" }}>
                Ajoutez les produits disponibles au panier, ajustez les quantités,
                puis passez la commande pour le client.
              </p>
            </div>

            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
              <input
                type="search"
                placeholder="Rechercher par nom ou ID…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ margin: 0, padding: "0.5rem 0.8rem", width: "220px" }}
                aria-label="Rechercher dans le catalogue"
              />
              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                style={{
                  padding: "0.5rem 0.8rem",
                  borderRadius: "8px",
                  border: "1px solid var(--border)",
                }}
                aria-label="Filtrer par disponibilité"
              >
                <option value="all">Tous les produits</option>
                <option value="available">Disponibles uniquement</option>
                <option value="unavailable">Indisponibles</option>
              </select>
            </div>
          </div>

          {filtered.length === 0 ? (
            <p
              style={{
                textAlign: "center",
                color: "var(--muted)",
                padding: "2rem",
              }}
            >
              Aucun produit ne correspond à votre recherche.
            </p>
          ) : (
            <div className="product-grid">
              {filtered.map((product) => (
                <article key={product.id} className="product-card">
                  <div className="product-card-image">
                    {product.pictureUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={product.pictureUrl}
                        alt={product.name}
                        className="product-card-img"
                      />
                    ) : (
                      <div className="product-card-placeholder">📦</div>
                    )}
                  </div>
                  <div className="product-card-content">
                    <span className="product-card-id">#{product.reference}</span>
                    <h3 className="product-card-title">{product.name}</h3>
                    <p className="product-card-price">
                      {Number(product.price).toLocaleString("fr-FR", {
                        minimumFractionDigits: 2,
                      })}{" "}
                      DA
                    </p>
                    <p className="muted" style={{ margin: 0, fontSize: ".82rem" }}>Stock : {product.stockQuantity}</p>
                    <div style={{ marginTop: "0.5rem" }}>
                      <span
                        className={
                          product.isAvailable
                            ? "badge badge-success"
                            : "badge badge-muted"
                        }
                      >
                        {product.isAvailable ? "Disponible" : "Indisponible"}
                      </span>
                    </div>

                    {product.isAvailable ? (
                      <div className="cart-controls">
                        <div className="qty-stepper">
                          <button
                            type="button"
                            className="button-secondary"
                            onClick={() =>
                              updateDraft(product.id, draftFor(product.id) - 1)
                            }
                            disabled={draftFor(product.id) <= 1}
                            aria-label={`Diminuer la quantité de ${product.name}`}
                          >
                            −
                          </button>
                          <input
                            type="number"
                            min={1}
                            max={Math.max(1, remainingStock(product.id))}
                            value={draftFor(product.id)}
                            onChange={(e) =>
                              updateDraft(product.id, Number(e.target.value))
                            }
                            aria-label={`Quantité pour ${product.name}`}
                          />
                          <button
                            type="button"
                            className="button-secondary"
                            onClick={() =>
                              updateDraft(product.id, draftFor(product.id) + 1)
                            }
                            disabled={remainingStock(product.id) <= 0 || draftFor(product.id) >= remainingStock(product.id)}
                            aria-label={`Augmenter la quantité de ${product.name}`}
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          className="button-small"
                          onClick={() => addToCart(product.id)}
                          disabled={remainingStock(product.id) <= 0}
                        >
                          Ajouter au panier
                        </button>
                        <span className="muted" style={{ fontSize: ".78rem" }}>
                          Maximum restant : {remainingStock(product.id)}
                        </span>
                      </div>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <aside className="card cart-panel" aria-label="Panier de commande">
          <h2 style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            Panier
            <span className="badge badge-info">{cartCount}</span>
          </h2>

          {cartDetails.length === 0 ? (
            <p className="muted" style={{ fontSize: "0.9rem" }}>
              Votre panier est vide. Ajoutez des produits disponibles depuis le
              catalogue.
            </p>
          ) : (
            <>
              <div>
                {cartDetails.map(({ product, quantity, subtotal }) => (
                  <div key={product.id} className="cart-line">
                    <div style={{ minWidth: 0 }}>
                      <p style={{ margin: 0, fontWeight: 700 }}>{product.name}</p>
                      <p
                        className="muted"
                        style={{ margin: 0, fontSize: "0.8rem" }}
                      >
                        {formatPrice(product.price)} / unité
                      </p>
                      <div className="qty-stepper" style={{ marginTop: "0.4rem" }}>
                        <button
                          type="button"
                          className="button-secondary"
                          onClick={() =>
                            setCartQuantity(product.id, quantity - 1)
                          }
                          disabled={quantity <= 1}
                          aria-label={`Diminuer la quantité de ${product.name}`}
                        >
                          −
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={product.stockQuantity}
                          value={quantity}
                          onChange={(e) =>
                            setCartQuantity(product.id, Number(e.target.value))
                          }
                          aria-label={`Quantité de ${product.name} dans le panier`}
                        />
                        <button
                          type="button"
                          className="button-secondary"
                          onClick={() =>
                            setCartQuantity(product.id, quantity + 1)
                          }
                          disabled={quantity >= product.stockQuantity}
                          aria-label={`Augmenter la quantité de ${product.name}`}
                        >
                          +
                        </button>
                      </div>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "flex-end",
                        gap: "0.35rem",
                      }}
                    >
                      <strong style={{ whiteSpace: "nowrap" }}>
                        {formatPrice(subtotal)}
                      </strong>
                      <button
                        type="button"
                        className="button-secondary button-small"
                        onClick={() => removeFromCart(product.id)}
                      >
                        Retirer
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="cart-total">
                <span>Total</span>
                <span>{formatPrice(cartTotal)}</span>
              </div>

              {error && !checkoutOpen ? (
                <p className="form-error" role="alert">
                  {error}
                </p>
              ) : null}

              <button
                type="button"
                onClick={openCheckout}
                style={{ width: "100%", marginTop: "0.9rem" }}
                disabled={cartDetails.length === 0}
              >
                Passer la commande
              </button>
            </>
          )}
        </aside>
      </div>

      {checkoutOpen ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => {
            if (!confirmed) closeCheckout();
          }}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="checkout-title"
            onClick={(event) => event.stopPropagation()}
          >
            {confirmed ? (
              <>
                <div className="confirmation-icon" aria-hidden="true">
                  ✓
                </div>
                <h2 id="checkout-title">Commande enregistrée</h2>
                <p className="muted">
                  La commande a bien été créée et transmise pour préparation.
                </p>

                <dl className="detail-list">
                  <div>
                    <dt>Numéro</dt>
                    <dd>#{confirmed.id}</dd>
                  </div>
                  <div>
                    <dt>Client</dt>
                    <dd>{confirmed.customerName}</dd>
                  </div>
                  <div>
                    <dt>Sous-total</dt>
                    <dd>
                      {formatPrice(
                        confirmedSummary?.subtotal ?? confirmed.totalAmount
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Réduction</dt>
                    <dd>
                      {confirmedSummary?.hasReduction
                        ? `${formatPrice(confirmedSummary.reductionAmount)}`
                        : "Aucune"}
                      {confirmedSummary?.hasReduction ? (
                        <span
                          className="muted"
                          style={{ display: "block", fontSize: "0.78rem" }}
                        >
                          {confirmedSummary.reductionLabel}
                        </span>
                      ) : null}
                    </dd>
                  </div>
                  <div>
                    <dt>Total à payer</dt>
                    <dd>{formatPrice(confirmedSummary?.total ?? confirmed.totalAmount)}</dd>
                  </div>
                </dl>

                {confirmed.reductionPending ? (
                  <p className="muted" style={{ marginBottom: 0, fontSize: "0.85rem" }}>
                    La réduction a bien été transmise avec la commande ; elle sera
                    appliquée lors du traitement par le système.
                  </p>
                ) : null}

                <div className="actions-row" style={{ marginTop: "1.25rem" }}>
                  <button type="button" onClick={goToOrders}>
                    Voir mes commandes
                  </button>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCheckoutOpen(false)}
                  >
                    Continuer les achats
                  </button>
                </div>
                <p
                  className="muted"
                  style={{ margin: "1rem 0 0", fontSize: "0.85rem" }}
                >
                  Redirection automatique vers vos commandes…
                </p>
              </>
            ) : (
              <>
                <h2 id="checkout-title">Informations du client</h2>
                <p className="muted" style={{ fontSize: "0.9rem" }}>
                  Renseignez les informations du client qui a confirmé la commande
                  par téléphone ou en personne.
                </p>

                <form className="stack" onSubmit={submitOrder}>
                  <label>
                    Nom complet du client
                    <input
                      name="customerName"
                      required
                      minLength={2}
                      maxLength={150}
                      value={customer.customerName}
                      onChange={(e) =>
                        setCustomer((prev) => ({
                          ...prev,
                          customerName: e.target.value,
                        }))
                      }
                      disabled={pending}
                      placeholder="ex: Amina Benali"
                    />
                  </label>

                  <label>
                    Téléphone
                    <input
                      name="customerPhone"
                      type="tel"
                      required
                      pattern={"[0-9+()\\s-]{6,20}"}
                      value={customer.customerPhone}
                      onChange={(e) =>
                        setCustomer((prev) => ({
                          ...prev,
                          customerPhone: e.target.value,
                        }))
                      }
                      disabled={pending}
                      placeholder="ex: 0550 12 34 56"
                    />
                  </label>

                  <label>
                    Wilaya
                    <select
                      name="wilaya"
                      required
                      value={customer.wilaya}
                      onChange={(e) => {
                        const newWilaya = e.target.value;
                        setCustomer((prev) => ({
                          ...prev,
                          wilaya: newWilaya,
                          commune: "",
                        }));
                      }}
                      disabled={pending}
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

                  <label>
                    Commune
                    <select
                      name="commune"
                      required
                      value={customer.commune}
                      onChange={(e) =>
                        setCustomer((prev) => ({
                          ...prev,
                          commune: e.target.value,
                        }))
                      }
                      disabled={pending || !customer.wilaya}
                      aria-label="Sélectionner une commune"
                    >
                      <option value="">
                        {customer.wilaya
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
                      <label style={{ marginBottom: "1em", display:"block"  }}>
                      Réduction commerciale DA
                    
                    </label>

                    {
                      <label style={{ marginTop: "0.65rem" }}>
                        <input
                          type="number"
                          min={0}
                          step={"1"}
                          max={ cartTotal}
                          inputMode="decimal"
                          value={reductionInput}
                          onChange={(e) => {
                            setReductionInput(e.target.value);
                            setError("");
                          }}
                          disabled={pending}
                          placeholder={ "ex: 500"
                          }
                          aria-label={ "Montant de la réduction en dinars"
                          }
                        />
                        {reductionInputError ? (
                          <span
                            className="form-error"
                            role="alert"
                            style={{ display: "block", marginTop: "0.35rem" }}
                          >
                            {reductionInputError}
                          </span>
                        ) : null}
                      </label>
                    }
                  </div>

                  <div style={{ display: "grid", gap: "0.35rem" }}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: "0.75rem",
                      }}
                    >
                      <span className="muted">Sous-total</span>
                      <span>{formatPrice(reductionPreview.subtotal)}</span>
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
                          reductionType,
                          reductionType === "NONE" || reductionInput.trim() === ""
                            ? null
                            : Number(normalizeReductionAmountInput(reductionInput))
                        )}
                      </span>
                      <span>
                        {reductionPreview.reductionAmount > 0
                          ? `− ${formatPrice(reductionPreview.reductionAmount)}`
                          : formatPrice(0)}
                      </span>
                    </div>
                  </div>

                  <div className="cart-total" style={{ fontSize: "1rem" }}>
                    <span>Total à payer</span>
                    <span>{formatPrice(reductionPreview.total)}</span>
                  </div>

                  {error ? (
                    <p className="form-error" role="alert">
                      {error}
                    </p>
                  ) : null}

                  <div className="actions-row">
                    <button type="submit" disabled={pending}>
                      {pending ? "Enregistrement…" : "Confirmer la commande"}
                    </button>
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={closeCheckout}
                      disabled={pending}
                    >
                      Annuler
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
