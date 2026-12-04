"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import type { ProductId, RegionCells } from "@/contracts";
import { fetchRegionCells } from "@/lib/regionData";
import { signInAnonymously } from "@/lib/supabase";
import { PRODUCT_PALETTES, PRODUCTS, UNAVAILABLE_FILL } from "@/palettes";
import { DEFAULT_REGION } from "@/regions";
import { BrandLogo } from "./AppShell";
import FitRing from "./FitRing";
import InferenceBadge from "./InferenceBadge";
import LazyCityMap from "./LazyCityMap";

interface TabDetail {
  id: ProductId;
  tabLabel: string;
  question: string;
  description: string;
  whoAsks: string;
  builtOn: string;
  legendLabel: string;
  href: string;
}

const HERO_TABS: TabDetail[] = [
  {
    id: "home",
    tabLabel: "Live",
    question: "Where should we live?",
    description:
      "Turn the life you want into weighted priorities across clinics, schools, parks, transit, air quality, and street surfaces.",
    whoAsks: "Households, property portals, employers relocating staff",
    builtOn: "OpenStreetMap · Open-Meteo · WorldPop (when supplied)",
    legendLabel: "Neighbourhood fit",
    href: "/home",
  },
  {
    id: "shops",
    tabLabel: "Open a shop",
    question: "Where should I open a shop?",
    description:
      "Rank sites using real same-kind competition within 800 m, rail and bus distance, and population where available.",
    whoAsks: "Shop owners, retail teams, franchises, developers",
    builtOn: "OpenStreetMap shops & transit · footfall/rent marked unavailable if missing",
    legendLabel: "Site fit",
    href: "/shops",
  },
  {
    id: "care",
    tabLabel: "Age well",
    question: "Where do older people struggle to reach care?",
    description:
      "Measure step-free pedestrian coverage to hospitals and clinics, test new sites, and rank street repairs by unlocked access.",
    whoAsks: "Aged-care operators, insurers, municipal planners",
    builtOn: "OpenStreetMap walk graph · care POIs · verified resident barriers",
    legendLabel: "65+ / population coverage",
    href: "/care",
  },
  {
    id: "access",
    tabLabel: "Walk freely",
    question: "What blocks people on the street?",
    description:
      "Compare shortest and accessible routes, flag streets with unmapped surfaces, and submit or verify street barriers.",
    whoAsks: "Wheelchair users, parents with prams, city crews",
    builtOn: "Pedestrian graph · resident barrier reports (Beta(2,1) posterior)",
    legendLabel: "Known street surface %",
    href: "/access",
  },
];

const PRODUCT_BLOCKS = [
  {
    id: "home" as ProductId,
    title: "BetterPlace Home",
    question: "Where should we live?",
    summary:
      "Describe your household in plain words. AI turns it into transparent priority sliders, and the engine scores every cell strictly from non-null open data.",
    bullets: [
      "Diminishing-returns scoring so one strength never hides a weak link",
      "Missing feeds stay null and are excluded rather than guessed",
      "Side-by-side comparison for 2–4 cells and Pareto-better search",
    ],
    whoUses: "Households (free), property portals, employers relocating staff",
    href: "/home",
  },
  {
    id: "shops" as ProductId,
    title: "BetterPlace Shops",
    question: "Where should I open a shop?",
    summary:
      "Describe the business you want to open. Confirm the matched OpenStreetMap tags, then rank candidate cells with deterministic reasons.",
    bullets: [
      "Counts same-kind competition within 800 m from OpenStreetMap",
      "Weights rail and bus proximity with an older-customer option",
      "Clearly tags missing feeds such as rent and footfall as unavailable",
    ],
    whoUses: "Shop owners, developers, retail & franchise expansion teams",
    href: "/shops",
  },
  {
    id: "care" as ProductId,
    title: "BetterPlace Care",
    question: "Where do older people struggle to reach care?",
    summary:
      "See which streets actually connect older residents to clinics and hospitals without steps or steep grades, and model where new clinics or kerb repairs unlock access.",
    bullets: [
      "Place 1 or 3 hypothetical clinics and compute step-free reach before/after",
      "Rank blocking barriers and optimise repairs under a fixed budget",
      "Draft grounded municipal repair letters directly from computed impact",
    ],
    whoUses: "Aged-care operators, health insurers, city accessibility teams",
    href: "/care",
  },
  {
    id: "access" as ProductId,
    title: "AccessLens",
    question: "What blocks people on the street?",
    summary:
      "Route around steps, steep grades, and verified street barriers—and report new hazards in seconds with privacy-first face blurring.",
    bullets: [
      "Web Worker Dijkstra compares shortest vs accessible routes",
      "Unknown surface or grade is penalized and marked as uncertain",
      "Offline-capable reporting with community Still there / Fixed votes",
    ],
    whoUses: "Wheelchair users, parents with prams, municipal maintenance teams",
    href: "/access",
  },
];

