export const AGENT_PROMPT_EVENT = "infinite-agent-prompt";

export interface AgentPromptDetail {
  text: string;
  scopeId?: string;
  send?: boolean;
}

export function dispatchAgentPrompt(detail: AgentPromptDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<AgentPromptDetail>(AGENT_PROMPT_EVENT, { detail }),
  );
}

function fenceFor(text: string): string {
  let longest = 3;
  for (const match of text.matchAll(/`+/g)) {
    if (match[0].length >= longest) longest = match[0].length + 1;
  }
  return "`".repeat(longest);
}

function stripTrailingNewlines(text: string): string {
  return text.replace(/(?:\r?\n)+$/, "");
}

export function formatCodeSelectionPrompt(input: {
  path: string;
  text: string;
  startLine: number;
  endLine: number;
}): string {
  const range =
    input.startLine === input.endLine
      ? `line ${input.startLine}`
      : `lines ${input.startLine}-${input.endLine}`;
  const body = stripTrailingNewlines(input.text);
  const fence = fenceFor(body);
  return `Context from ${input.path} (${range}):\n\n${fence}\n${body}\n${fence}\n\n`;
}

export function formatSearchMatchPrompt(input: {
  path: string;
  line: number;
  text: string;
}): string {
  const body = stripTrailingNewlines(input.text);
  const fence = fenceFor(body);
  return `Context from ${input.path}:${input.line}:\n\n${fence}\n${body}\n${fence}\n\n`;
}
