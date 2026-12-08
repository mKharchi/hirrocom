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

const links = [
  { href: "/commercial", label: "Catalogue", icon: "P" },
  { href: "/commercial/commandes", label: "Mes commandes", icon: "C" },
];

function isActiveLink(pathname: string, href: string) {
  return href === "/commercial" ? pathname === href : pathname.startsWith(href);
}

export function CommercialNav({ user }: { user: SafeUser }) {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <NotificationToastWatcher user={user} />
      <header className="commercial-topbar">
        <div className="commercial-mobile-header" aria-label="En-tête commercial mobile">
          <NavigationLink className="brand-lockup commercial-mobile-brand" href="/commercial" aria-label="hirrocom — accueil">
            <Logo/>
            <span>hirrocom</span>
          </NavigationLink>
          <div className="mobile-header-actions">
            <NotificationBell user={user} variant="header" />
            <span className="commercial-mobile-role">{ROLE_LABELS[user.role]}</span>
          </div>
        </div>
        <div className="commercial-topbar-inner">
          <NavigationLink className="brand-lockup commercial-brand" href="/commercial" aria-label="hirrocom — accueil">
            <Logo />
            <span>hirrocom</span>
          </NavigationLink>
          <nav className="commercial-topbar-links" aria-label="Navigation commercial">
            {links.map((link) => {
              const active = isActiveLink(pathname, link.href);
              return (
                <NavigationLink
                  key={link.href}
                  href={link.href}
                  className={`commercial-topbar-link ${active ? "is-active" : ""}`}
                  aria-current={active ? "page" : undefined}
                >
                  <span className="nav-icon" aria-hidden="true">{link.icon}</span>
                  {link.label}
                </NavigationLink>
              );
            })}
          </nav>
          <div className="commercial-topbar-account">
            <NotificationBell user={user} variant="header" />
            <div className="commercial-user-label">
              <strong style={{
                fontSize:"1.2em"
              }}>{user.name}</strong>
            </div>
            <LogoutButton className="commercial-topbar-logout" />
          </div>
        </div>
      </header>

      <button
        type="button"
        className="menu-toggle commercial-menu-toggle"
        aria-label="Ouvrir le menu"
        aria-expanded={isOpen}
        aria-controls="commercial-navigation"
        onClick={() => setIsOpen(true)}
      >
        <span /><span /><span />
      </button>
      <button
        type="button"
        className={`sidebar-backdrop commercial-sidebar-backdrop ${isOpen ? "is-visible" : ""}`}
        aria-label="Fermer le menu"
        tabIndex={isOpen ? 0 : -1}
        onClick={() => setIsOpen(false)}
      />
      <aside
        className={`app-sidebar commercial-mobile-sidebar ${isOpen ? "is-open" : ""}`}
        id="commercial-navigation"
      >
        <div className="sidebar-top">
          <NavigationLink className="brand-lockup" href="/commercial" onClick={() => setIsOpen(false)}>
            <Logo />
            <span>hirrocom</span>
          </NavigationLink>
          <button type="button" className="menu-close" aria-label="Fermer le menu" onClick={() => setIsOpen(false)}>×</button>
        </div>
        <p className="sidebar-role">{ROLE_LABELS[user.role]}</p>
        <div className="sidebar-section-label">Espace de travail</div>
        <nav className="admin-nav" aria-label="Navigation commercial">
          {links.map((link) => {
            const active = isActiveLink(pathname, link.href);
            return (
              <NavigationLink
                key={link.href}
                href={link.href}
                className={`admin-nav-link ${active ? "admin-nav-link-active" : ""}`}
                aria-current={active ? "page" : undefined}
                onClick={() => setIsOpen(false)}
              >
                <span className="nav-icon" aria-hidden="true">{link.icon}</span>
                {link.label}
              </NavigationLink>
            );
          })}
        </nav>
        <div className="sidebar-bottom"><LogoutButton className="sidebar-logout" /></div>
      </aside>
    </>
  );
}
