"use client";

type RouteLoaderProps = {
  overlay?: boolean;
};

export function RouteLoader({ overlay = false }: RouteLoaderProps) {
  return (
    <div
      className={`route-loading${overlay ? " route-loading-overlay" : ""}`}
      role="status"
      aria-live="polite"
    >
      <span className="route-loading-spinner" aria-hidden="true" />
      <p>Chargement de la page…</p>
    </div>
  );
}
