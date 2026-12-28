// @ts-nocheck
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import { Copy, Eye, Pencil, Sparkles, WrapText } from "lucide-react";
import type { DiagnosticItem } from "@/lib/diagnostics";

interface CodeEditorProps {
  path: string;
  value: string;
  onChange: (value: string) => void;
  onSave?: () => void;
  readOnly?: boolean;
  height?: string;
  startEditing?: boolean;
  diagnostics?: DiagnosticItem[];
  onAskAgent?: (selection: {
    text: string;
    startLine: number;
    endLine: number;
  }) => void;
  revealPosition?: { line: number; column?: number; nonce?: number } | null;
}

const LANGUAGE_MAP: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  html: "html",
  htm: "html",
  css: "css",
  scss: "scss",
  less: "less",
  md: "markdown",
  py: "python",
  rb: "ruby",
  go: "go",
  rs: "rust",
  java: "java",
  c: "c",
  cpp: "cpp",
  h: "c",
  hpp: "cpp",
  sh: "shell",
  bash: "shell",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  xml: "xml",
  sql: "sql",
  dockerfile: "dockerfile",
  prisma: "plaintext",
  env: "ini",
  conf: "ini",
  ini: "ini",
  txt: "plaintext",
  log: "plaintext",
};

function getLanguage(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return LANGUAGE_MAP[ext] ?? "plaintext";
}

const THEME_RULES = [
  { token: "comment", foreground: "6a737d", fontStyle: "italic" },
  { token: "keyword", foreground: "ff7b72" },
  { token: "string", foreground: "a5d6ff" },
  { token: "number", foreground: "79c0ff" },
  { token: "type", foreground: "ffa657" },
  { token: "variable", foreground: "e6edf3" },
  { token: "function", foreground: "d2a8ff" },
  { token: "operator", foreground: "ff7b72" },
  { token: "delimiter", foreground: "8b949e" },
];

const THEME_COLORS = {
  "editor.background": "#0a0a0a",
  "editor.foreground": "#e0e0e0",
  "editor.lineHighlightBackground": "#151515",
  "editor.selectionBackground": "#264f78",
  "editor.inactiveSelectionBackground": "#1a3a5c",
  "editorCursor.foreground": "#e0e0e0",
  "editorLineNumber.foreground": "#444444",
  "editorLineNumber.activeForeground": "#888888",
  "editorIndentGuide.background": "#1a1a1a",
  "editorIndentGuide.activeBackground": "#333333",
  "editorWidget.background": "#111111",
  "editorWidget.border": "#333333",
  "editorSuggestWidget.background": "#111111",
  "editorSuggestWidget.border": "#333333",
  "editorSuggestWidget.selectedBackground": "#1a1a1a",
  "minimap.background": "#0a0a0a",
  "scrollbarSlider.background": "#33333380",
  "scrollbarSlider.hoverBackground": "#444444aa",
};

