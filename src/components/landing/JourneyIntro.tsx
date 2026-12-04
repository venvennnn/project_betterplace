"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { NumericFeatureKey, RegionCells } from "@/contracts";
import { JourneyIcon } from "@/components/icons";
import { ALL_NUMERIC_FEATURES } from "@/engine/fit";
import { HOME_PRESETS } from "@/engine/homePresets";
import { SCORING_SPECS } from "@/engine/scoring";
import { invokeAiFeature } from "@/lib/ai/client";
import type { LifeWeightsAiOutput } from "@/lib/ai/validator";
import FitPreview, { type FitMapOverlay } from "./FitPreview";
import "./journey-intro.css";

const EXAMPLE = "Two school-age kids, parks nearby, and a quick walk to the train.";
const PRESETS = [
  { id: "retired", label: "Retired couple" },
  { id: "family", label: "Young family" },
  { id: "wheelchair", label: "Wheelchair user" },
] as const;
const STEPS = [
  ["You describe it", "Tell us what matters in your own words or use your voice. Start with whatever you already know."],
  ["AI shows what it understood", "Check and edit your priorities and limits. If an important detail is unclear, BetterPlace asks a follow-up."],
  ["The engine does the maths", "BetterPlace scores each area using its mapped data. Explore the scores and see which features contributed."],
];
const TOOLS = [
  { id: "home", icon: "home", href: "/home", label: "Home", title: "Where should we live?", text: "Find neighbourhoods that fit your priorities and compare the trade-offs." },
  { id: "access", icon: "walk", href: "/access", label: "AccessLens", title: "Can I get there step-free?", text: "Compare walking, wheelchair, pram and older-adult routes with community-reported barriers." },
  { id: "care", icon: "care", href: "/care", label: "Care", title: "Who can’t reach care?", text: "See where older residents struggle to reach clinics and what changes would help." },
  { id: "shops", icon: "shop", href: "/shops", label: "Shops", title: "Where’s the gap for my shop?", text: "Look for neighbourhoods with nearby transit and fewer competing shops." },
] as const;

type Clarification = { question: string; answer: string };
type Speech = {
  lang: string;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onerror: () => void;
  start: () => void;
};

