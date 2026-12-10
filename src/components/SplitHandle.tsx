// @ts-nocheck
import { useRef } from "react";

const MIN = 0.2;
const MAX = 0.8;
const DEFAULT = 0.55;
const STEP = 0.02;

const clamp = (r: number) => Math.min(MAX, Math.max(MIN, r));

// Vertical drag handle between two flex panes. It writes a --split CSS variable
// onto the parent container imperatively while dragging (no re-render per
// move); the parent's panes read it via `width: calc(var(--split) * 100%)`.
// Committing to the persisted store happens once on pointer-up.
export default function SplitHandle({
  containerRef,
  ratio,
  onChange,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  ratio: number;
  onChange: (value: number) => void;
}) {
  const draggingRef = useRef(false);
  const lastRef = useRef(ratio);

  const setRatio = (value: number) => {
    lastRef.current = value;
    containerRef.current?.style.setProperty("--split", String(value));
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    draggingRef.current = true;
    lastRef.current = ratio;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggingRef.current) return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width) return;
    setRatio(clamp((e.clientX - rect.left) / rect.width));
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    onChange(lastRef.current);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      onChange(clamp(ratio - STEP));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      onChange(clamp(ratio + STEP));
    }
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panels"
      aria-valuemin={Math.round(MIN * 100)}
      aria-valuemax={Math.round(MAX * 100)}
      aria-valuenow={Math.round(ratio * 100)}
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onKeyDown={handleKeyDown}
      onDoubleClick={() => onChange(DEFAULT)}
      title="Drag to resize (double-click to reset)"
      className="hidden md:flex w-1.5 shrink-0 cursor-col-resize touch-none items-center justify-center bg-neutral-800 hover:bg-blue-500 transition-colors"
    >
      <div className="h-8 w-0.5 rounded-full bg-neutral-600" />
    </div>
  );
}
