"use client";

import React, { useEffect, useState } from "react";
import type {
  BarrierReport,
  BarrierSeverity,
  BarrierType,
  InferenceSource,
  PedestrianGraph,
} from "@/contracts";
import { snapToNearestEdge } from "@/engine/routing/dijkstra";
import { invokeAiFeature } from "@/lib/ai/client";
import {
  BARRIER_AFFECT_OPTIONS,
  BARRIER_SEVERITIES,
  BARRIER_TYPES,
  type BarrierParseAiOutput,
} from "@/lib/ai/validator";
import { blurFacesInBrowser, resizePhotoForAnalysis } from "@/lib/faceBlur";
import { fetchRegionGraph } from "@/lib/regionData";
import { submitBarrierReport } from "@/lib/reportsStore";
import { DEFAULT_REGION } from "@/regions";
import InferenceBadge from "./InferenceBadge";

interface BarrierReportFlowProps {
  initialLng?: number;
  initialLat?: number;
  graph?: PedestrianGraph | null;
  onSubmitted?: (report: BarrierReport) => void;
}

const AFFECT_LABELS: Record<string, string> = {
  wheelchair: "Wheelchair users",
  pram: "People with prams",
  older_adult: "Older adults",
  vision: "People with low vision",
  walking: "People walking",
};

function photoDataUrl(photo: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(photo);
  });
}

