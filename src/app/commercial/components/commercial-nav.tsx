"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LogoutButton } from "@/app/components/logout-button";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import type { SafeUser } from "@/lib/auth/types";

const links = [
  { href: "/commercial", label: "Catalogue", icon: "P" },
  { href: "/commercial/commandes", label: "Mes commandes", icon: "C" },
];

export function CommercialNav({ user }: { user: SafeUser }) {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button type="button" className="menu-toggle" aria-label="Ouvrir le menu" aria-expanded={isOpen} aria-controls="commercial-navigation" onClick={() => setIsOpen(true)}><span /><span /><span /></button>
      <button type="button" className={`sidebar-backdrop ${isOpen ? "is-visible" : ""}`} aria-label="Fermer le menu" tabIndex={isOpen ? 0 : -1} onClick={() => setIsOpen(false)} />
      <aside className={`app-sidebar ${isOpen ? "is-open" : ""}`} id="commercial-navigation">
        <div className="sidebar-top">
          <Link className="brand-lockup" href="/commercial" onClick={() => setIsOpen(false)}><span className="brand-mark" aria-hidden="true">h<span>.</span></span><span>hirrocom</span></Link>
          <button type="button" className="menu-close" aria-label="Fermer le menu" onClick={() => setIsOpen(false)}>×</button>
        </div>
        <p className="sidebar-role">{ROLE_LABELS[user.role]}</p>
        <div className="sidebar-section-label">Espace de travail</div>
        <nav className="admin-nav" aria-label="Navigation commercial">
          {links.map((link) => {
            const isActive = link.href === "/commercial" ? pathname === "/commercial" : pathname.startsWith(link.href);
            return <Link key={link.href} href={link.href} className={`admin-nav-link ${isActive ? "admin-nav-link-active" : ""}`} aria-current={isActive ? "page" : undefined} onClick={() => setIsOpen(false)}><span className="nav-icon" aria-hidden="true">{link.icon}</span>{link.label}</Link>;
          })}
        </nav>
        <div className="sidebar-bottom"><LogoutButton className="sidebar-logout" /></div>
      </aside>
    </>
  );
}
