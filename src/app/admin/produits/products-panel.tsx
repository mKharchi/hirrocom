"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { CldUploadButton } from "next-cloudinary";
import { useRouter } from "next/navigation";
import { ManagerOrderCreateDialog } from "@/app/admin/components/manager-order-create-dialog";
import type { SafeUser, UserRole } from "@/lib/auth/types";
import type { SafeProduct } from "@/lib/products/types";

export function ProductsPanel({
  initialProducts,
  userId,
  userRole,
  commercials,
  canCreateOrder,
}: {
  initialProducts: SafeProduct[];
  userId: number;
  userRole: UserRole;
  commercials: SafeUser[];
  canCreateOrder: boolean;
}) {
  const router = useRouter();

  const [products, setProducts] = useState<SafeProduct[]>(initialProducts);
  const [editingProduct, setEditingProduct] = useState<SafeProduct | null>(null);
  const [productFormOpen, setProductFormOpen] = useState(false);
  const [orderFormOpen, setOrderFormOpen] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const productFormRef = useRef<HTMLDivElement>(null);

  const [reference, setReference] = useState<string>("");
  const [name, setName] = useState<string>("");
  const [price, setPrice] = useState<string>("");
  const [stockQuantity, setStockQuantity] = useState<string>("0");
  const [isAvailable, setIsAvailable] = useState<boolean>(true);
  const [pictureUrl, setPictureUrl] = useState<string>("");
  // const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");

  const [search, setSearch] = useState<string>("");
  const [availabilityFilter, setAvailabilityFilter] = useState<string>("all");

  const [error, setError] = useState<string>("");
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [pending, setPending] = useState<boolean>(false);

  const [deletingProduct, setDeletingProduct] = useState<SafeProduct | null>(null);
  const [deletePending, setDeletePending] = useState<boolean>(false);
  const [deleteError, setDeleteError] = useState<string>("");

  useEffect(() => {
    if (productFormOpen) productFormRef.current?.focus();
  }, [productFormOpen]);

  function startEditing(product: SafeProduct) {
    setEditingProduct(product);
    setReference(String(product.reference));
    setName(product.name);
    setPrice(product.price);
    setStockQuantity(String(product.stockQuantity));
    setIsAvailable(product.isAvailable);
    setPictureUrl(product.pictureUrl || "");
  //  setSelectedFile(null);
    setPreviewUrl(product.pictureUrl || "");
    setError("");
    setProductFormOpen(true);
  }

  function startCreatingProduct() {
    setEditingProduct(null);
    setReference("");
    setName("");
    setPrice("");
    setStockQuantity("0");
    setIsAvailable(true);
    setPictureUrl("");
    setPreviewUrl("");
    setError("");
    setProductFormOpen(true);
  }

  function cancelEditing() {
    setEditingProduct(null);
    setReference("");
    setName("");
    setPrice("");
    setStockQuantity("0");
    setIsAvailable(true);
    setPictureUrl("");
 //   setSelectedFile(null);
    setPreviewUrl("");
    setError("");
    setProductFormOpen(false);
  }

  async function refreshCatalogAfterOrder() {
    try {
      const response = await fetch("/api/v1/products?limit=50", { cache: "no-store" });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(payload?.data)) {
        throw new Error(payload?.error?.message ?? "Impossible d’actualiser le catalogue.");
      }
      setProducts(payload.data as SafeProduct[]);
      setCatalogError("");
    } catch (refreshError) {
      setCatalogError(
        refreshError instanceof Error
          ? `La commande a été créée, mais le catalogue n’a pas pu être actualisé : ${refreshError.message}`
          : "La commande a été créée, mais le catalogue n’a pas pu être actualisé."
      );
    }
  }

  function handleOrderCreated(orderId: number) {
    setOrderFormOpen(false);
    setStatusMessage(`Commande #${orderId} créée avec succès.`);
    void refreshCatalogAfterOrder();
    router.refresh();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setStatusMessage("");
    setPending(true);

    try {
      const finalPictureUrl = pictureUrl.trim() || null;

      // If user uploaded a new file, upload it first
     
      if (editingProduct) {
        // Edit existing product
        const response = await fetch(`/api/v1/products/${editingProduct.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            price,
            stockQuantity: Number(stockQuantity),
            isAvailable,
            pictureUrl: finalPictureUrl,
          }),
        });

        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          setError(payload?.error?.message ?? "Impossible de mettre à jour le produit.");
          setPending(false);
          return;
        }

        setProducts((prev) =>
          prev.map((p) => (p.id === editingProduct.id ? payload.data : p))
        );
        cancelEditing();
      } else {
        // Create new product
        const response = await fetch("/api/v1/products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reference: Number(reference),
            name,
            price,
            stockQuantity: Number(stockQuantity),
            isAvailable,
            pictureUrl: finalPictureUrl,
          }),
        });

        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          setError(payload?.error?.message ?? "Impossible de créer le produit.");
          setPending(false);
          return;
        }

        setProducts((prev) => [payload.data, ...prev]);
        cancelEditing();
      }

      router.refresh();
    } catch {
      setError("Une erreur inattendue est survenue.");
    } finally {
      setPending(false);
    }
  }

  async function toggleAvailability(product: SafeProduct) {
    setStatusMessage("");
    try {
      const response = await fetch(`/api/v1/products/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isAvailable: !product.isAvailable }),
      });

      if (!response.ok) return;

      const payload = await response.json();
      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? payload.data : p))
      );
      router.refresh();
    } catch {
      // Ignored in quick toggle
    }
  }

  function openDeleteModal(product: SafeProduct) {
    setDeleteError("");
    setStatusMessage("");
    setDeletingProduct(product);
  }

  async function confirmDeleteProduct() {
    if (!deletingProduct) return;
    setDeleteError("");
    setDeletePending(true);

    try {
      const response = await fetch(`/api/v1/products/${deletingProduct.id}`, {
        method: "DELETE",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        setDeleteError(payload?.error?.message ?? "Impossible de supprimer le produit.");
        return;
      }

      const mode = payload?.data?.mode as "deleted" | "archived" | undefined;
      setProducts((prev) => prev.filter((p) => p.id !== deletingProduct.id));
      if (editingProduct?.id === deletingProduct.id) {
        cancelEditing();
      }
      setStatusMessage(
        mode === "archived"
          ? "Produit archivé (présent dans des commandes existantes)."
          : "Produit supprimé définitivement."
      );
      setDeletingProduct(null);
      router.refresh();
    } catch {
      setDeleteError("Une erreur inattendue est survenue.");
    } finally {
      setDeletePending(false);
    }
  }

  const filteredProducts = products.filter((p) => {
    const matchesSearch =
      search === "" ||
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      String(p.reference).includes(search);

    const matchesAvailability =
      availabilityFilter === "all" ||
      (availabilityFilter === "available" && p.isAvailable) ||
      (availabilityFilter === "unavailable" && !p.isAvailable);

    return matchesSearch && matchesAvailability;
  });

  return (
    <div className="stack" style={{ gap: "1.25rem" }}>
      {productFormOpen ? (
        <div
          className="modal-backdrop product-form-backdrop"
          role="presentation"
          onClick={() => {
            if (!pending) cancelEditing();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !pending) cancelEditing();
          }}
        >
          <section
            ref={productFormRef}
            className="card modal-card product-form-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="product-form-title"
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
          >
        <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", alignItems: "flex-start" }}>
          <div>
            <h2 id="product-form-title">
              {editingProduct ? `Modifier le produit #${editingProduct.reference}` : "Ajouter un produit"}
            </h2>
        <p className="muted">
          {editingProduct
            ? "Mettez à jour les informations du produit."
            : "Renseignez les détails du nouveau produit avec sa référence."}
        </p>
          </div>
          <button
            type="button"
            className="button-secondary button-small"
            onClick={cancelEditing}
            disabled={pending}
            aria-label="Fermer le formulaire produit"
          >
            Fermer
          </button>
        </div>

        <form className="stack product-form" onSubmit={handleSubmit}>
          <label>
            Référence du produit
            <input
              name="reference"
              type="number"
              min="1"
              required
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              disabled={!!editingProduct || pending}
              placeholder="ex: 101"
            />
          </label>

          <label>
            Nom du produit
            <input
              name="name"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={pending}
              placeholder="ex: Café Arabica 250g"
            />
          </label>

          <label>
            Prix unitaire (DA)
            <input
              name="price"
              required
              pattern="^\d+(\.\d{1,2})?$"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              disabled={pending}
              placeholder="ex: 1200.00"
            />
          </label>

          <label>
            Quantité en stock
            <input name="stockQuantity" type="number" min="0" step="1" required value={stockQuantity} onChange={(e) => setStockQuantity(e.target.value)} disabled={pending} />
          </label>

          <div>
            <p className="muted" style={{ marginBottom: "0.5rem" }}>
              Photo du produit
            </p>

            <CldUploadButton
              uploadPreset="hirrocom_products"
              signatureEndpoint="/api/v1/cloudinary/signature"
              options={{
                folder: "hirrocom/products",
                sources: ["local"],
                multiple: false,
                maxFiles: 1,
                clientAllowedFormats: ["jpg", "jpeg", "png", "webp"],
                maxFileSize: 5_000_000,
                resourceType: "image",
              }}
              onSuccess={(result) => {
                if (
                  result.info &&
                  typeof result.info === "object" &&
                  "secure_url" in result.info
                ) {
                  const secureUrl = result.info.secure_url;

                  if (typeof secureUrl === "string") {
                    setPictureUrl(secureUrl);
                    setPreviewUrl(secureUrl);
                    setError("");
                  }
                }
              }}
              onError={() => {
                setError("Le téléversement Cloudinary a échoué.");
              }}
              className="button-secondary"
              
            >
              Téléverser une image
            </CldUploadButton>
          </div>

          {/*
            <label>
            Ou lien direct de l&apos;image (URL)
            <input
              type="text"
              value={pictureUrl}
              onChange={(e) => {
                setPictureUrl(e.target.value);
                if (!selectedFile) setPreviewUrl(e.target.value);
              }}
              disabled={pending || Number(stockQuantity) === 0}
              placeholder="https://... ou /uploads/..."
            />
            </label>
          */}

          {previewUrl ? (
            <div className="image-preview-container">
              <p className="muted" style={{ fontSize: "0.85rem", marginBottom: "0.4rem" }}>
                Aperçu de l&apos;image :
              </p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={previewUrl} alt="Aperçu" className="product-thumb-large" />
            </div>
          ) : null}

          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", marginTop: "0.5rem" }}>
            <input
              type="checkbox"
              id="isAvailable"
              style={{ width: "auto", margin: 0 }}
              checked={isAvailable}
              onChange={(e) => setIsAvailable(e.target.checked)}
              disabled={pending}
            />
            <label htmlFor="isAvailable" style={{ margin: 0, fontWeight: "normal", cursor: "pointer" }}>
              Produit disponible à la vente
            </label>
          </div>

          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}

          <div className="product-form-actions" style={{ marginTop: "0.5rem" }}>
            <button type="submit" disabled={pending}>
              {pending
                ? "Enregistrement…"
                : editingProduct
                ? "Mettre à jour"
                : "Créer le produit"}
            </button>
            {editingProduct ? (
              <button
                type="button"
                className="button-secondary"
                onClick={cancelEditing}
                disabled={pending}
              >
                Annuler
              </button>
            ) : null}
          </div>
        </form>
          </section>
        </div>
      ) : null}

      {/* Product List */}
      <section className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.8rem" }}>
          <h2>Catalogue ({filteredProducts.length})</h2>
          <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
            <button type="button" onClick={startCreatingProduct}>
              + Ajouter un produit
            </button>
            {canCreateOrder ? (
              <button
                type="button"
                className="button-secondary"
                onClick={() => setOrderFormOpen(true)}
              >
                Créer une commande
              </button>
            ) : null}
            <input
              type="search"
              placeholder="Rechercher (nom ou référence)…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ margin: 0, padding: "0.45rem 0.7rem", width: "48.5%" }}
              aria-label="Rechercher des produits"
            />
            <select
              value={availabilityFilter}
              onChange={(e) => setAvailabilityFilter(e.target.value)}
              style={{ padding: "0.45rem 0.6rem", borderRadius: "8px", border: "1px solid var(--border)" }}
              aria-label="Filtrer par disponibilité"
            >
              <option value="all">Tous</option>
              <option value="available">Disponibles</option>
              <option value="unavailable">Indisponibles</option>
            </select>
          </div>
        </div>

        {catalogError ? (
          <p className="form-error" role="alert" style={{ marginTop: "1rem" }}>
            {catalogError}
          </p>
        ) : null}

        {statusMessage ? (
          <div className="notice" role="status" style={{ marginTop: "1rem", marginBottom: 0, padding: ".85rem 1rem" }}>
            <p>{statusMessage}</p>
          </div>
        ) : null}

        <div className="responsive-table-container" style={{ marginTop: "1rem" }}>
          {/* Table view (for screens wide enough to display all columns) */}
          <div className="table-desktop-view table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Photo</th>
                  <th>Référence</th>
                  <th>Nom</th>
                  <th>Prix unitaire</th>
                  <th>Stock</th>
                  <th>Statut</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: "center", color: "var(--muted)", padding: "2rem" }}>
                      Aucun produit trouvé.
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((p) => (
                    <tr key={p.id}>
                      <td>
                        {p.pictureUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img src={p.pictureUrl} alt={`Photo de ${p.name}`} className="product-thumb" />
                        ) : (
                          <div className="product-thumb-placeholder" title="Pas d'image">
                            📦
                          </div>
                        )}
                      </td>
                      <td><strong>#{p.reference}</strong></td>
                      <td>{p.name}</td>
                      <td>{Number(p.price).toLocaleString("fr-FR", { minimumFractionDigits: 2 })} DA</td>
                      <td>{p.stockQuantity}</td>
                      <td>
                        <span className={p.isAvailable ? "badge badge-success" : "badge badge-muted"}>
                          {p.isAvailable ? "Disponible" : "Indisponible"}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="button-secondary"
                            style={{ padding: "0.35rem 0.6rem", fontSize: "0.82rem" }}
                            onClick={() => startEditing(p)}
                          >
                            Modifier
                          </button>
                          <button
                            type="button"
                            className="button-secondary"
                            style={{ padding: "0.35rem 0.6rem", fontSize: "0.82rem" }}
                            onClick={() => toggleAvailability(p)}
                          >
                            {p.isAvailable ? "Désactiver" : "Activer"}
                          </button>
                          <button
                            type="button"
                            className="button-danger"
                            style={{ padding: "0.35rem 0.6rem", fontSize: "0.82rem" }}
                            onClick={() => openDeleteModal(p)}
                          >
                            Supprimer
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Cards view (stacked one below the other with internal grid, when screen/container is smaller) */}
          <div className="table-cards-view">
            {filteredProducts.length === 0 ? (
              <div className="table-cards-empty">
                Aucun produit trouvé.
              </div>
            ) : (
              filteredProducts.map((p) => (
                <article key={p.id} className="table-card">
                  <div className="table-card-header">
                    <div className="table-card-media-group">
                      {p.pictureUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img src={p.pictureUrl} alt={`Photo de ${p.name}`} className="table-card-thumb" />
                      ) : (
                        <div className="table-card-thumb-placeholder" title="Pas d'image">
                          📦
                        </div>
                      )}
                      <div className="table-card-title-group">
                        <span className="table-card-id">#{p.reference}</span>
                        <h3 className="table-card-title">{p.name}</h3>
                      </div>
                    </div>
                    <span className={p.isAvailable ? "badge badge-success" : "badge badge-muted"}>
                      {p.isAvailable ? "Disponible" : "Indisponible"}
                    </span>
                  </div>

                  <div className="table-card-grid">
                    <div className="table-card-field">
                      <span className="table-card-label">Stock</span>
                      <span className="table-card-value">{p.stockQuantity}</span>
                    </div>
                    <div className="table-card-field">
                      <span className="table-card-label">Référence</span>
                      <span className="table-card-value">#{p.reference}</span>
                    </div>
                    <div className="table-card-field">
                      <span className="table-card-label">Prix unitaire</span>
                      <span className="table-card-value table-card-price">
                        {Number(p.price).toLocaleString("fr-FR", { minimumFractionDigits: 2 })} DA
                      </span>
                    </div>
                    <div className="table-card-field">
                      <span className="table-card-label">Statut</span>
                      <span className="table-card-value">
                        {p.isAvailable ? "Disponible" : "Indisponible"}
                      </span>
                    </div>
                  </div>

                  <div className="table-card-actions">
                    <button
                      type="button"
                      className="button-secondary table-card-btn"
                      onClick={() => startEditing(p)}
                    >
                      Modifier
                    </button>
                    <button
                      type="button"
                      className="button-secondary table-card-btn"
                      onClick={() => toggleAvailability(p)}
                    >
                      {p.isAvailable ? "Désactiver" : "Activer"}
                    </button>
                    <button
                      type="button"
                      className="button-danger table-card-btn"
                      onClick={() => openDeleteModal(p)}
                    >
                      Supprimer
                    </button>
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      </section>

      {orderFormOpen ? (
        <ManagerOrderCreateDialog
          userId={userId}
          commercials={commercials}
          userRole={userRole}
          onSuccess={handleOrderCreated}
          onClose={() => setOrderFormOpen(false)}
        />
      ) : null}

      {deletingProduct ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => {
            if (!deletePending) setDeletingProduct(null);
          }}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-product-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="delete-product-modal-title" style={{ marginBottom: ".65rem" }}>
              Supprimer la référence #{deletingProduct.reference} — {deletingProduct.name} ?
            </h2>
            <p className="muted" style={{ lineHeight: 1.55 }}>
              Les produits qui n&apos;apparaissent dans aucune commande seront supprimés
              définitivement. Les produits présents dans des commandes existantes seront archivés
              et retirés du catalogue actif tout en préservant l&apos;historique des commandes.
            </p>
            {deleteError ? (
              <p className="form-error" role="alert" style={{ marginTop: ".75rem" }}>
                {deleteError}
              </p>
            ) : null}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: ".6rem", marginTop: "1.25rem", flexWrap: "wrap" }}>
              <button
                type="button"
                className="button-secondary"
                disabled={deletePending}
                onClick={() => setDeletingProduct(null)}
              >
                Annuler
              </button>
              <button
                type="button"
                className="button-danger"
                disabled={deletePending}
                onClick={() => void confirmDeleteProduct()}
              >
                {deletePending ? "Suppression…" : "Confirmer la suppression"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
