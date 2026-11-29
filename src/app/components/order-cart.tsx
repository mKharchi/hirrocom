"use client";

import type { ReactNode } from "react";
import {
  MAX_CART_QUANTITY,
  calculatePreviewSubtotal,
  formatOrderAmount,
  getCartCount,
  type CartLine,
} from "@/lib/orders/cart";
import type { SafeProduct } from "@/lib/products/types";

type OrderCartProps = {
  cart: readonly CartLine[];
  productsById: ReadonlyMap<number, SafeProduct>;
  onIncrement: (productId: number) => void;
  onDecrement: (productId: number) => void;
  onSetQuantity: (productId: number, quantity: number) => void;
  onRemove: (productId: number) => void;
  disabled?: boolean;
  children?: ReactNode;
};

/**
 * Sticky manager cart panel showing selected product lines, quantity controls,
 * preview subtotal, and trailing checkout form slot.
 */
export function OrderCart({
  cart,
  productsById,
  onIncrement,
  onDecrement,
  onSetQuantity,
  onRemove,
  disabled = false,
  children,
}: OrderCartProps) {
  const count = getCartCount(cart);
  const previewSubtotal = calculatePreviewSubtotal(cart, productsById);

  return (
    <aside className="manager-cart-panel" aria-label="Panier de commande">
      <div className="manager-cart-header">
        <h3 className="manager-cart-heading">
          Panier
          <span className="badge badge-info">
            {count}
            <span className="visually-hidden">
              {" "}
              {count > 1 ? "articles" : "article"}
            </span>
          </span>
        </h3>
      </div>

      {cart.length === 0 ? (
        <p className="muted" style={{ fontSize: ".88rem", marginBottom: 0 }}>
          Aucun produit sélectionné. Cliquez sur le bouton d&apos;ajout d&apos;un produit dans le catalogue.
        </p>
      ) : (
        <div className="manager-cart-lines">
          {cart.map((line) => {
            const product = productsById.get(line.productId);
            const name = product?.name ?? `Produit #${line.productId}`;
            const unitPrice = product ? Number(product.price) : 0;
            const lineSubtotal =
              product && Number.isFinite(unitPrice)
                ? unitPrice * line.quantity
                : null;
            const unavailable = product ? !product.isAvailable : false;

            return (
              <div key={line.productId} className="manager-cart-line">
                <div className="manager-cart-line-top">
                  {product?.pictureUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={product.pictureUrl}
                      alt=""
                      className="product-thumb"
                    />
                  ) : (
                    <div className="product-thumb-placeholder" aria-hidden="true">
                      📦
                    </div>
                  )}

                  <div className="manager-cart-line-info">
                    <p className="manager-cart-line-name">{name}</p>
                    <p className="muted" style={{ margin: 0, fontSize: ".78rem" }}>
                      {product ? `${formatOrderAmount(product.price)} / unité` : "Prix vérifié au serveur"}
                    </p>
                    {unavailable ? (
                      <span className="badge badge-danger" style={{ marginTop: ".25rem" }}>
                        Indisponible
                      </span>
                    ) : null}
                  </div>

                  {lineSubtotal !== null ? (
                    <strong className="manager-cart-line-total">
                      {formatOrderAmount(lineSubtotal)}
                    </strong>
                  ) : null}
                </div>

                <div className="manager-cart-line-controls">
                  <div className="qty-stepper">
                    <button
                      type="button"
                      className="button-secondary"
                      disabled={disabled}
                      onClick={() => onDecrement(line.productId)}
                      aria-label={
                        line.quantity <= 1
                          ? `Retirer ${name} du panier`
                          : `Diminuer la quantité de ${name}`
                      }
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={Math.min(MAX_CART_QUANTITY, product?.stockQuantity ?? MAX_CART_QUANTITY)}
                      value={line.quantity}
                      disabled={disabled}
                      onChange={(e) =>
                        onSetQuantity(line.productId, Number(e.target.value))
                      }
                      aria-label={`Quantité de ${name}`}
                    />
                    <span className="muted" style={{ fontSize: ".75rem" }}>
                      Max. {product?.stockQuantity ?? 0}
                    </span>
                    <button
                      type="button"
                      className="button-secondary"
                      disabled={disabled || line.quantity >= Math.min(MAX_CART_QUANTITY, product?.stockQuantity ?? MAX_CART_QUANTITY)}
                      onClick={() => onIncrement(line.productId)}
                      aria-label={`Augmenter la quantité de ${name}`}
                    >
                      +
                    </button>
                  </div>

                  <button
                    type="button"
                    className="button-secondary button-small"
                    disabled={disabled}
                    onClick={() => onRemove(line.productId)}
                    aria-label={`Supprimer ${name} du panier`}
                  >
                    Retirer
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="cart-total manager-cart-subtotal">
        <span>Sous-total estimé (aperçu)</span>
        <span>{formatOrderAmount(previewSubtotal)}</span>
      </div>
      <p className="muted" style={{ margin: "-.55rem 0 0", fontSize: ".76rem" }}>
        Les prix, la disponibilité et le total définitif sont vérifiés par le serveur.
      </p>

      {children}
    </aside>
  );
}
