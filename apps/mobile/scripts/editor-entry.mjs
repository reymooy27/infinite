import { basicSetup, EditorView } from "codemirror";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { markdown } from "@codemirror/lang-markdown";
import { json } from "@codemirror/lang-json";

const post = (msg) => {
  if (window.ReactNativeWebView) {
    window.ReactNativeWebView.postMessage(JSON.stringify(msg));
  }
};

function langFor(path) {
  const ext = (path.split(".").pop() || "").toLowerCase();
  switch (ext) {
    case "ts":
    case "tsx":
      return javascript({ typescript: true, jsx: ext === "tsx" });
    case "js":
    case "jsx":
    case "mjs":
    case "cjs":
      return javascript({ jsx: ext === "jsx" });
    case "py":
      return python();
    case "md":
    case "markdown":
      return markdown();
    case "json":
      return json();
    default:
      return [];
  }
}

const dark = EditorView.theme(
  {
    "&": { color: "#e0e0e0", backgroundColor: "#0a0a0a", height: "100%" },
    ".cm-content": {
      fontFamily: "monospace",
      fontSize: "13px",
      caretColor: "#e0e0e0",
    },
    ".cm-scroller": { overflow: "auto" },
    "&.cm-focused": { outline: "none" },
    ".cm-gutters": {
      backgroundColor: "#0a0a0a",
      color: "#5a5a5a",
      border: "none",
    },
    ".cm-activeLine": { backgroundColor: "#161616" },
    ".cm-activeLineGutter": { backgroundColor: "#161616" },
  },
  { dark: true },
);

let view = null;
let pending = null;
let timer = null;

function scheduleChange(value) {
  pending = value;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    if (pending !== null) {
      post({ type: "change", value: pending });
      pending = null;
    }
  }, 150);
}

function openDoc(path, value) {
  if (view) view.destroy();
  view = new EditorView({
    doc: value,
    extensions: [
      basicSetup,
      EditorView.lineWrapping,
      dark,
      langFor(path),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) scheduleChange(u.state.doc.toString());
      }),
    ],
    parent: document.getElementById("editor"),
  });
}

const onMessage = (event) => {
  let msg;
  try {
    msg = JSON.parse(event.data);
  } catch {
    return;
  }
  if (msg.type === "open") openDoc(msg.path || "", msg.value || "");
  else if (msg.type === "editable" && view) {
    view.dispatch({ effects: EditorView.editable.of(Boolean(msg.value)) });
  } else if (msg.type === "focus" && view) {
    view.focus();
  }
};

document.addEventListener("message", onMessage);
window.addEventListener("message", onMessage);

post({ type: "ready" });
