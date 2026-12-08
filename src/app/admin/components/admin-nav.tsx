"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import { NavigationLink } from "@/app/components/navigation-link";
import { LogoutButton } from "@/app/components/logout-button";
import {
  NotificationBell,
  NotificationToastWatcher,
} from "@/app/components/notification-bell";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import type { SafeUser } from "@/lib/auth/types";
import { Logo } from "@/app/components/logo";

type NavLink = { href: string; label: string; icon: string };

function buildLinks(user: SafeUser): NavLink[] {
  const links: NavLink[] = [];
  if (user.role === "SUPERADMIN") {
    links.push({ href: "/admin/utilisateurs", label: "Utilisateurs", icon: "U" });
  }
  if (user.role === "SUPERADMIN" || user.role === "PRODUCT_MANAGER") {
    links.push({ href: "/admin/produits", label: "Produits", icon: "P" });
  }
  if (
    user.role === "SUPERADMIN" ||
    user.role === "ORDER_MANAGER" ||
    user.role === "STOCK_MANAGER"
  ) {
    links.push({ href: "/admin/commandes", label: "Commandes", icon: "C" });
  }
  return links;
}

export function AdminNav({ user }: { user: SafeUser }) {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const links = buildLinks(user);

  return (
    <>
      <NotificationToastWatcher user={user} />
      <header className="admin-mobile-header" aria-label="En-tête administratif mobile">
        <NavigationLink className="brand-lockup admin-mobile-brand" href={links[0]?.href ?? "/admin/commandes"} aria-label="hirrocom — accueil">
          <Logo />
          <span>hirrocom</span>
        </NavigationLink>
        <div className="mobile-header-actions">
          <NotificationBell user={user} variant="header" />
          <span className="admin-mobile-role">{ROLE_LABELS[user.role]}</span>
        </div>
      </header>
      <button type="button" className="menu-toggle admin-menu-toggle" aria-label="Ouvrir le menu" aria-expanded={isOpen} aria-controls="admin-navigation" onClick={() => setIsOpen(true)}>
        <span /><span /><span />
      </button>
      <button type="button" className={`sidebar-backdrop ${isOpen ? "is-visible" : ""}`} aria-label="Fermer le menu" tabIndex={isOpen ? 0 : -1} onClick={() => setIsOpen(false)} />
      <aside className={`app-sidebar ${isOpen ? "is-open" : ""}`} id="admin-navigation">
        <div className="sidebar-top">
          <NavigationLink className="brand-lockup" href={links[0]?.href ?? "/admin/commandes"} onClick={() => setIsOpen(false)}>
            <Logo />
            <span>hirrocom</span>
          </NavigationLink>
          <div className="sidebar-top-actions">
            <NotificationBell user={user} variant="sidebar" />
            <button type="button" className="menu-close" aria-label="Fermer le menu" onClick={() => setIsOpen(false)}>×</button>
          </div>
        </div>
        <p className="sidebar-role">{ROLE_LABELS[user.role]}</p>
        <div className="sidebar-section-label">Espace de travail</div>
        <nav className="admin-nav" aria-label="Navigation administration">
          {links.map((link) => {
            const isActive = pathname.startsWith(link.href);
            return (
              <NavigationLink
                key={link.href}
                href={link.href}
                className={`admin-nav-link ${isActive ? "admin-nav-link-active" : ""}`}
                aria-current={isActive ? "page" : undefined}
                onClick={() => setIsOpen(false)}
              >
                <span className="nav-icon" aria-hidden="true">{link.icon}</span>{link.label}
              </NavigationLink>
            );
          })}
        </nav>
        <div className="sidebar-bottom"><LogoutButton className="sidebar-logout" /></div>
      </aside>
    </>
  );
}
