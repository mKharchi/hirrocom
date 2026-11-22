"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function AdminNav() {
  const pathname = usePathname();

  const links = [
    { href: "/admin/utilisateurs", label: "Utilisateurs" },
    { href: "/admin/produits", label: "Catalogue Produits" },
    { href: "/admin/commandes", label: "Commandes" },
  ];

  return (
    <nav className="admin-nav" aria-label="Navigation administration">
      {links.map((link) => {
        const isActive = pathname.startsWith(link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            className={`admin-nav-link ${isActive ? "admin-nav-link-active" : ""}`}
            aria-current={isActive ? "page" : undefined}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
