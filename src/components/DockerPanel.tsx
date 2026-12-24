// @ts-nocheck

import { useEffect } from "react";
import DockerManager from "@/apps/DockerManager";
import { useDockerStore } from "@/stores/useDockerStore";

export default function DockerPanel() {
  const open = useDockerStore((s) => s.open);
  const connectionId = useDockerStore((s) => s.connectionId);
  const closePanel = useDockerStore((s) => s.closePanel);
  const setConnectionId = useDockerStore((s) => s.setConnectionId);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePanel();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, closePanel]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Docker manager"
      className="fixed inset-0 z-[10060] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm md:p-6"
    >
      <button
        type="button"
        aria-label="Close Docker panel"
        className="absolute inset-0"
        onClick={closePanel}
      />
      <aside className="relative flex h-full max-h-[90dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-950 shadow-2xl">
        <DockerManager
          connectionId={connectionId ?? undefined}
          onClose={closePanel}
          onConnectionChange={setConnectionId}
        />
      </aside>
    </div>
  );
}
