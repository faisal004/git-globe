"use client";

import { useRef, type PointerEvent, type RefObject } from "react";
import type { Stage } from "@/lib/stage";

/** A thumbstick for touch screens. */
export function Stick({ stage, onMove }: { stage: RefObject<Stage>; onMove: () => void }) {
  const knob = useRef<HTMLSpanElement>(null);
  const set = (x: number, y: number, radius = 0) => {
    stage.current.stick = { x, y };
    if (knob.current) knob.current.style.transform = `translate(${x * radius}px, ${y * radius}px)`;
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    const length = Math.max(0.42, Math.hypot(x, y));
    set(x / length, y / length, box.width * 0.3);
    onMove();
  };
  return (
    <div
      className="stick"
      aria-hidden
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        move(event);
      }}
      onPointerMove={move}
      onPointerUp={() => set(0, 0)}
      onPointerCancel={() => set(0, 0)}
      onLostPointerCapture={() => set(0, 0)}
    >
      <span ref={knob} />
    </div>
  );
}
