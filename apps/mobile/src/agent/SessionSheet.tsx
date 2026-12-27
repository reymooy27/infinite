import { Ionicons } from "@expo/vector-icons";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Text, TextInput } from "@/components/Text";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Sheet } from "@/components/Sheet";
import { theme } from "@/theme";
import { relTime, type OcSession } from "./opencode";

interface SessionSheetProps {
  visible: boolean;
  onClose: () => void;
  sessions: OcSession[];
  busy: Record<string, boolean>;
  activeId: string | null;
  loading?: boolean;
  hits?: Array<OcSession & { snippet?: string | null }>;
  searching?: boolean;
  onSearch?: (query: string) => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onRename?: (id: string, title: string) => void;
}

export const SessionSheet = memo(function SessionSheet({
  visible,
  onClose,
  sessions,
  busy,
  activeId,
  loading = false,
  hits,
  searching = false,
  onSearch,
  onSelect,
  onNew,
  onDelete,
  onRename,
}: SessionSheetProps) {
  const listRef = useRef<any>(null);
  const [query, setQuery] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => (s.title ?? "").toLowerCase().includes(q));
  }, [sessions, query]);

  useEffect(() => {
    if (!onSearch) return;
    const q = query.trim();
    if (q.length < 2) {
      onSearch("");
      return;
    }
    const t = setTimeout(() => onSearch(q), 220);
    return () => clearTimeout(t);
  }, [query, onSearch]);

  const remote = query.trim().length >= 2 && !!onSearch;
  const list = useMemo(() => {
    const base: Array<OcSession & { snippet?: string | null }> = remote
      ? hits ?? []
      : filtered;
    return [...base].sort((a, b) => {
      const aActive = a.id === activeId;
      const bActive = b.id === activeId;
      if (aActive !== bActive) return aActive ? -1 : 1;
      const aBusy = !!busy[a.id];
      const bBusy = !!busy[b.id];
      if (aBusy !== bBusy) return aBusy ? -1 : 1;
      return (
        (b.time?.updated ?? b.time?.created ?? 0) -
        (a.time?.updated ?? a.time?.created ?? 0)
      );
    });
  }, [remote, hits, filtered, activeId, busy]);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      detents={[0.7, 0.95]}
      scrollableRef={listRef}
    >
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>Sessions</Text>
          <Pressable style={styles.newBtn} onPress={onNew} hitSlop={8}>
            <Ionicons name="add" size={16} color={theme.fg} />
            <Text style={styles.newText}>New</Text>
          </Pressable>
          <Pressable onPress={onClose} hitSlop={10} style={styles.close}>
            <Ionicons name="close" size={18} color={theme.fgDim} />
          </Pressable>
        </View>

        <View style={styles.search}>
          <Ionicons name="search" size={14} color={theme.fgDim} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={`Search ${sessions.length} sessions…`}
            placeholderTextColor={theme.fgDim}
            style={styles.searchInput}
          />
        </View>

        {renaming ? (
          <View style={styles.renameBar}>
            <TextInput
              value={renaming.title}
              onChangeText={(title) => setRenaming({ ...renaming, title })}
              autoFocus
              maxLength={120}
              placeholder="Session title"
              placeholderTextColor={theme.fgDim}
              style={styles.searchInput}
              onSubmitEditing={() => {
                if (!onRename) return;
                const next = renaming.title.trim();
                if (next) onRename(renaming.id, next);
                setRenaming(null);
              }}
            />
            <Pressable
              onPress={() => {
                if (!onRename) return;
                const next = renaming.title.trim();
                if (next) onRename(renaming.id, next);
                setRenaming(null);
              }}
              hitSlop={8}
              accessibilityLabel="Save session title"
            >
              <Ionicons name="checkmark" size={17} color={theme.ok} />
            </Pressable>
            <Pressable onPress={() => setRenaming(null)} hitSlop={8} accessibilityLabel="Cancel rename">
              <Ionicons name="close" size={17} color={theme.fgDim} />
            </Pressable>
          </View>
        ) : null}

        <ScrollView
          ref={listRef}
          style={styles.list}
          contentContainerStyle={styles.listBody}
        >
          {list.length === 0 ? (
            <View style={styles.empty}>
              {loading || (remote && searching) ? (
                <ActivityIndicator color={theme.fgDim} />
              ) : (
                <Text style={styles.emptyText}>
                  {remote ? "No match." : sessions.length === 0 ? "No sessions yet." : "No match."}
                </Text>
              )}
            </View>
          ) : (
            list.map((s) => {
              const active = s.id === activeId;
              return (
                <View key={s.id} style={[styles.row, active && styles.rowActive]}>
                  <Pressable style={styles.rowMain} onPress={() => onSelect(s.id)}>
                    {busy[s.id] ? (
                      <ActivityIndicator size="small" color={theme.accent} />
                    ) : (
                      <Ionicons
                        name={active ? "checkmark" : "chatbubble-outline"}
                        size={14}
                        color={active ? theme.ok : theme.fgDim}
                      />
                    )}
                    <View style={styles.rowText}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {s.title || "Untitled"}
                      </Text>
                      {s.snippet ? (
                        <Text style={styles.rowSnippet} numberOfLines={2}>
                          {s.snippet}
                        </Text>
                      ) : null}
                      <Text style={styles.rowMeta}>
                        {relTime(s.time?.updated ?? s.time?.created)}
                      </Text>
                    </View>
                  </Pressable>
                  {onRename ? (
                    <Pressable
                      onPress={() => setRenaming({ id: s.id, title: s.title ?? "" })}
                      hitSlop={10}
                      style={styles.delete}
                      accessibilityLabel={`Rename ${s.title || "session"}`}
                    >
                      <Ionicons name="pencil-outline" size={15} color={theme.fgDim} />
                    </Pressable>
                  ) : null}
                  <Pressable
                    onPress={() => onDelete(s.id)}
                    hitSlop={10}
                    style={styles.delete}
                  >
                    <Ionicons name="trash-outline" size={15} color={theme.fgDim} />
                  </Pressable>
                </View>
              );
            })
          )}
        </ScrollView>
      </View>
    </Sheet>
  );
}, (a, b) =>
  a.visible === b.visible &&
  a.sessions === b.sessions &&
  a.busy === b.busy &&
  a.activeId === b.activeId &&
  a.loading === b.loading &&
  a.hits === b.hits &&
  a.searching === b.searching &&
  Boolean(a.onSearch) === Boolean(b.onSearch) &&
  Boolean(a.onRename) === Boolean(b.onRename)
);

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: theme.pad },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingBottom: 10 },
  title: { color: theme.fg, fontSize: 16, fontWeight: "700", flex: 1 },
  newBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radius,
    backgroundColor: theme.bgElevated,
  },
  newText: { color: theme.fg, fontSize: 12, fontWeight: "600" },
  close: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    borderRadius: theme.radius,
    backgroundColor: theme.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    marginBottom: 8,
  },
  searchInput: { flex: 1, color: theme.fg, paddingVertical: 8, fontSize: 14 },
  renameBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    borderRadius: theme.radius,
    backgroundColor: theme.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.accent,
    marginBottom: 8,
  },
  list: { flex: 1 },
  listBody: { paddingBottom: 24, gap: 4 },
  empty: { paddingVertical: 32, alignItems: "center" },
  emptyText: { color: theme.fgDim, fontSize: 13 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: theme.radius,
  },
  rowActive: { backgroundColor: `${theme.accent}1f` },
  rowMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  rowText: { flex: 1 },
  rowTitle: { color: theme.fg, fontSize: 14 },
  rowSnippet: { color: theme.fgDim, fontSize: 11, marginTop: 2 },
  rowMeta: { color: theme.fgDim, fontSize: 11, marginTop: 2 },
  delete: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
});
