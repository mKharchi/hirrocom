"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function CommercialNav() {
  const pathname = usePathname();

  const links = [
    { href: "/commercial", label: "Catalogue" },
    { href: "/commercial/commandes", label: "Mes commandes" },
  ];

  return (
    <nav className="admin-nav" aria-label="Navigation commercial">
      {links.map((link) => {
        const isActive =
          link.href === "/commercial"
            ? pathname === "/commercial"
            : pathname.startsWith(link.href);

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