const DEFAULT_FEED_ROWS = [
  { key: "clinics_800m", label: "Clinics within 800 m" },
  { key: "schools_800m", label: "Schools within 800 m" },
  { key: "parks_800m", label: "Parks within 800 m" },
  { key: "shops_800m", label: "Shops within 800 m" },
  { key: "rail_dist_m", label: "Distance to rail" },
  { key: "bus_dist_m", label: "Distance to bus" },
  { key: "air_temp_c", label: "Air temperature" },
  { key: "pm25", label: "PM2.5 air quality" },
  { key: "known_surface_pct", label: "Known street surface %" },
  { key: "population", label: "Population" },
  { key: "pop65", label: "Older residents (65+)" },
  { key: "flood_proxy", label: "Flood proxy" },
  { key: "rent", label: "Rent" },
  { key: "greenery", label: "Greenery" },
  { key: "surface_heat", label: "Surface heat" },
  { key: "footfall", label: "Footfall" },
] as const;

const TEAM_CARDS = [
  {
    team: "Property portals",
    question: "Which listing fits this buyer?",
  },
  {
    team: "Developers",
    question: "What does this site lack, and who is it for?",
  },
  {
    team: "Employers",
    question: "Where should our relocating staff live?",
  },
  {
    team: "Retail & franchises",
    question: "Where should our next shop open?",
  },
  {
    team: "Aged care & insurers",
    question: "Can older residents reach care?",
  },
  {
    team: "Cities",
    question: "Which street repair helps the most people?",
  },
];