export default function JourneyIntro({ region, onMapChange }: {
  region?: RegionCells | null;
  onMapChange: (overlay: FitMapOverlay) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const requestCounter = useRef(0);
  const [sentence, setSentence] = useState(EXAMPLE);
  const [draft, setDraft] = useState<LifeWeightsAiOutput | null>(null);
  const [applied, setApplied] = useState<LifeWeightsAiOutput | null>(null);
  const [clarifications, setClarifications] = useState<Clarification[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const coverage = useMemo(() => new Set(ALL_NUMERIC_FEATURES.filter(key =>
    region?.cells.some(cell => cell.features[key] != null)
  )), [region]);

  useEffect(() => {
    if (!root.current || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("fit-intro-entered");
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.12 });
    root.current.querySelectorAll("[data-fit-reveal]").forEach(section => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  function editSentence(value: string) {
    requestCounter.current++;
    setBusy(false);
    setSentence(value);
    setDraft(null);
    setClarifications([]);
    setAnswers([]);
    setMessage("");
  }

  function startVoice() {
    const browser = window as Window & { SpeechRecognition?: new () => Speech; webkitSpeechRecognition?: new () => Speech };
    const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Recognition) {
      setMessage("Voice input is unavailable in this browser. You can type your description.");
      return;
    }
    try {
      const recognition = new Recognition();
      recognition.lang = "en-MY";
      recognition.onresult = event => {
        const transcript = event.results[0]?.[0]?.transcript;
        if (transcript) editSentence(transcript);
      };
      recognition.onerror = () => setMessage("Voice input didn’t come through. Try again or type your description.");
      recognition.start();
    } catch {
      setMessage("Voice input could not start. You can type your description.");
    }
  }

  async function interpret(nextClarifications: Clarification[]) {
    if (!sentence.trim() || busy) return;
    const request = ++requestCounter.current;
    setBusy(true);
    setMessage("");
    const result = await invokeAiFeature<LifeWeightsAiOutput>("life_weights", {
      input: {
        sentence: sentence.trim(),
        clarifications: nextClarifications,
        scoredFeatures: Array.from(coverage, feature => ({ feature, meaning: SCORING_SPECS[feature].label })),
      },
      cloudOnly: true,
    });
    if (request !== requestCounter.current) return;

    if (result.validationPassed && result.data) {
      setDraft(result.data);
      setClarifications(nextClarifications);
      setAnswers(result.data.followUps.map(() => ""));
    } else {
      setMessage("The AI couldn’t read your description right now. Try again or choose a preset.");
    }
    setBusy(false);
  }

  function choosePreset(id: (typeof PRESETS)[number]["id"]) {
    const preset = HOME_PRESETS.find(item => item.id === id);
    if (!preset) return;
    editSentence(preset.sentence);
    setDraft({ weights: preset.weights, hardLimits: preset.hardLimits, followUps: [] });
  }

  function updateWeight(feature: NumericFeatureKey, value: number) {
    setDraft(current => current ? { ...current, weights: { ...current.weights, [feature]: value } } : null);
  }

  function applyFit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    setApplied({
      ...draft,
      hardLimits: draft.hardLimits.filter(limit => coverage.has(limit.feature)),
    });
    if (window.matchMedia("(max-width: 680px)").matches) {
      requestAnimationFrame(() => document.getElementById("fit-map")?.scrollIntoView({ block: "start" }));
    }
  }

  const weights = Object.entries(draft?.weights ?? {}) as [NumericFeatureKey, number][];
  const unscored = Array.from(new Set([
    ...(draft?.unscored ?? []),
    ...weights.filter(([key, weight]) => weight > 0 && !coverage.has(key)).map(([key]) => SCORING_SPECS[key].label),
    ...(draft?.hardLimits ?? []).filter(limit => !coverage.has(limit.feature)).map(limit => limit.label),
  ]));
  const hasScoredWeight = weights.some(([key, weight]) => weight > 0 && coverage.has(key));

  return <div id="chapter-city" className="fit-intro" ref={root}>
    <section className="fit-hero" aria-labelledby="fit-hero-title" data-fit-reveal>
      <div className="fit-hero-content">
        <p className="fit-kicker">Neighbourhood fit, in your own words</p>
        <h1 id="fit-hero-title">Describe the life you want. See where in the city fits.</h1>
        <p className="fit-lead">Turn your priorities into a personal map of Kuala Lumpur. Compare what’s nearby and see the open data behind your fit score.</p>
        <form className="fit-prompt" onSubmit={event => { event.preventDefault(); void interpret([]); }}>
          <label htmlFor="fit-sentence">Your life, in a sentence</label>
          <textarea id="fit-sentence" rows={3} placeholder={EXAMPLE} required maxLength={1600}
            value={sentence} disabled={busy} onChange={event => editSentence(event.target.value)} />
          <div className="fit-prompt-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={startVoice} disabled={busy}>Use voice</button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={!sentence.trim() || busy || !coverage.size}>
              {busy ? "Reading your priorities…" : "Build my map"} <JourneyIcon kind="arrow" />
            </button>
          </div>
        </form>
        <div className="fit-chips" aria-label="Fit presets">
          {PRESETS.map(preset => <button className="fit-chip" type="button" key={preset.id}
            onClick={() => choosePreset(preset.id)} disabled={busy}>{preset.label}</button>)}
        </div>
        {!region?.cells.length && <p className="fit-note" role="status">{region === undefined ? "Loading neighbourhood data…" : "Neighbourhood data could not load."}</p>}
        {message && <p className="fit-note" role="status">{message}</p>}
        {!!draft?.followUps.length && <form className="fit-review" onSubmit={event => {
          event.preventDefault();
          void interpret([...clarifications, ...draft.followUps.map((question, index) => ({ question, answer: answers[index]?.trim() ?? "" }))]);
        }}>
          <h2>A little more detail</h2>
          {draft.followUps.map((question, index) => <label className="fit-question" key={question}>
            {question}
            <input type="text" required maxLength={400} value={answers[index] ?? ""} disabled={busy}
              onChange={event => setAnswers(values => values.map((value, i) => i === index ? event.target.value : value))} />
          </label>)}
          <button className="btn btn-primary btn-sm" disabled={busy || answers.some(answer => !answer.trim())}>Continue <JourneyIcon kind="arrow" /></button>
        </form>}
        {draft && !draft.followUps.length && <form className="fit-review" onSubmit={applyFit}>
          <h2>Review your priorities</h2>
          {weights.filter(([key]) => coverage.has(key)).map(([key, weight]) => <label key={key} className="fit-weight">
            <span>{SCORING_SPECS[key].label}</span>
            <input type="number" min={0} max={100} value={Math.round(weight * 100)}
              onChange={event => updateWeight(key, Math.max(0, Math.min(100, Number(event.target.value))) / 100)} /> %
          </label>)}
          {draft.hardLimits.filter(limit => coverage.has(limit.feature)).map((limit, index) => <div key={`${limit.feature}-${index}`} className="fit-limit">
            <span>{limit.label}</span>
            <button type="button" className="fit-chip" aria-label={`Remove limit ${limit.label}`} onClick={() => setDraft({
              ...draft, hardLimits: draft.hardLimits.filter(item => item !== limit),
            })}>Remove</button>
          </div>)}
          {!!unscored.length && <p className="fit-note">Outside this map’s coverage: {unscored.join(", ")}.</p>}
          {!hasScoredWeight && <p className="fit-note">Add a mapped priority such as clinics, schools, parks or walking distance to rail.</p>}
          <button className="btn btn-primary btn-sm" disabled={!hasScoredWeight}>Show my fit <JourneyIcon kind="arrow" /></button>
        </form>}
      </div>
      {applied && <FitPreview region={region} applied={applied} onMapChange={onMapChange} />}
    </section>

    <div className="fit-guide" data-fit-reveal>
      <div className="fit-section-inner">
        <section className="fit-explainer" aria-labelledby="fit-explainer-title">
          <p className="fit-kicker">How it works</p>
          <h2 id="fit-explainer-title">AI that listens. An engine that counts.</h2>
          <p className="fit-lead">Gemini translates what matters to you into priorities. The scoring engine uses those priorities to compare places using open data.</p>
          <ol className="fit-steps">
            {STEPS.map(([title, description], index) => <li key={title}>
              <span className="fit-step-number" aria-hidden="true">{index + 1}</span>
              <h3>{title}</h3><p>{description}</p>
            </li>)}
          </ol>
          <p className="fit-callout">Fit scores use mapped features with a source and date. Gaps in coverage stay out of the score.</p>
        </section>

        <section className="fit-products" aria-labelledby="fit-products-title">
          <p className="fit-kicker">One engine, four questions</p>
          <h2 id="fit-products-title">Every question about where, answered the same honest way.</h2>
          <div className="fit-products-grid">
            {TOOLS.map(tool => <Link href={tool.href} key={tool.id} className={`fit-product fit-product-${tool.id}`}>
              <span className="fit-product-label"><JourneyIcon kind={tool.icon} /> {tool.label}</span>
              <h3>{tool.title}</h3>
              <p>{tool.text}</p>
              <span className="fit-product-open"><span>Open {tool.label}</span> <JourneyIcon kind="arrow" /></span>
            </Link>)}
          </div>
        </section>
      </div>
    </div>
  </div>;
}
