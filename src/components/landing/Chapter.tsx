import Link from "next/link";
import type { ReactNode } from "react";
import { JourneyIcon } from "@/components/icons";
import type { ChapterConfig } from "./chapters";

export function NotConnected() {
  return <span className="story-missing">Not connected yet</span>;
}

export default function Chapter({ chapter, metric, context, source }: {
  chapter: ChapterConfig;
  metric: string | null | undefined;
  context?: ReactNode;
  source: string;
}) {
  return <section
    id={`chapter-${chapter.id}`}
    className={`story-screen story-theme-${chapter.color}`}
    aria-labelledby={`chapter-title-${chapter.id}`}
    data-story-screen={chapter.id}
  >
    {"previousAnchor" in chapter && <span id={chapter.previousAnchor} className="story-anchor" aria-hidden="true" />}
    <article className="glass story-chapter">
      <p className="story-eyebrow">{chapter.number} · {chapter.name}</p>
      <h2 id={`chapter-title-${chapter.id}`}>{chapter.title}</h2>
      <p className="story-chapter-description">{chapter.body}</p>
      <div className="story-metric" aria-busy={metric === undefined}>
        {metric === undefined
          ? <span className="story-shimmer" aria-label="Loading chapter metric" role="status" />
          : <p className="story-metric-value">{metric ?? <NotConnected />}</p>}
        {metric !== undefined && context && <p className="story-metric-context">{context}</p>}
      </div>
      <Link href={chapter.href} className="story-button story-button-dark">Open {chapter.name} <JourneyIcon kind="arrow" /></Link>
      <p className="story-source">{source}</p>
    </article>
  </section>;
}
