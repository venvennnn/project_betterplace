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
      <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <polygon
          points="12,2 21,7 21,17 12,22 3,17 3,7"
          stroke="#12161F"
          strokeWidth="2"
          fill="#FFFFFF"
        />
        <circle cx="12" cy="12" r="3.5" fill="#127C6C" />
      </svg>
      <span>BetterPlace</span>
    </Link>
  );
}

export default function AppShell({ activeProduct, children }: AppShellProps) {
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
    <div className="app-shell">
      <header className="app-header">
        <div style={{ display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap" }}>
          <BrandLogo />
          <nav className="product-switcher" aria-label="Products">
            {PRODUCTS.map((p) => {
              const isActive =
                activeProduct === p.id || pathname === p.href;
              return (
                <Link
                  key={p.id}
                  href={p.href}
                  className={`product-pill${isActive ? " active" : ""}`}
                >
                  {p.shortName}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="header-actions">
          <Link
            href="/methodology"
            className="btn btn-secondary btn-sm"
          >
            Methodology
          </Link>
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
      <main style={{ flex: 1, display: "flex", flexDirection: "column" }}>
        {children}
      </main>
    </div>
  );
}
