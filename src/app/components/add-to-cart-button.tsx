"use client";

type AddToCartButtonProps = {
  productName: string;
  disabled?: boolean;
  onClick: () => void;
};

/**
 * Icon-only add-to-cart control rendered at the upper-right corner of a catalogue card.
 * Always exposes an accessible name via `aria-label` and `title`.
 */
export function AddToCartButton({
  productName,
  disabled = false,
  onClick,
}: AddToCartButtonProps) {
  const label = `Ajouter ${productName} au panier`;

  return (
    <button
      type="button"
      className="catalogue-add-button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="9" cy="20" r="1.5" />
        <circle cx="18" cy="20" r="1.5" />
        <path d="M2 3h3l2.2 11.2a2 2 0 0 0 2 1.6h8.7a2 2 0 0 0 2-1.5L21 7H7" />
        <path d="M13.5 9.5v4M11.5 11.5h4" />
      </svg>
    </button>
  );
}
