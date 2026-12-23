// @ts-nocheck
import { useCallback } from "react";
import { Copy, Image as ImageIcon, MoreHorizontal } from "lucide-react";
import VoiceInlineButton from "@/components/VoiceInlineButton";
import { useSettingsStore } from "@/stores/useSettingsStore";
import type { QuickBarSlot } from "@/stores/useSettingsStore";

export function QuickBar({
  onSend,
  onTmux,
  onCopy,
  onPaste,
  onPasteImage,
  onVoice,
  onVoicePreview,
  voiceShortcutEvent,
  onToggleDrawer,
  copyFeedback,
  pasteFeedback,
  drawerOpen,
}: {
  onSend: (data: string) => void;
  onTmux: (key: string) => void;
  onCopy: () => void;
  onPaste: () => void;
  onPasteImage: () => void;
  onVoice: (text: string) => void;
  onVoicePreview?: (preview: { committed: string; tentative: string }) => void;
  voiceShortcutEvent?: string;
  onToggleDrawer: () => void;
  copyFeedback: boolean;
  pasteFeedback: boolean;
  drawerOpen: boolean;
}) {
  const slots = useSettingsStore((s) => s.quickBarSlots);

  const press = useCallback(
    (s: QuickBarSlot) => {
      if (navigator.vibrate) navigator.vibrate(10);
      if (s.isTmux) onTmux(s.data);
      else onSend(s.data);
    },
    [onSend, onTmux],
  );

  const btn = "shrink-0 w-12 h-10 flex items-center justify-center rounded-lg bg-neutral-800 active:bg-neutral-600 text-[11px] font-mono text-neutral-300 transition-colors";

  return (
    <div
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      className="flex items-center gap-1 px-2 py-1.5 mr-5 bg-neutral-900/90 backdrop-blur-sm border border-neutral-700 rounded-lg overflow-x-auto scrollbar-hide"
    >
      <VoiceInlineButton
        onText={onVoice}
        onPreview={onVoicePreview}
        shortcutEvent={voiceShortcutEvent}
        iconSize={13}
        className={`${btn} !text-blue-400`}
      />
      {slots.map((s) => (
        <button key={s.label + (s.isTmux ? "-tmux" : "")} onClick={() => press(s)} className={btn}>{s.label}</button>
      ))}
      <button onClick={onCopy} className={btn}>
        {copyFeedback ? <span className="text-green-400 text-[10px]">✓</span> : <Copy size={13} />}
      </button>
      <button onClick={onPaste} className={btn}>
        {pasteFeedback ? <span className="text-green-400 text-[10px]">✓</span> : <span className="text-[10px]">Paste</span>}
      </button>
      <button onClick={onPasteImage} className={btn} title="Pick Image">
        {pasteFeedback ? <span className="text-green-400 text-[10px]">✓</span> : <ImageIcon size={13} />}
      </button>
      <button
        onClick={onToggleDrawer}
        className={`${btn} ${drawerOpen ? "!bg-neutral-600 text-white" : ""}`}
      >
        <MoreHorizontal size={14} />
      </button>
    </div>
  );
}
