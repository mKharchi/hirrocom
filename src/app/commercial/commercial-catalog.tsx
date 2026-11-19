"use client";

import { useState } from "react";
import type { SafeProduct } from "@/lib/products/types";

export function CommercialCatalog({
  initialProducts,
}: {
  initialProducts: SafeProduct[];
}) {
  const [products] = useState<SafeProduct[]>(initialProducts);
  const [search, setSearch] = useState<string>("");
  const [filter, setFilter] = useState<string>("all");

  const filtered = products.filter((p) => {
    const matchesSearch =
      search === "" ||
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      String(p.id).includes(search);

    const matchesFilter =
      filter === "all" ||
      (filter === "available" && p.isAvailable) ||
      (filter === "unavailable" && !p.isAvailable);

    return matchesSearch && matchesFilter;
  });

  return (
    <section className="card" style={{ marginTop: "1.5rem" }}>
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
            Consultez les produits disponibles et leurs prix unitaires.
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
                <span className="product-card-id">#{product.id}</span>
                <h3 className="product-card-title">{product.name}</h3>
                <p className="product-card-price">
                  {Number(product.price).toLocaleString("fr-FR", {
                    minimumFractionDigits: 2,
                  })}{" "}
                  DA
                </p>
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
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