export default function LandingInteractive() {
  const [activeTabId, setActiveTabId] = useState<ProductId>("home");
  const [regionData, setRegionData] = useState<RegionCells | null>(null);
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    fetchRegionCells(DEFAULT_REGION.id).then(({ data }) => {
      if (data) setRegionData(data);
    });
  }, []);

  const activeTab =
    HERO_TABS.find((t) => t.id === activeTabId) ?? HERO_TABS[0]!;
  const activePalette = PRODUCT_PALETTES[activeTabId];

  async function handleSignIn() {
    const res = await signInAnonymously();
    if (res.userId) setUserId(res.userId);
  }

  return (
    <div style={{ minHeight: "100dvh", background: "var(--bg)", color: "var(--body)" }}>
      {/* Nav */}
      <header className="app-header">
        <BrandLogo />
        <nav
          id="sign-in"
          aria-label="Marketing navigation"
          style={{ display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap" }}
        >
          <a href="#products">Products</a>
          <a href="#trust">How it works</a>
          <a href="#for-teams">For teams</a>
          <a href="#pricing">Pricing</a>
          {userId ? (
            <span className="source-tag">Signed in · {userId.slice(0, 6)}</span>
          ) : (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleSignIn}
            >
              Sign in
            </button>
          )}
          <Link href="/home" className="btn btn-primary btn-sm">
            Get started
          </Link>
        </nav>
      </header>

      <main>
        {/* 1. HERO */}
        <section
          style={{
            position: "relative",
            minHeight: 680,
            overflow: "hidden",
            borderBottom: "1px solid var(--line)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <div style={{ position: "absolute", inset: 0 }}>
            <LazyCityMap
              cells={[]}
              palette={activePalette}
              valueKey="preview"
              showColumns={false}
              selectedCellId={null}
              is3d={true}
              centre={DEFAULT_REGION.centre}
              zoom={DEFAULT_REGION.zoom}
            />
          </div>

          {/* Top fade to white behind headline */}
          <div
            style={{
              position: "relative",
              zIndex: 5,
              background:
                "linear-gradient(180deg, rgba(255,255,255,0.98) 0%, rgba(255,255,255,0.92) 52%, rgba(255,255,255,0) 100%)",
              padding: "48px 24px 72px",
              pointerEvents: "none",
            }}
          >
            <div style={{ maxWidth: 1080, margin: "0 auto", pointerEvents: "auto" }}>
              <p className="label-xs" style={{ marginBottom: 10 }}>
                {DEFAULT_REGION.name} · Shared open-data map engine
              </p>
              <h1
                style={{
                  fontSize: "clamp(34px, 5vw, 56px)",
                  maxWidth: 780,
                  marginBottom: 16,
                }}
              >
                One map of the city. Every question about where.
              </h1>
              <p style={{ maxWidth: 690, fontSize: 18, marginBottom: 26 }}>
                Where to live. Where to open a shop. Where older people are cut off. What
                blocks the street. One engine, built on real open data and what residents
                report, that shows every source and says when it doesn&apos;t know.
              </p>

              {/* Four pill tabs */}
              <div
                role="tablist"
                aria-label="Choose a city question"
                style={{
                  display: "inline-flex",
                  gap: 6,
                  padding: 6,
                  background: "rgba(255,255,255,0.95)",
                  border: "1px solid var(--line)",
                  borderRadius: "var(--radius-pill)",
                  flexWrap: "wrap",
                  marginBottom: 20,
                }}
              >
                {HERO_TABS.map((tab) => {
                  const active = tab.id === activeTabId;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`product-pill${active ? " active" : ""}`}
                      onClick={() => setActiveTabId(tab.id)}
                      style={{ border: "none", cursor: "pointer" }}
                    >
                      {tab.tabLabel}
                    </button>
                  );
                })}
              </div>

              {/* Active tab glass card */}
              <div
                className="glass-panel"
                style={{ maxWidth: 520, padding: 20, display: "flex", flexDirection: "column", gap: 10 }}
              >
                <h2 style={{ fontSize: 22 }}>{activeTab.question}</h2>
                <p style={{ fontSize: 14 }}>{activeTab.description}</p>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>
                  <div>
                    <strong style={{ color: "var(--ink)" }}>Who asks:</strong>{" "}
                    {activeTab.whoAsks}
                  </div>
                  <div>
                    <strong style={{ color: "var(--ink)" }}>Built on:</strong>{" "}
                    {activeTab.builtOn}
                  </div>
                </div>
                <div>
                  <Link href={activeTab.href} className="btn btn-primary btn-sm">
                    Open {PRODUCTS.find((p) => p.id === activeTab.id)?.shortName}
                  </Link>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom legend pill changing with active tab */}
          <div
            style={{
              position: "relative",
              zIndex: 5,
              padding: "0 24px 20px",
              display: "flex",
              justifyContent: "center",
              pointerEvents: "none",
            }}
          >
            <div
              className="glass-panel"
              style={{
                pointerEvents: "auto",
                padding: "8px 16px",
                borderRadius: "var(--radius-pill)",
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span className="label-xs">{activeTab.legendLabel}</span>
              <div style={{ display: "flex", gap: 4 }}>
                {activePalette.map((hex) => (
                  <span
                    key={hex}
                    style={{
                      width: 16,
                      height: 10,
                      borderRadius: 4,
                      background: hex,
                      display: "inline-block",
                    }}
                  />
                ))}
                <span
                  style={{
                    width: 16,
                    height: 10,
                    borderRadius: 4,
                    background: UNAVAILABLE_FILL,
                    display: "inline-block",
                    marginLeft: 4,
                  }}
                />
              </div>
              <span className="label-xs">Data unavailable</span>
            </div>
          </div>
        </section>

        {/* 2. PRODUCTS */}
        <section
          id="products"
          style={{ maxWidth: 1080, margin: "0 auto", padding: "72px 24px" }}
        >
          <div style={{ maxWidth: 720, marginBottom: 48 }}>
            <p className="label-xs" style={{ marginBottom: 8 }}>
              Four questions, one shared engine
            </p>
            <h2 style={{ fontSize: "clamp(26px, 3.5vw, 38px)", marginBottom: 14 }}>
              A city is a different place depending on who you are, and what you&apos;re
              trying to do.
            </h2>
            <p style={{ fontSize: 17 }}>
              A street with one high kerb is nothing to most people and a dead end for a
              wheelchair user.
            </p>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 48 }}>
            {PRODUCT_BLOCKS.map((block, idx) => (
              <div
                key={block.id}
                className="card"
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))",
                  gap: 28,
                  alignItems: "center",
                }}
              >
                <div style={{ order: idx % 2 === 0 ? 0 : 1 }}>
                  <p className="label-xs" style={{ marginBottom: 6 }}>
                    {block.title}
                  </p>
                  <h3 style={{ fontSize: 28, marginBottom: 10 }}>
                    {block.question}
                  </h3>
                  <p style={{ marginBottom: 14 }}>{block.summary}</p>
                  <ul style={{ margin: "0 0 16px", paddingLeft: 18 }}>
                    {block.bullets.map((b) => (
                      <li key={b} style={{ marginBottom: 6 }}>
                        {b}
                      </li>
                    ))}
                  </ul>
                  <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 14 }}>
                    <strong style={{ color: "var(--ink)" }}>Who uses it:</strong>{" "}
                    {block.whoUses}
                  </p>
                  <Link href={block.href} className="btn btn-primary btn-sm">
                    Explore {block.title}
                  </Link>
                </div>

                {/* Small UI preview built from real components, no fake stats */}
                <div
                  className="card-soft"
                  style={{
                    order: idx % 2 === 0 ? 1 : 0,
                    display: "flex",
                    flexDirection: "column",
                    gap: 12,
                  }}
                >
                  {block.id === "home" && (
                    <>
                      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                        <FitRing score={null} />
                        <div>
                          <p className="label-xs">Household Fit</p>
                          <p style={{ fontSize: 14, fontWeight: 600 }}>
                            Computed from non-null open data
                          </p>
                        </div>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                        <span>Clinics within 800 m</span>
                        <span className="source-tag">OpenStreetMap</span>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                        <span>Monthly rent</span>
                        <span className="unavailable-text">Data unavailable</span>
                      </div>
                    </>
                  )}
                  {block.id === "shops" && (
                    <>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span className="label-xs">Confirmed tag: cafe</span>
                        <InferenceBadge source="on_device" />
                      </div>
                      <div style={{ background: "#FFFFFF", border: "1px solid var(--line)", borderRadius: 12, padding: 10 }}>
                        <strong style={{ color: "#8A5608", fontSize: 13 }}>
                          Candidate Site A
                        </strong>
                        <p style={{ fontSize: 12 }}>
                          Template reason built directly from OpenStreetMap counts &amp;
                          transit distance.
                        </p>
                      </div>
                      <p className="unavailable-text">
                        Footfall and rent: data unavailable here
                      </p>
                    </>
                  )}
                  {block.id === "care" && (
                    <>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span className="label-xs">Step-free coverage</span>
                        <span className="source-tag">Older adult profile</span>
                      </div>
                      <p style={{ fontSize: 13 }}>
                        Place 1 or 3 hypothetical clinics to inspect before/after
                        street-node reach and kerb repair priorities.
                      </p>
                      <span className="unavailable-text">
                        Resident counts shown only when 65+ raster is supplied
                      </span>
                    </>
                  )}
                  {block.id === "access" && (
                    <>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span className="label-xs">Accessible vs Shortest</span>
                        <InferenceBadge source={null} manualLabel="Barrier report" />
                      </div>
                      <p style={{ fontSize: 13 }}>
                        Routes avoid steps and steep grades, penalize unmapped surfaces,
                        and include reviewed resident reports via a Beta(2, 1) posterior.
                      </p>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 3. TRUST — No guesses, ever */}
        <section
          id="trust"
          style={{
            background: "var(--surface-soft)",
            borderTop: "1px solid var(--line)",
            borderBottom: "1px solid var(--line)",
            padding: "72px 24px",
          }}
        >
          <div style={{ maxWidth: 1080, margin: "0 auto" }}>
            <p className="label-xs" style={{ marginBottom: 8 }}>
              Trust &amp; provenance
            </p>
            <h2 style={{ fontSize: "clamp(26px, 3.5vw, 38px)", marginBottom: 28 }}>
              No guesses, ever
            </h2>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
                gap: 28,
                alignItems: "start",
              }}
            >
              {/* Four-layer stack */}
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {[
                  {
                    step: "1 · Inputs",
                    detail: "Open data + verified street-level resident reports",
                  },
                  {
                    step: "2 · Engine",
                    detail:
                      "Transparent monotone scoring; missing values left out, never imputed",
                  },
                  {
                    step: "3 · AI",
                    detail:
                      "Listens to your words and explains engine outputs—never invents a number",
                  },
                  {
                    step: "4 · Answers",
                    detail:
                      "Every score shows its source, grain, date, and whether it is estimated",
                  },
                ].map((layer) => (
                  <div key={layer.step} className="card" style={{ padding: 16 }}>
                    <p className="label-xs" style={{ marginBottom: 4 }}>
                      {layer.step}
                    </p>
                    <p style={{ fontSize: 15, color: "var(--ink)", fontWeight: 500 }}>
                      {layer.detail}
                    </p>
                  </div>
                ))}
              </div>

              {/* Provenance table generated from cells.json meta.sources */}
              <div className="card" style={{ padding: 18, overflowX: "auto" }}>
                <p className="label-xs" style={{ marginBottom: 10 }}>
                  Live feed provenance ({DEFAULT_REGION.name})
                </p>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Feed</th>
                      <th>Source</th>
                      <th>Grain</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {DEFAULT_FEED_ROWS.map((row) => {
                      const prov = regionData?.meta.sources[row.key];
                      const isMissing =
                        !prov || prov.source.startsWith("Data unavailable");
                      return (
                        <tr key={row.key}>
                          <td>{row.label}</td>
                          <td>
                            {isMissing ? (
                              <span className="unavailable-text">Data unavailable</span>
                            ) : (
                              prov.source
                            )}
                          </td>
                          <td style={{ fontSize: 12 }}>
                            {prov
                              ? `${prov.grain}${prov.estimated ? " (Estimated)" : ""}`
                              : "unavailable"}
                          </td>
                          <td style={{ fontSize: 12 }}>
                            {prov ? prov.date : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        {/* 4. COMMUNITY LOOP */}
        <section style={{ maxWidth: 1080, margin: "0 auto", padding: "72px 24px" }}>
          <div style={{ maxWidth: 680, marginBottom: 32 }}>
            <p className="label-xs" style={{ marginBottom: 8 }}>
              Community verification
            </p>
            <h2 style={{ fontSize: "clamp(26px, 3.5vw, 38px)" }}>
              Every question makes the streets more truthful
            </h2>
          </div>

          <div
            className="card-soft"
            style={{
              padding: 28,
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: 18,
              alignItems: "center",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="card" style={{ padding: 14 }}>
                <span className="label-xs">1 · Ask</span>
                <p style={{ fontSize: 14 }}>Someone asks where to live, open a shop, or reach care.</p>
              </div>
              <div className="card" style={{ padding: 14 }}>
                <span className="label-xs">2 · Report</span>
                <p style={{ fontSize: 14 }}>They walk the streets and report what blocks them.</p>
              </div>
            </div>

            <div
              style={{
                width: 210,
                height: 210,
                borderRadius: "50%",
                background: "var(--ink)",
                color: "#FFFFFF",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                textAlign: "center",
                padding: 24,
                margin: "0 auto",
                fontFamily: "var(--font-display)",
                fontWeight: 700,
                fontSize: 18,
                lineHeight: 1.25,
              }}
            >
              A street map that walkers keep honest
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="card" style={{ padding: 14 }}>
                <span className="label-xs">3 · Sharpen</span>
                <p style={{ fontSize: 14 }}>Reviewed reports and verifications update the walk graph.</p>
              </div>
              <div className="card" style={{ padding: 14 }}>
                <span className="label-xs">4 · Improve</span>
                <p style={{ fontSize: 14 }}>Every route, care reach score, and repair list gets truer.</p>
              </div>
            </div>
          </div>
        </section>

        {/* 5. FOR TEAMS */}
        <section
          id="for-teams"
          style={{
            background: "var(--surface-soft)",
            borderTop: "1px solid var(--line)",
            borderBottom: "1px solid var(--line)",
            padding: "72px 24px",
          }}
        >
          <div style={{ maxWidth: 1080, margin: "0 auto" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-end",
                gap: 16,
                flexWrap: "wrap",
                marginBottom: 28,
              }}
            >
              <div>
                <p className="label-xs" style={{ marginBottom: 8 }}>
                  For teams
                </p>
                <h2 style={{ fontSize: "clamp(26px, 3.5vw, 38px)" }}>
                  Shared spatial intelligence for decisions that last
                </h2>
              </div>
              <Link href="/methodology" className="btn btn-primary">
                Talk to us
              </Link>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                gap: 16,
              }}
            >
              {TEAM_CARDS.map((card) => (
                <div key={card.team} className="card">
                  <p className="label-xs" style={{ marginBottom: 8 }}>
                    {card.team}
                  </p>
                  <h3 style={{ fontSize: 20 }}>{card.question}</h3>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 6. PRICING */}
        <section
          id="pricing"
          style={{ maxWidth: 1080, margin: "0 auto", padding: "72px 24px" }}
        >
          <p className="label-xs" style={{ marginBottom: 8 }}>
            Pricing
          </p>
          <h2 style={{ fontSize: "clamp(26px, 3.5vw, 38px)", marginBottom: 28 }}>
            Free for residents, custom for teams
          </h2>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))",
              gap: 20,
            }}
          >
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <h3 style={{ fontSize: 24 }}>Free for everyone</h3>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                <li>Personal neighbourhood fit map</li>
                <li>Side-by-side cell comparison</li>
                <li>Step-free accessible routes</li>
                <li>Street barrier reports and verifications</li>
              </ul>
              <div style={{ marginTop: "auto", paddingTop: 10 }}>
                <Link href="/home" className="btn btn-secondary">
                  Start exploring
                </Link>
              </div>
            </div>

            <div
              className="card"
              style={{
                background: "var(--ink)",
                color: "#FFFFFF",
                borderColor: "var(--ink)",
                display: "flex",
                flexDirection: "column",
                gap: 12,
              }}
            >
              <h3 style={{ fontSize: 24, color: "#FFFFFF" }}>Custom for teams</h3>
              <ul style={{ margin: 0, paddingLeft: 18, color: "#E6E8EE" }}>
                <li>Fit scores embedded inside property listings</li>
                <li>Shop and care facility site selection</li>
                <li>Ranked municipal street repair lists</li>
              </ul>
              <div style={{ marginTop: "auto", paddingTop: 10 }}>
                <Link
                  href="/care"
                  className="btn btn-secondary"
                >
                  Explore team tools
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* 7. FINAL CTA ON INK */}
        <section
          style={{
            background: "var(--ink)",
            color: "#FFFFFF",
            padding: "72px 24px",
            textAlign: "center",
          }}
        >
          <div style={{ maxWidth: 760, margin: "0 auto" }}>
            <h2
              style={{
                fontSize: "clamp(28px, 4vw, 42px)",
                color: "#FFFFFF",
                marginBottom: 24,
              }}
            >
              What do you want to know about where?
            </h2>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              {PRODUCTS.map((p) => (
                <Link key={p.id} href={p.href} className="btn btn-secondary">
                  {p.shortName} · {p.question}
                </Link>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* 8. FOOTER */}
      <footer
        style={{
          borderTop: "1px solid var(--line)",
          padding: "48px 24px",
          background: "#FFFFFF",
        }}
      >
        <div
          style={{
            maxWidth: 1080,
            margin: "0 auto",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: 24,
            marginBottom: 32,
          }}
        >
          <div>
            <BrandLogo />
            <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 10 }}>
              One map of the city. Built on open data and resident ground truth.
            </p>
          </div>
          <div>
            <p className="label-xs" style={{ marginBottom: 8 }}>
              Products
            </p>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6, fontSize: 14 }}>
              <li><Link href="/home">BetterPlace Home</Link></li>
              <li><Link href="/shops">BetterPlace Shops</Link></li>
              <li><Link href="/care">BetterPlace Care</Link></li>
              <li><Link href="/access">AccessLens</Link></li>
            </ul>
          </div>
          <div>
            <p className="label-xs" style={{ marginBottom: 8 }}>
              Company
            </p>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6, fontSize: 14 }}>
              <li><Link href="/methodology">Methodology</Link></li>
              <li><Link href="/report">Report a barrier</Link></li>
              <li><a href="#for-teams">For teams</a></li>
              <li><a href="#pricing">Pricing</a></li>
            </ul>
          </div>
          <div>
            <p className="label-xs" style={{ marginBottom: 8 }}>
              Legal &amp; Attribution
            </p>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6, fontSize: 14 }}>
              <li><Link href="/methodology">Open Data Policy</Link></li>
              <li><Link href="/report">Photo Privacy</Link></li>
            </ul>
          </div>
        </div>

        <div
          style={{
            maxWidth: 1080,
            margin: "0 auto",
            paddingTop: 20,
            borderTop: "1px solid var(--line)",
            fontSize: 12,
            color: "var(--muted)",
          }}
        >
          Map &amp; data attribution: OpenStreetMap contributors (ODbL) · OpenFreeMap ·
          Open-Meteo ERA5-Land &amp; CAMS · WorldPop (CC BY 4.0, when population rasters are
          supplied).
        </div>
      </footer>
    </div>
  );
}
