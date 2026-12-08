"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentProps, MouseEventHandler } from "react";
import { useStartNavigation } from "../providers";

type NavigationLinkProps = Omit<ComponentProps<typeof Link>, "href"> & {
  href: string;
};

export function NavigationLink({
  href,
  onClick,
  target,
  download,
  ...props
}: NavigationLinkProps) {
  const pathname = usePathname();
  const startNavigation = useStartNavigation();

  const handleClick: MouseEventHandler<HTMLAnchorElement> = (event) => {
    onClick?.(event);

    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      (target && target !== "_self") ||
      download
    ) {
      return;
    }

    const destination = new URL(href, window.location.href);
    if (
      destination.origin === window.location.origin &&
      destination.pathname !== pathname
    ) {
      startNavigation();
    }
  };

  return (
    <Link
      {...props}
      href={href}
      target={target}
      download={download}
      onClick={handleClick}
    />
  );
}
