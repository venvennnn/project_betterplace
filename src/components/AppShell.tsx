"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PRODUCTS } from "@/palettes";
import { getSupabaseClient, isSupabaseConfigured, signInAnonymously } from "@/lib/supabase";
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
  const [userId, setUserId] = useState<string | null>(null);
  const [authMsg, setAuthMsg] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;
    client.auth.getSession().then(({ data }) => {
      if (data.session?.user?.id) {
        setUserId(data.session.user.id);
      }
    });
  }, []);

  async function handleSignIn() {
    setSigningIn(true);
    setAuthMsg(null);
    const res = await signInAnonymously();
    if (res.userId) {
      setUserId(res.userId);
    } else if (res.error) {
      setAuthMsg(res.error);
    }
    setSigningIn(false);
  }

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
        {userId ? (
          <span
            className="source-tag"
            title={`Anonymous session ${userId}`}
          >
            Signed in · {userId.slice(0, 6)}
          </span>
        ) : (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleSignIn}
            disabled={signingIn}
            title={
              isSupabaseConfigured()
                ? "Sign in anonymously"
                : "Anonymous sign-in requires Supabase configuration"
            }
          >
            {signingIn ? "Signing in..." : "Sign in"}
          </button>
        )}
        {authMsg && (
          <span className="label-xs" role="status">
            {authMsg}
          </span>
        )}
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
