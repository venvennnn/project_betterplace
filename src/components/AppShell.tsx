"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PRODUCTS } from "@/palettes";
import type { ProductId } from "@/contracts";

interface AppShellProps {
  activeProduct?: ProductId;
  children: React.ReactNode;
}

export function BrandLogo() {
  return (
    <Link href="/" className="brand-mark" aria-label="BetterPlace home">
      <span className="brand-dot" aria-hidden="true" />
      <span>BetterPlace</span>
    </Link>
  );
}

const productLabels: Record<ProductId, string> = {
  home: "Where to stay",
  shops: "Open a shop",
  care: "Care",
  access: "Walk freely",
};

export function SiteHeader({ activeProduct }: { activeProduct?: ProductId }) {
  const pathname = usePathname();
  return (
    <header className="app-header">
      <BrandLogo />
      <nav className="product-switcher" aria-label="Products">
        {PRODUCTS.map(product => {
          const isActive = activeProduct === product.id || pathname === product.href;
          return (
            <Link key={product.id} href={product.href} className="product-pill"
              aria-current={isActive ? "page" : undefined}>
              {productLabels[product.id]}
            </Link>
          );
        })}
        <Link href="/methodology" className="product-pill"
          aria-current={pathname === "/methodology" ? "page" : undefined}>
          Data sources
        </Link>
      </nav>

      <div className="header-actions">
        <Link href="/report" className="btn btn-barrier btn-sm">
          Report a barrier
        </Link>
      </div>
    </header>
  );
}

export default function AppShell({ activeProduct, children }: AppShellProps) {
  return (
    <div className="app-shell">
      <SiteHeader activeProduct={activeProduct} />
      <main className="app-content">{children}</main>
    </div>
  );
}
