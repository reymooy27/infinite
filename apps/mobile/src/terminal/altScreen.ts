// Alternate-screen tracking for the mobile terminal.
//
// Full-screen apps (tmux — the default here, vim, less, agent TUIs) switch the
// terminal to the alternate screen, which has no scrollback: libghostty's
// native scroll does nothing there. Desktop terminals turn a wheel gesture into
// input keys ("alternate scroll mode"); this is the mobile equivalent, driven
// from PTY output.

export interface AltScreenState {
  active: boolean;
  /** Carry-over of the last bytes so a sequence split across chunks still matches. */
  tail: string;
}

export function createAltScreenState(): AltScreenState {
  return { active: false, tail: "" };
}

// DEC private modes that switch to the alternate screen: 47, 1047, 1049.
const ALT_SCREEN_SEQ = /\x1b\[\?(?:1049|1047|47)([hl])/g;
const MAX_SEQ_LEN = 8;

/**
 * Feed a chunk of PTY output; returns whether the alternate screen is now active.
 * Mutates `state` (tail + active) so it can be called incrementally.
 */
export function scanAltScreen(state: AltScreenState, chunk: string): boolean {
  const buf = state.tail + chunk;
  ALT_SCREEN_SEQ.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ALT_SCREEN_SEQ.exec(buf)) !== null) {
    state.active = match[1] === "h";
  }
  state.tail = buf.slice(-MAX_SEQ_LEN);
  return state.active;
}

/**
 * Alternate-scroll keys for a drag of `rows` lines: positive = finger dragged
 * down = older content = cursor up. Capped at 10 lines per event.
 */
export function scrollKeys(rows: number): string {
  const count = Math.min(Math.abs(Math.trunc(rows)), 10);
  if (count === 0) return "";
  return (rows > 0 ? "\x1b[A" : "\x1b[B").repeat(count);
}
