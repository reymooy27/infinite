import { getBrowserId } from "./browserId";
import type { TerminalTab } from "../types";

export interface TerminalConnection {
  readonly id: number;
  readonly name: string;
}

export type TerminalLaunch =
  | { readonly kind: "manage"; readonly connections: readonly TerminalConnection[] }
  | { readonly kind: "open"; readonly connection: TerminalConnection }
  | { readonly kind: "pick"; readonly connections: readonly TerminalConnection[] };

export function resolveTerminalLaunch(
  connections: readonly TerminalConnection[],
): TerminalLaunch {
  if (connections.length === 0) return { kind: "manage", connections };
  if (connections.length === 1) {
    const [connection] = connections;
    if (connection) return { kind: "open", connection };
  }
  return { kind: "pick", connections };
}

export function buildTerminalWindow(connection: TerminalConnection) {
  const tabId = getBrowserId("tab-");
  const tab: TerminalTab = {
    id: tabId,
    label: "Tab 1",
    connectionId: connection.id,
  };

  return {
    tabId,
    metadata: {
      connectionId: connection.id,
      title: connection.name,
      tabs: [tab],
      activeTabId: tabId,
    },
  };
}