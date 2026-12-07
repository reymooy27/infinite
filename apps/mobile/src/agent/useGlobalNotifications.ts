import { useEffect, useRef } from "react";
import EventSource from "react-native-sse";
import { opencodeApi } from "@/api/endpoints";
import { clearAttention, markAttention, reconcileQuestionAttention } from "./attention";
import { ocErrorMessage, toQuestion } from "./opencode";
import { notify, shouldNotify } from "./notify";
import { useAppStore } from "@/stores/useAppStore";

interface AgentEvent {
  type?: string;
  properties?: Record<string, unknown>;
}

const RESCAN_MS = 10000;
const DEDUPE_CAP = 512;

// Subscribes to every running project's event stream (not just the active one)
// so questions, permission prompts and finished/failed turns notify on the
// phone regardless of which project the app is currently showing.
export function useGlobalNotifications(): void {
  const fetchProjects = useAppStore((s) => s.fetchProjects);
  const projects = useAppStore((s) => s.projects);
  const projectsRef = useRef(projects);
  projectsRef.current = projects;

  useEffect(() => {
    void fetchProjects();
  }, [fetchProjects]);

  useEffect(() => {
    const sources = new Map<string, EventSource>();
    const retries = new Map<string, ReturnType<typeof setTimeout>>();
    const busy = new Set<string>();
    const seenQuestion = new Set<string>();
    const seenPermission = new Set<string>();
    let closed = false;

    const nameOf = (projectId: string) =>
      projectsRef.current.find((p) => p.id === projectId)?.name || "OpenCode";

    const markSeen = (set: Set<string>, key: string) => {
      if (set.size > DEDUPE_CAP) set.clear();
      set.add(key);
    };

    const handle = (projectId: string, raw: string | null) => {
      if (!raw) return;
      let data: AgentEvent;
      try {
        data = JSON.parse(raw) as AgentEvent;
      } catch {
        return;
      }
      const type = data.type ?? "";
      const props = data.properties ?? {};
      const sid = String(props.sessionID ?? "");
      const key = `${projectId}:${sid}`;

      if (type === "session.status") {
        const st = props.status as { type?: string } | undefined;
        if (sid && st?.type && st.type !== "idle") busy.add(key);
        return;
      }
      if (type === "session.idle") {
        if (sid && busy.delete(key) && shouldNotify())
          void notify(nameOf(projectId), "Sesi — selesai", {
            projectId,
            sessionId: sid,
          });
        return;
      }
      if (type === "session.error") {
        if (sid && busy.delete(key) && shouldNotify())
          void notify(
            nameOf(projectId),
            `Sesi — gagal: ${ocErrorMessage(props.error) || "berhenti"}`,
            { projectId, sessionId: sid },
          );
        return;
      }
      if (
        type === "question.replied" ||
        type === "question.rejected" ||
        type === "question.v2.replied" ||
        type === "question.v2.rejected" ||
        type === "permission.replied" ||
        type === "permission.v2.replied"
      ) {
        if (sid) clearAttention(sid);
        return;
      }
      if (
        type === "permission.asked" ||
        type === "permission.v2.asked" ||
        type === "permission.updated"
      ) {
        const id = String(props.id ?? "");
        if (!id) return;
        if (sid) markAttention(projectId, sid, "permission");
        const pkey = `${projectId}:${id}`;
        if (seenPermission.has(pkey)) return;
        markSeen(seenPermission, pkey);
        if (!shouldNotify()) return;
        const patterns = [props.patterns, props.resources].flatMap((x) =>
          Array.isArray(x) ? x.map(String) : [],
        );
        const label = String(props.permission ?? props.action ?? "permission");
        void notify(nameOf(projectId), `Butuh izin: ${`${label} ${patterns.join(" ")}`.trim()}`, {
          projectId,
          sessionId: sid || undefined,
        });
        return;
      }
      if (type === "question.asked" || type === "question.v2.asked") {
        const q = toQuestion(props);
        if (!q) return;
        markAttention(projectId, q.sessionID, "question");
        const qkey = `${projectId}:${q.requestID}`;
        if (seenQuestion.has(qkey)) return;
        markSeen(seenQuestion, qkey);
        if (!shouldNotify()) return;
        const first = q.questions[0];
        void notify(nameOf(projectId), first?.question || first?.header || "Ada pertanyaan", {
          projectId,
          sessionId: q.sessionID || undefined,
        });
      }
    };

    const connect = (projectId: string) => {
      if (closed || sources.has(projectId)) return;
      const es = new EventSource(opencodeApi.eventUrl(projectId));
      sources.set(projectId, es);
      es.addEventListener("message", (ev) => handle(projectId, ev.data));
      es.addEventListener("error", () => {
        es.close();
        sources.delete(projectId);
        if (!closed)
          retries.set(projectId, setTimeout(() => connect(projectId), RESCAN_MS));
      });
    };

    const disconnect = (projectId: string) => {
      sources.get(projectId)?.close();
      sources.delete(projectId);
      const r = retries.get(projectId);
      if (r) {
        clearTimeout(r);
        retries.delete(projectId);
      }
    };

    const reconcile = async () => {
      for (const p of projectsRef.current) {
        if (closed) return;
        let running = false;
        try {
          running = (await opencodeApi.status(p.id)).running;
        } catch {
          running = false;
        }
        if (closed) return;
        if (running) {
          connect(p.id);
          try {
            const list = await opencodeApi.questions(p.id);
            if (closed) return;
            const pending = new Set(
              (Array.isArray(list) ? list : [])
                .map((q) => String(q.sessionID ?? ""))
                .filter(Boolean),
            );
            reconcileQuestionAttention(p.id, pending);
          } catch {}
        } else {
          disconnect(p.id);
        }
      }
    };

    void reconcile();
    const timer = setInterval(() => void reconcile(), RESCAN_MS);

    return () => {
      closed = true;
      clearInterval(timer);
      for (const r of retries.values()) clearTimeout(r);
      for (const es of sources.values()) es.close();
      sources.clear();
    };
  }, []);
}