export default function CodeEditor({
  path,
  value,
  onChange,
  onSave,
  readOnly = false,
  height = "100%",
  startEditing = false,
  diagnostics,
  onAskAgent,
  revealPosition,
}: CodeEditorProps) {
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<any>(null);
  // Monaco addCommand closures freeze at mount — call through a ref to stay current.
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const diagnosticsRef = useRef<DiagnosticItem[]>([]);
  diagnosticsRef.current = diagnostics ?? [];
  const applyMarkersRef = useRef<() => void>(() => {});
  const onAskAgentRef = useRef(onAskAgent);
  onAskAgentRef.current = onAskAgent;
  const [mounted, setMounted] = useState(false);
  const [selectionInfo, setSelectionInfo] = useState<{
    text: string;
    startLine: number;
    endLine: number;
  } | null>(null);
  const [kbInset, setKbInset] = useState(0);
  const language = useMemo(() => getLanguage(path), [path]);

  // Mobile keeps Monaco (for highlighting + language features) but Monaco's own
  // selection has no native copy menu, so we show a copy affordance instead.
  // Matches the (max-width:767px) breakpoint used in FocusModeLayout.
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(mq.matches);
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const [wrap, setWrap] = useState(false);

  // On mobile the editor starts read-only so tapping/scrolling to read code
  // doesn't summon the on-screen keyboard. Tapping "Edit" opts into typing.
  const [mobileEdit, setMobileEdit] = useState(false);
  useEffect(() => {
    if (startEditing) {
      setMobileEdit(true);
      if (mounted) editorRef.current?.focus();
    }
  }, [startEditing, mounted]);
  const effectiveReadOnly = readOnly || (isMobile && !mobileEdit);

  // Monaco keeps a hidden <textarea class="inputarea"> that steals focus on tap;
  // `readonly` alone doesn't stop mobile keyboards, but inputmode="none" does.
  // Toggle it with the read-only state so editing still raises the keyboard.
  useEffect(() => {
    const ed = editorRef.current;
    if (!ed) return;
    const ta = ed.getDomNode()?.querySelector<HTMLTextAreaElement>("textarea.inputarea");
    if (!ta) return;
    if (effectiveReadOnly) {
      ta.setAttribute("inputmode", "none");
      ta.blur();
    } else {
      ta.removeAttribute("inputmode");
    }
  }, [effectiveReadOnly, mounted]);

  // Copy the current selection (or whole file if nothing is selected) to the
  // clipboard — the copy step users can't reach via the OS menu on mobile.
  const copySelection = useCallback(async () => {
    const ed = editorRef.current;
    if (!ed) return;
    const model = ed.getModel();
    const sel = ed.getSelection();
    const text =
      sel && !sel.isEmpty() && model
        ? model.getValueInRange(sel)
        : (model?.getValue() ?? "");
    try {
      await navigator.clipboard.writeText(text);
      navigator.vibrate?.(20);
    } catch {
      /* clipboard blocked (insecure context / denied) — no-op */
    }
  }, []);

  // Pad the bottom by the on-screen keyboard's height so the last lines aren't
  // hidden under it (mobile focus mode). visualViewport shrinks when the keyboard
  // opens; border-box makes Monaco's height:100% follow the padded container.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKbInset(inset > 60 ? inset : 0); // ignore tiny toolbar-only shifts
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);

  const handleMount: OnMount = useCallback(
    (editor, monaco) => {
      editorRef.current = editor;
      monacoRef.current = monaco;
      setMounted(true);
      monaco.editor.defineTheme("infinite-dark", {
        base: "vs-dark",
        inherit: true,
        rules: THEME_RULES,
        colors: THEME_COLORS,
      });
      monaco.editor.setTheme("infinite-dark");

      // Ctrl+S / Cmd+S save
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
        onSaveRef.current?.();
      });

      // Alt+Z toggle word wrap (matches VS Code)
      editor.addCommand(monaco.KeyMod.Alt | monaco.KeyCode.KeyZ, () => {
        setWrap((w) => !w);
      });

      editor.onDidChangeModel(() => applyMarkersRef.current());

      editor.onDidChangeCursorSelection(() => {
        const model = editor.getModel();
        const sel = editor.getSelection();
        if (!model || !sel || sel.isEmpty()) {
          setSelectionInfo(null);
          return;
        }
        const text = model.getValueInRange(sel);
        if (!text.trim()) {
          setSelectionInfo(null);
          return;
        }
        setSelectionInfo({
          text,
          startLine: sel.startLineNumber,
          endLine: sel.endLineNumber,
        });
      });

      // Trigger suggest on typing
      editor.updateOptions({
        quickSuggestions: { other: "on", comments: "off", strings: "off" },
        suggestOnTriggerCharacters: true,
        wordBasedSuggestions: "currentDocument",
        tabSize: 2,
        fontSize: 12,
        fontFamily: '"JetBrains Mono", monospace',
        lineHeight: 20,
        minimap: { enabled: false },
        smoothScrolling: true,
        cursorBlinking: "smooth",
        renderLineHighlight: "line",
        scrollBeyondLastLine: false,
        padding: { top: 8, bottom: 8 },
      });
    },
    [onSave],
  );

  // Push diagnostics for this file into Monaco's markers layer.
  useEffect(() => {
    if (!mounted) return;
    const apply = () => {
      const ed = editorRef.current;
      const monaco = monacoRef.current;
      const model = ed?.getModel();
      if (!ed || !monaco || !model) return;
      const markers = diagnosticsRef.current.map((item) => {
        const startLineNumber = Math.max(1, item.line);
        const startColumn = Math.max(1, item.column);
        const endLineNumber = Math.max(startLineNumber, item.endLine ?? startLineNumber);
        const minimumEndColumn =
          endLineNumber === startLineNumber ? startColumn + 1 : 1;
        const endColumn = Math.max(
          minimumEndColumn,
          item.endColumn ?? minimumEndColumn,
        );
        const severity =
          item.severity === "error"
            ? monaco.MarkerSeverity.Error
            : item.severity === "warning"
              ? monaco.MarkerSeverity.Warning
              : item.severity === "info"
                ? monaco.MarkerSeverity.Info
                : monaco.MarkerSeverity.Hint;
        return {
          startLineNumber,
          startColumn,
          endLineNumber,
          endColumn,
          severity,
          message: `${item.source}${item.code ? ` ${item.code}` : ""}: ${item.message}`,
        };
      });
      monaco.editor.setModelMarkers(model, "infinite-diagnostics", markers);
    };
    applyMarkersRef.current = apply;
    apply();
    return () => {
      const ed = editorRef.current;
      const monaco = monacoRef.current;
      const model = ed?.getModel();
      if (monaco && model && !model.isDisposed()) {
        monaco.editor.setModelMarkers(model, "infinite-diagnostics", []);
      }
    };
  }, [mounted, path, diagnostics]);

  useEffect(() => {
    setSelectionInfo(null);
  }, [path]);

  // Reveal a requested line/column (Problems panel, content search, ...).
  useEffect(() => {
    if (!mounted || !revealPosition) return;
    const ed = editorRef.current;
    if (!ed) return;
    const model = ed.getModel();
    if (!model) return;
    const line = Math.max(1, Math.min(revealPosition.line, model.getLineCount()));
    const column = Math.max(
      1,
      Math.min(revealPosition.column ?? 1, model.getLineMaxColumn(line)),
    );
    ed.revealLineInCenter(line);
    ed.setPosition({ lineNumber: line, column });
    const frame = requestAnimationFrame(() => ed.focus());
    return () => cancelAnimationFrame(frame);
  }, [mounted, revealPosition, path]);

  // Long-press to select word on mobile
  useEffect(() => {
    const ed = editorRef.current;
    if (!ed) return;
    const dom = ed.getDomNode();
    if (!dom) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    let selecting = false;
    let startPos: { x: number; y: number } | null = null;

    const clearTimer = () => {
      if (timer) { clearTimeout(timer); timer = null; }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      startPos = { x: touch.clientX, y: touch.clientY };
      selecting = false;

      timer = setTimeout(() => {
        const model = ed.getModel();
        if (!model || !startPos) return;
        const target = ed.getTargetAtClientPoint(startPos.x, startPos.y);
        if (!target?.position) return;
        const word = model.getWordAtPosition(target.position);
        if (word) {
          const { lineNumber } = target.position;
          ed.setSelection(
            new (monacoRef.current as any).Selection(lineNumber, word.startColumn, lineNumber, word.endColumn),
          );
          selecting = true;
          // Haptic feedback if available
          navigator.vibrate?.(30);
        }
      }, 400);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!selecting || e.touches.length !== 1) return;
      e.preventDefault();
      const touch = e.touches[0];
      const target = ed.getTargetAtClientPoint(touch.clientX, touch.clientY);
      if (!target?.position) return;
      const curSel = ed.getSelection();
      if (curSel) {
        ed.setSelection(
          new (monacoRef.current as any).Selection(
            curSel.selectionStartLineNumber,
            curSel.selectionStartColumn,
            target.position.lineNumber,
            target.position.column,
          ),
        );
      }
    };

    const onTouchEnd = () => {
      clearTimer();
      selecting = false;
      startPos = null;
    };

    // Cancel long-press if finger moves too much before timer
    const onTouchMoveCancel = (e: TouchEvent) => {
      if (selecting || !startPos || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dist = Math.hypot(t.clientX - startPos.x, t.clientY - startPos.y);
      if (dist > 10) clearTimer();
    };

    dom.addEventListener("touchstart", onTouchStart, { passive: true });
    dom.addEventListener("touchmove", onTouchMove, { passive: false });
    dom.addEventListener("touchmove", onTouchMoveCancel, { passive: true });
    dom.addEventListener("touchend", onTouchEnd, { passive: true });
    dom.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      clearTimer();
      dom.removeEventListener("touchstart", onTouchStart);
      dom.removeEventListener("touchmove", onTouchMove);
      dom.removeEventListener("touchmove", onTouchMoveCancel);
      dom.removeEventListener("touchend", onTouchEnd);
      dom.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [mounted]);

  const handleChange = useCallback(
    (val: string | undefined) => {
      onChange(val ?? "");
    },
    [onChange],
  );

  return (
    <div
      className="relative h-full touch-auto select-text"
      style={{ boxSizing: "border-box", paddingBottom: kbInset }}
    >
    <Editor
      height={height}
      language={language}
      value={value}
      onChange={handleChange}
      onMount={handleMount}
      theme="vs-dark"
      options={{
        readOnly: effectiveReadOnly,
        domReadOnly: effectiveReadOnly,
        automaticLayout: true,
        wordWrap: wrap ? "on" : "off",
      }}
      loading={
        <div className="flex items-center justify-center h-full text-neutral-500 text-xs">
          Loading editor...
        </div>
      }
    />
    <div className="absolute bottom-3 right-3 z-30 flex items-center gap-2">
      {selectionInfo && onAskAgent && (
        <button
          type="button"
          onClick={() => onAskAgentRef.current?.(selectionInfo)}
          title="Add selection to agent chat"
          aria-label="Ask agent about selection"
          className="flex items-center gap-1.5 rounded-full border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs text-sky-200 shadow-lg backdrop-blur-sm active:bg-sky-500/30"
        >
          <Sparkles size={14} strokeWidth={2} />
          <span>Ask agent</span>
        </button>
      )}
      <button
        type="button"
        onClick={() => setWrap((w) => !w)}
        title="Toggle word wrap (Alt+Z)"
        aria-label="Toggle word wrap"
        aria-pressed={wrap}
        className={`flex size-9 items-center justify-center rounded-full border shadow-lg backdrop-blur-sm active:bg-neutral-600 ${
          wrap
            ? "border-sky-500/50 bg-sky-500/20 text-sky-300"
            : "border-neutral-700 bg-neutral-800/90 text-white"
        }`}
      >
        <WrapText size={16} strokeWidth={2} />
      </button>
      {isMobile && mounted && !readOnly && (
        <button
          type="button"
          onClick={() => setMobileEdit((e) => !e)}
          title={mobileEdit ? "Read-only (tap to edit)" : "Enable editing"}
          aria-label={mobileEdit ? "Switch to read-only" : "Enable editing"}
          aria-pressed={mobileEdit}
          className={`flex size-9 items-center justify-center rounded-full border shadow-lg backdrop-blur-sm active:bg-neutral-600 ${
            mobileEdit
              ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-300"
              : "border-neutral-700 bg-neutral-800/90 text-white"
          }`}
        >
          {mobileEdit ? <Pencil size={16} strokeWidth={2} /> : <Eye size={16} strokeWidth={2} />}
        </button>
      )}
      {isMobile && mounted && (
        <button
          type="button"
          onClick={copySelection}
          title="Copy selection (or whole file)"
          aria-label="Copy selection"
          className="flex items-center gap-1.5 rounded-full border border-neutral-700 bg-neutral-800/90 px-3 py-2 text-xs text-white shadow-lg backdrop-blur-sm active:bg-neutral-600"
        >
          <Copy size={14} strokeWidth={2} />
          Copy
        </button>
      )}
    </div>
    </div>
  );
}