export default function BarrierReportFlow({
  initialLng = DEFAULT_REGION.centre[0],
  initialLat = DEFAULT_REGION.centre[1],
  graph: providedGraph,
  onSubmitted,
}: BarrierReportFlowProps) {
  const [graph, setGraph] = useState<PedestrianGraph | null>(
    providedGraph ?? null
  );
  const [rawText, setRawText] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoAnalysisOptIn, setPhotoAnalysisOptIn] = useState(false);
  const [offerUnblurred, setOfferUnblurred] = useState(false);
  const [optInPhotoUpload, setOptInPhotoUpload] = useState(false);
  const [blurWarning, setBlurWarning] = useState<string | null>(null);

  const [aiSource, setAiSource] = useState<InferenceSource>(null);
  const [parsing, setParsing] = useState(false);
  const [parseMessage, setParseMessage] = useState<string | null>(null);

  // Editable review form state (step 3)
  const [barrierType, setBarrierType] =
    useState<BarrierType>("missing_ramp");
  const [severity, setSeverity] = useState<BarrierSeverity>("high");
  const [description, setDescription] = useState("");
  const [affects, setAffects] = useState<string[]>(["wheelchair", "pram"]);
  const [uncertainFields, setUncertainFields] = useState<string[]>([]);
  const [confidence, setConfidence] = useState<number | null>(null);

  const [lng, setLng] = useState(initialLng);
  const [lat, setLat] = useState(initialLat);
  const [snappedEdgeId, setSnappedEdgeId] = useState<string | null>(null);
  const [snapDistM, setSnapDistM] = useState<number | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<string | null>(null);

  useEffect(() => {
    setLng(initialLng);
    setLat(initialLat);
  }, [initialLng, initialLat]);

  useEffect(() => {
    if (providedGraph !== undefined) {
      setGraph(providedGraph);
      return;
    }
    fetchRegionGraph(DEFAULT_REGION.id).then(({ data }) => {
      if (data) setGraph(data);
    });
  }, [providedGraph]);

  // Step 4: snap to nearest graph edge whenever coordinates or graph change
  useEffect(() => {
    if (!graph) {
      setSnappedEdgeId(null);
      setSnapDistM(null);
      return;
    }
    const snapped = snapToNearestEdge(graph, lng, lat);
    if (snapped) {
      setSnappedEdgeId(snapped.edgeId);
      setSnapDistM(snapped.distanceM);
    }
  }, [graph, lng, lat]);

  function handleVoice() {
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (e: {
          results: ArrayLike<ArrayLike<{ transcript: string }>>;
        }) => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (e: {
          results: ArrayLike<ArrayLike<{ transcript: string }>>;
        }) => void;
        start: () => void;
      };
    };
    const Speech = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Speech) {
      setParseMessage("Voice recognition is not supported in this browser.");
      return;
    }
    const rec = new Speech();
    rec.lang = "en-US";
    rec.onresult = (e) => {
      const t = e.results?.[0]?.[0]?.transcript;
      if (t) setRawText(t);
    };
    rec.start();
  }

  function handleUseGps() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setParseMessage("Geolocation is unavailable in this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLng(Math.round(pos.coords.longitude * 1e6) / 1e6);
        setLat(Math.round(pos.coords.latitude * 1e6) / 1e6);
      },
      () => {
        setParseMessage("Could not read GPS location.");
      }
    );
  }

  async function handleAnalyzeReport(photo?: File, allowUnblurred = false) {
    if (!rawText.trim() && !photo) {
      setParseMessage("Describe the barrier or choose to analyse your photo.");
      return;
    }
    setParsing(true);
    setParseMessage(null);
    setOfferUnblurred(false);

    try {
      let imageBase64: string | undefined;
      if (photo) {
        const prepared = allowUnblurred
          ? await resizePhotoForAnalysis(photo)
          : await blurFacesInBrowser(photo);
        if (!prepared.ok || !prepared.blob) {
          setParseMessage(allowUnblurred
            ? prepared.reason ?? "Could not open the photo."
            : "This browser couldn’t blur faces. You can use a photo without identifiable people or enter the details below.");
          setOfferUnblurred(!allowUnblurred);
          return;
        }
        imageBase64 = await photoDataUrl(prepared.blob);
      }

      const res = await invokeAiFeature<BarrierParseAiOutput>("barrier_parse", {
        input: { text: rawText.trim() },
        imageBase64,
        imageMimeType: imageBase64 ? "image/jpeg" : undefined,
        cloudOnly: !!photo,
      });
      if (!res.data || !res.validationPassed) {
        setParseMessage(photo
          ? "The photo couldn’t be analysed right now. Try again or fill in the report below."
          : "AI parsing is unavailable right now. You can fill in the report below.");
        if (!photo && rawText.trim() && !description.trim()) setDescription(rawText.trim());
        return;
      }

      setBarrierType(res.data.barrierType);
      setSeverity(res.data.severity);
      setDescription(res.data.description);
      setAffects(res.data.affects);
      setUncertainFields(res.data.uncertainFields);
      setConfidence(res.data.confidence);
      setAiSource(res.inferenceSource);
      setParseMessage(photo ? "Photo analysed. Review the suggested details below." : null);
    } catch {
      setParseMessage("Could not read the photo. Try a JPEG, PNG or WebP image.");
    } finally {
      setParsing(false);
    }
  }

  function toggleAffect(val: string) {
    setAffects((prev) =>
      prev.includes(val) ? prev.filter((v) => v !== val) : [...prev, val]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (parsing || submitting) return;
    if (!description.trim()) {
      setSubmitResult("Please enter a short description before submitting.");
      return;
    }

    setSubmitting(true);
    setBlurWarning(null);
    setSubmitResult(null);

    let blurredBlob: Blob | null = null;
    if (photoFile && optInPhotoUpload) {
      const blur = await blurFacesInBrowser(photoFile);
      if (!blur.ok || !blur.blob) {
        setBlurWarning(
          blur.reason ||
            "Face blurring failed; photo was NOT uploaded. Submitting report without photo."
        );
      } else {
        blurredBlob = blur.blob;
      }
    }

    const res = await submitBarrierReport(
      {
        region: DEFAULT_REGION.id,
        lng,
        lat,
        edge_id: snappedEdgeId,
        barrier_type: barrierType,
        severity,
        description: description.trim(),
        affects,
        uncertain_fields: uncertainFields,
        confidence,
        photo_url: null,
      },
      blurredBlob
    );

    setSubmitting(false);
    setSubmitResult(res.statusMessage);
    onSubmitted?.(res.report);
  }

  return (
    <form
      onSubmit={handleSubmit}
      style={{ display: "flex", flexDirection: "column", gap: 14 }}
    >
      {/* Step 1: Photo, voice, or text */}
      <div className="card-soft" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span className="label-xs">1 · Photo, voice, or text</span>
          <InferenceBadge source={aiSource} manualLabel="Filled in by you" />
        </div>

        <label htmlFor="barrier-raw-text" className="sr-only">
          Describe the street barrier
        </label>
        <textarea
          id="barrier-raw-text"
          rows={3}
          value={rawText}
          onChange={(e) => {
            setRawText(e.target.value);
            if (!description) setDescription(e.target.value);
          }}
          placeholder="For example: High kerb with no ramp at the crossing outside the clinic."
          style={{
            width: "100%",
            padding: 10,
            borderRadius: 12,
            border: "1px solid var(--line)",
            background: "#FFFFFF",
            fontSize: 14,
          }}
        />

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void handleAnalyzeReport(photoAnalysisOptIn ? photoFile ?? undefined : undefined)}
            disabled={parsing}
          >
            {parsing ? "Analysing…" : photoFile && photoAnalysisOptIn ? "Analyse photo" : "Structure with AI"}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleVoice}
          >
            Voice
          </button>
          <label
            htmlFor="barrier-photo"
            className="btn btn-secondary btn-sm"
            style={{ cursor: "pointer" }}
          >
            {photoFile ? photoFile.name.slice(0, 18) : "Attach photo"}
            <input
              id="barrier-photo"
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              disabled={parsing || submitting}
              onChange={(e) => {
                const next = e.target.files?.[0];
                if (!next) return;
                setPhotoFile(next);
                setOptInPhotoUpload(false);
                setOfferUnblurred(false);
                setParseMessage(null);
                if (photoAnalysisOptIn) void handleAnalyzeReport(next);
              }}
            />
          </label>
        </div>

        <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12 }}>
          <input
            type="checkbox"
            checked={photoAnalysisOptIn}
            disabled={parsing || submitting}
            onChange={(e) => {
              setPhotoAnalysisOptIn(e.target.checked);
              setOfferUnblurred(false);
              if (e.target.checked && photoFile) void handleAnalyzeReport(photoFile);
            }}
          />
          <span>Analyse attached photos with Gemini. Your browser tries to blur faces before sending a photo for analysis.</span>
        </label>

        {offerUnblurred && photoFile && photoAnalysisOptIn && (
          <button type="button" className="btn btn-secondary btn-sm" disabled={parsing || submitting}
            onClick={() => void handleAnalyzeReport(photoFile, true)}>
            Send this photo to Gemini without face blurring
          </button>
        )}

        {photoFile && (
          <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12 }}>
            <input
              type="checkbox"
              checked={optInPhotoUpload}
              disabled={parsing || submitting}
              onChange={(e) => setOptInPhotoUpload(e.target.checked)}
            />
            <span>Include the photo in the submitted report. This requires successful face blurring in your browser.</span>
          </label>
        )}

        {parseMessage && (
          <p className="unavailable-text" role="status">
            {parseMessage}
          </p>
        )}
      </div>

      {/* Step 2 & 3: Review and edit structured fields */}
      <fieldset disabled={parsing || submitting} className="card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10, margin: 0, minWidth: 0 }}>
        <span className="label-xs">2 · Review &amp; edit barrier details</span>
        {uncertainFields.length > 0 && <p style={{ fontSize: 13 }}>
          Double-check {uncertainFields.join(", ")} before submitting.
        </p>}

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div>
            <label htmlFor="barrier-type" className="label-xs" style={{ display: "block", marginBottom: 4 }}>
              Barrier type
            </label>
            <select
              id="barrier-type"
              value={barrierType}
              onChange={(e) => setBarrierType(e.target.value as BarrierType)}
              style={{
                width: "100%",
                padding: 8,
                borderRadius: 10,
                border: "1px solid var(--line)",
                background: "#FFFFFF",
              }}
            >
              {BARRIER_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="barrier-severity" className="label-xs" style={{ display: "block", marginBottom: 4 }}>
              Severity
            </label>
            <select
              id="barrier-severity"
              value={severity}
              onChange={(e) => setSeverity(e.target.value as BarrierSeverity)}
              style={{
                width: "100%",
                padding: 8,
                borderRadius: 10,
                border: "1px solid var(--line)",
                background: "#FFFFFF",
              }}
            >
              {BARRIER_SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="barrier-description" className="label-xs" style={{ display: "block", marginBottom: 4 }}>
            Description
          </label>
          <input
            id="barrier-description"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Clear summary of what blocks the street"
            style={{
              width: "100%",
              padding: "8px 10px",
              borderRadius: 10,
              border: "1px solid var(--line)",
            }}
          />
        </div>

        <div>
          <span className="label-xs" style={{ display: "block", marginBottom: 4 }}>
            Affects
          </span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {BARRIER_AFFECT_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                className={`btn btn-sm ${
                  affects.includes(opt) ? "btn-primary" : "btn-secondary"
                }`}
                aria-pressed={affects.includes(opt)}
                onClick={() => toggleAffect(opt)}
              >
                {AFFECT_LABELS[opt]}
              </button>
            ))}
          </div>
        </div>

        {/* Step 4: Location & Edge Snap */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 8, alignItems: "end" }}>
          <div>
            <label htmlFor="barrier-lng" className="label-xs" style={{ display: "block", marginBottom: 4 }}>
              Longitude
            </label>
            <input
              id="barrier-lng"
              type="number"
              step="0.00001"
              value={lng}
              onChange={(e) => setLng(Number(e.target.value))}
              style={{
                width: "100%",
                padding: 8,
                borderRadius: 10,
                border: "1px solid var(--line)",
              }}
            />
          </div>
          <div>
            <label htmlFor="barrier-lat" className="label-xs" style={{ display: "block", marginBottom: 4 }}>
              Latitude
            </label>
            <input
              id="barrier-lat"
              type="number"
              step="0.00001"
              value={lat}
              onChange={(e) => setLat(Number(e.target.value))}
              style={{
                width: "100%",
                padding: 8,
                borderRadius: 10,
                border: "1px solid var(--line)",
              }}
            />
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleUseGps}
          >
            Use GPS
          </button>
        </div>

        <p style={{ fontSize: 12, color: "var(--muted)" }}>
          {snappedEdgeId
            ? `Snapped to street edge ${snappedEdgeId} (${snapDistM} m away)`
            : "Street edge snap: graph unavailable here (point saved with coordinates)."}
        </p>

        {blurWarning && (
          <p className="unavailable-text" role="status">
            {blurWarning}
          </p>
        )}

        <button
          type="submit"
          className="btn btn-primary"
          disabled={submitting}
        >
          {submitting ? "Submitting..." : "Submit for review"}
        </button>

        {submitResult && (
          <p
            role="status"
            style={{ fontSize: 13, fontWeight: 600, color: "var(--ink)" }}
          >
            {submitResult}
          </p>
        )}
      </fieldset>
    </form>
  );
}
