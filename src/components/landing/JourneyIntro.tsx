"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import type { NumericFeatureKey, RegionCells } from "@/contracts";
import { JourneyIcon } from "@/components/icons";
import { ALL_NUMERIC_FEATURES } from "@/engine/fit";
import { HOME_PRESETS } from "@/engine/homePresets";
import { SCORING_SPECS } from "@/engine/scoring";
import { invokeAiFeature } from "@/lib/ai/client";
import type { LifeWeightsAiOutput } from "@/lib/ai/validator";
import FitPreview, { type FitMapOverlay } from "./FitPreview";
import { NotConnected } from "./Chapter";

const EXAMPLE = "Two school-age kids, parks nearby, and a quick walk to the train.";
const PRESETS = [
  { id: "family", label: "Young family" },
  { id: "retired", label: "Retired couple" },
  { id: "wheelchair", label: "Wheelchair user" },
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
  const requestCounter = useRef(0);
  const [sentence, setSentence] = useState("");
  const [draft, setDraft] = useState<LifeWeightsAiOutput | null>(null);
  const [applied, setApplied] = useState<LifeWeightsAiOutput | null>(null);
  const [clarifications, setClarifications] = useState<Clarification[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const coverage = useMemo(() => new Set(ALL_NUMERIC_FEATURES.filter(key =>
    region?.cells.some(cell => cell.features[key] != null)
  )), [region]);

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
  }

  function buildMap(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const preset = HOME_PRESETS.find(item => item.sentence === sentence.trim());
    if (preset) {
      setDraft({ weights: preset.weights, hardLimits: preset.hardLimits, followUps: [] });
      setMessage("");
    } else {
      void interpret([]);
    }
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

  return <section id="chapter-city" className="story-screen story-hero-screen" data-story-screen="city" aria-labelledby="fit-hero-title">
    <article className="glass story-hero">
      <p className="story-eyebrow">One living map of Kuala Lumpur</p>
      <h1 id="fit-hero-title">Describe your life. See where in the city fits.</h1>
      <p className="story-hero-intro">Where to live, where to open a shop, and how to get there, scored on open data. Every number shows its source.</p>
      <div className="fit-chips story-personas" role="group" aria-label="Life presets">
        {PRESETS.map(preset => <button className="fit-chip" type="button" key={preset.id}
          onClick={() => choosePreset(preset.id)} disabled={busy}>{preset.label}</button>)}
      </div>
      <form className="fit-prompt" onSubmit={buildMap}>
        <label htmlFor="fit-sentence">Your life, in a sentence</label>
        <textarea id="fit-sentence" rows={2} placeholder={EXAMPLE} required maxLength={1600}
          value={sentence} disabled={busy} onChange={event => editSentence(event.target.value)} />
        <div className="fit-prompt-actions">
          <button type="button" className="story-button story-button-voice" onClick={startVoice} disabled={busy}><JourneyIcon kind="microphone" /> Use voice</button>
          <button type="submit" className="story-button story-button-dark" disabled={!sentence.trim() || busy || !coverage.size}>
            {busy ? "Reading your priorities…" : "Build my map"} <JourneyIcon kind="arrow" />
          </button>
        </div>
      </form>
      {region === null && <p className="fit-note" role="status">Neighbourhood data · <NotConnected /></p>}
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
        <button className="story-button story-button-dark" disabled={busy || answers.some(answer => !answer.trim())}>Continue <JourneyIcon kind="arrow" /></button>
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
        <button className="story-button story-button-dark" disabled={!hasScoredWeight}>Show my fit <JourneyIcon kind="arrow" /></button>
      </form>}
      {applied && <FitPreview region={region} applied={applied} onMapChange={onMapChange} />}
      <a className="story-explore" href="#chapter-home">Or explore the city <JourneyIcon kind="down" /></a>
    </article>
  </section>;
}
