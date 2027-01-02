export function pickSessionToRestore<Thread extends { updatedAt: string }, Session extends {
  time?: { updated?: number };
}>(threads: Thread[], sessions: Session[]) {
  const thread = [...threads].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
  if (thread) return { thread };

  const session = [...sessions].sort(
    (a, b) => (b.time?.updated ?? 0) - (a.time?.updated ?? 0),
  )[0];
  return session ? { session } : undefined;
}
