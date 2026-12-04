"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { JourneyIcon } from "@/components/icons";

type Offset = { x: number; y: number };
const origin = { x: 0, y: 0 };

export default function DraggableJourneyCard({ className = "", children }: { className?: string; children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; x: number; y: number; offset: Offset } | null>(null);
  const [offset, setOffset] = useState(origin);

  useEffect(() => {
    const reset = () => setOffset(origin);
    window.addEventListener("resize", reset);
    return () => window.removeEventListener("resize", reset);
  }, []);

  function move(next: Offset) {
    const bounds = card.current?.getBoundingClientRect();
    const scene = card.current?.parentElement?.getBoundingClientRect();
    if (!bounds || !scene) return;
    const header = document.querySelector(".app-header")?.getBoundingClientRect().bottom ?? 0;
    const left = Math.max(8, scene.left);
    const right = Math.min(window.innerWidth - 8, scene.right);
    const top = Math.max(header + 8, scene.top);
    const bottom = Math.min(window.innerHeight - 56, scene.bottom);
    const clamp = (value: number, min: number, max: number) => min <= max ? Math.max(min, Math.min(value, max)) : value;
    setOffset({
      x: clamp(next.x, left - bounds.left + offset.x, right - bounds.right + offset.x),
      y: clamp(next.y, top - bounds.top + offset.y, Math.max(
        top - bounds.top + offset.y, bottom - bounds.bottom + offset.y,
      )),
    });
  }

  return (
    <div ref={card} className={`journey-card ${className}`} style={{ translate: `${offset.x}px ${offset.y}px` }}>
      <button
        type="button"
        className="journey-drag-handle"
        aria-label="Move card"
        title="Drag or use arrow keys to move. Double-click or press Home to reset."
        onPointerDown={event => {
          if (event.button !== 0 || drag.current) return;
          drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, offset };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          const start = drag.current;
          if (start?.pointer !== event.pointerId) return;
          move({ x: start.offset.x + event.clientX - start.x, y: start.offset.y + event.clientY - start.y });
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onDoubleClick={() => setOffset(origin)}
        onKeyDown={event => {
          const directions: Record<string, Offset> = {
            ArrowLeft: { x: -16, y: 0 }, ArrowRight: { x: 16, y: 0 },
            ArrowUp: { x: 0, y: -16 }, ArrowDown: { x: 0, y: 16 },
          };
          const step = directions[event.key];
          if (event.key === "Home" || event.key === "Escape") {
            event.preventDefault();
            setOffset(origin);
          } else if (step) {
            event.preventDefault();
            move({ x: offset.x + step.x, y: offset.y + step.y });
          }
        }}
      >
        <JourneyIcon kind="grip" />
      </button>
      {children}
    </div>
  );
}
