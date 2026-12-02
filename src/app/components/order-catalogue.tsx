"use client";

import { useState } from "react";
import { findCartLine, formatOrderAmount, type CartLine } from "@/lib/orders/cart";
import type { SafeProduct } from "@/lib/products/types";
import { AddToCartButton } from "./add-to-cart-button";

type OrderCatalogueProps = {
  products: readonly SafeProduct[];
  cart: readonly CartLine[];
  onAdd: (productId: number) => void;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  disabled?: boolean;
};

/**
 * Responsive grid of available products with upper-right icon-only add-to-cart actions.
 */
export function OrderCatalogue({
  products,
  cart,
  onAdd,
  loading = false,
  error = "",
  onRetry,
  disabled = false,
}: OrderCatalogueProps) {
  const [failedImages, setFailedImages] = useState<Set<number>>(() => new Set());
  const selectableProducts = products.filter((product) => product.isAvailable && product.stockQuantity > 0);

  function markImageFailed(productId: number) {
    setFailedImages((prev) => {
      if (prev.has(productId)) return prev;
      const next = new Set(prev);
      next.add(productId);
      return next;
    });
  }

  if (loading && selectableProducts.length === 0) {
    return (
      <div className="manager-catalogue-state" role="status">
        Chargement du catalogue produits…
      </div>
    );
  }

  if (error && selectableProducts.length === 0) {
    return (
      <div className="manager-catalogue-state" role="alert">
        <p className="form-error" style={{ marginBottom: ".75rem" }}>
          {error}
        </p>
        {onRetry ? (
          <button
            type="button"
            className="button-secondary button-small"
            onClick={onRetry}
          >
            Réessayer
          </button>
        ) : null}
      </div>
    );
  }

  if (selectableProducts.length === 0) {
    return (
      <div className="manager-catalogue-state">
        <p className="muted" style={{ marginBottom: onRetry ? ".75rem" : 0 }}>
          Aucun produit disponible à la vente pour le moment.
        </p>
        {onRetry ? (
          <button
            type="button"
            className="button-secondary button-small"
            onClick={onRetry}
          >
            Actualiser le catalogue
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <section>
      <h3 className="visually-hidden">Catalogue produits</h3>
      {error ? (
        <div
          role="alert"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: ".5rem",
            marginBottom: ".75rem",
            flexWrap: "wrap",
          }}
        >
          <p className="form-error">{error}</p>
          {onRetry ? (
            <button
              type="button"
              className="button-secondary button-small"
              onClick={onRetry}
            >
              Actualiser
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="manager-order-catalogue">
        {selectableProducts.map((product) => {
          const line = findCartLine(cart, product.id);
          const showImage =
            Boolean(product.pictureUrl) && !failedImages.has(product.id);

          return (
            <article key={product.id} className="catalogue-card-wrapper">
              <div className="product-card-image manager-catalogue-image">
                {showImage ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={product.pictureUrl!}
                    alt={product.name}
                    className="product-card-img"
                    onError={() => markImageFailed(product.id)}
                  />
                ) : (
                  <div className="product-card-placeholder" aria-hidden="true">
                    📦
                  </div>
                )}
              </div>

              <AddToCartButton
                productName={product.name}
                disabled={disabled || !product.isAvailable || product.stockQuantity <= (line?.quantity ?? 0)}
                onClick={() => onAdd(product.id)}
              />

              <div className="product-card-content manager-catalogue-content">
                <span className="product-card-id">#{product.reference}</span>
                <h3 className="product-card-title manager-catalogue-title">
                  {product.name}
                  {line ? (
                    <span
                      style={{
                      borderRadius:"99px",padding:"6px 10px"
                    }}
                      className="badge badge-info">
                      ×{line.quantity}
                    </span>
                  ) : null}
                </h3>
                <p className="product-card-price manager-catalogue-price">
                  {formatOrderAmount(product.price)}
                </p>
                <div className="manager-catalogue-badges">
                  <span className="badge badge-success">Disponible</span>
                  <span className="badge badge-muted">Stock : {Math.max(0, product.stockQuantity - (line?.quantity ?? 0))}/{product.stockQuantity}</span>
                 
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
