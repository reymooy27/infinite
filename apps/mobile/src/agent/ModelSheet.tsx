import { Ionicons } from "@expo/vector-icons";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { HARNESS_IDS, HARNESS_LABELS, type HarnessId } from "@infinite/shared";
import { Text, TextInput } from "@/components/Text";
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Sheet } from "@/components/Sheet";
import { theme } from "@/theme";
import {
  getBookmarks,
  getLastUsed,
  toggleBookmark,
} from "./modelPrefs";
import type { OcModel } from "./opencode";

interface ModelSheetProps {
  visible: boolean;
  onClose: () => void;
  models: OcModel[];
  loading?: boolean;
  selected: OcModel | null;
  selectedVariant?: string;
  onSelect: (model: OcModel) => void;
  onSelectVariant: (variant?: string) => void;
  harness: HarnessId;
  onSelectHarness: (harness: HarnessId) => void;
}

export const ModelSheet = memo(function ModelSheet({
  visible,
  onClose,
  models,
  loading = false,
  selected,
  selectedVariant,
  onSelect,
  onSelectVariant,
  harness,
  onSelectHarness,
}: ModelSheetProps) {
  const listRef = useRef<FlatList<OcModel>>(null);
  const [query, setQuery] = useState("");
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [lastUsed, setLastUsed] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!visible) return;
    let live = true;
    void Promise.all([getBookmarks(), getLastUsed()]).then(([b, l]) => {
      if (!live) return;
      setBookmarks(b);
      setLastUsed(l);
    });
    return () => {
      live = false;
    };
  }, [visible]);

  const bookmarked = useMemo(() => new Set(bookmarks), [bookmarks]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? models.filter(
          (m) =>
            m.label.toLowerCase().includes(q) ||
            (m.name ?? "").toLowerCase().includes(q) ||
            m.providerName.toLowerCase().includes(q),
        )
      : models;
    return [...list].sort((a, b) => {
      const aSelected = selected?.label === a.label;
      const bSelected = selected?.label === b.label;
      if (aSelected !== bSelected) return aSelected ? -1 : 1;
      const aBookmarked = bookmarked.has(a.label);
      const bBookmarked = bookmarked.has(b.label);
      if (aBookmarked !== bBookmarked) return aBookmarked ? -1 : 1;
      const aLast = lastUsed[a.label] ?? 0;
      const bLast = lastUsed[b.label] ?? 0;
      if (aLast !== bLast) return bLast - aLast;
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return (
        a.providerName.localeCompare(b.providerName) ||
        a.label.localeCompare(b.label)
      );
    });
  }, [models, query, selected, bookmarked, lastUsed]);

  const onToggleBookmark = async (label: string) => {
    const added = await toggleBookmark(label);
    setBookmarks((prev) =>
      added ? [...prev, label] : prev.filter((x) => x !== label),
    );
  };

  const variants = selected?.variants ?? [];

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      detents={[0.7, 0.95]}
      scrollableRef={listRef}
    >
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>Model</Text>
          {loading ? <ActivityIndicator size="small" color={theme.fgDim} /> : null}
          <Pressable
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close model picker"
            style={styles.close}
          >
            <Ionicons name="close" size={18} color={theme.fgDim} />
          </Pressable>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.harnessScroll}
          contentContainerStyle={styles.harnessBar}
        >
          {HARNESS_IDS.map((h) => (
            <Pressable
              key={h}
              onPress={() => {
                if (h === harness) return;
                onSelectHarness(h);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: harness === h }}
              style={[styles.harnessTab, harness === h && styles.harnessTabActive]}
            >
              <Text
                style={[
                  styles.harnessTabText,
                  harness === h && styles.harnessTabTextActive,
                ]}
              >
                {HARNESS_LABELS[h]}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <View style={styles.search}>
          <Ionicons name="search" size={14} color={theme.fgDim} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={`Search ${models.length} models…`}
            placeholderTextColor={theme.fgDim}
            autoCapitalize="none"
            style={styles.searchInput}
          />
        </View>

        {variants.length > 0 ? (
          <View style={styles.variantsWrap}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.variantsScroll}
              contentContainerStyle={styles.variants}
            >
              <Pressable
                onPress={() => {
                  onSelectVariant(undefined);
                  onClose();
                }}
                accessibilityRole="button"
                accessibilityLabel="Default variant"
                accessibilityState={{ selected: !selectedVariant }}
                style={[styles.chip, !selectedVariant && styles.chipActive]}
              >
                <Text style={[styles.chipText, !selectedVariant && styles.chipTextActive]}>
                  default
                </Text>
              </Pressable>
              {variants.map((v) => (
                <Pressable
                  key={v}
                  onPress={() => {
                    onSelectVariant(v);
                    onClose();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Variant ${v}`}
                  accessibilityState={{ selected: selectedVariant === v }}
                  style={[styles.chip, selectedVariant === v && styles.chipActive]}
                >
                  <Text
                    style={[styles.chipText, selectedVariant === v && styles.chipTextActive]}
                  >
                    {v}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        <FlatList
          ref={listRef}
          style={styles.list}
          data={filtered}
          keyExtractor={(m) => m.label}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={14}
          windowSize={7}
          contentContainerStyle={styles.listBody}
          renderItem={({ item: m }) => {
            const active =
              selected?.providerID === m.providerID && selected?.modelID === m.modelID;
            const isBookmarked = bookmarked.has(m.label);
            return (
              <View style={[styles.row, active && styles.rowActive]}>
                <Pressable
                  style={styles.rowMain}
                  onPress={() => {
                    onSelect(m);
                    onClose();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${m.name || m.modelID}, ${m.providerName}`}
                  accessibilityState={{ selected: active }}
                >
                  <Ionicons
                    name={active ? "checkmark-circle" : "ellipse-outline"}
                    size={16}
                    color={active ? theme.ok : theme.fgDim}
                  />
                  <View style={styles.rowText}>
                    <Text style={styles.rowLabel} numberOfLines={1}>
                      {m.name || m.modelID}
                      {m.isDefault ? "  ★" : ""}
                    </Text>
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {m.providerName} · {m.modelID}
                    </Text>
                  </View>
                </Pressable>
                <Pressable
                  onPress={() => void onToggleBookmark(m.label)}
                  hitSlop={8}
                  style={styles.star}
                  accessibilityRole="button"
                  accessibilityLabel={
                    isBookmarked ? `Remove bookmark ${m.label}` : `Bookmark ${m.label}`
                  }
                >
                  <Ionicons
                    name={isBookmarked ? "star" : "star-outline"}
                    size={16}
                    color={isBookmarked ? theme.warn : theme.fgDim}
                  />
                </Pressable>
              </View>
            );
          }}
        />
      </View>
    </Sheet>
  );
}, (a, b) =>
  a.visible === b.visible &&
  a.models === b.models &&
  a.loading === b.loading &&
  a.selected === b.selected &&
  a.selectedVariant === b.selectedVariant &&
  a.harness === b.harness
);

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: theme.pad },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingBottom: 10 },
  title: { color: theme.fg, fontSize: 16, fontWeight: "700", flex: 1 },
  close: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  harnessScroll: { flexGrow: 0, flexShrink: 0 },
  harnessBar: { flexDirection: "row", gap: 4, paddingBottom: 10 },
  harnessTab: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  harnessTabActive: { backgroundColor: theme.bg },
  harnessTabText: { color: theme.fgDim, fontSize: 12 },
  harnessTabTextActive: { color: theme.fg },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    borderRadius: theme.radius,
    backgroundColor: theme.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
  },
  searchInput: { flex: 1, color: theme.fg, paddingVertical: 8, fontSize: 14 },
  variantsWrap: { height: 42, flexGrow: 0, flexShrink: 0 },
  variantsScroll: { flexGrow: 0 },
  variants: { gap: 6, alignItems: "center", paddingVertical: 6 },
  chip: {
    height: 36,
    justifyContent: "center",
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bg,
  },
  chipActive: { borderColor: theme.accent, backgroundColor: `${theme.accent}1f` },
  chipText: { color: theme.fgDim, fontSize: 12 },
  chipTextActive: { color: theme.accent, fontWeight: "600" },
  list: { flex: 1, marginTop: 8 },
  listBody: { paddingBottom: 24 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: theme.radius,
    marginBottom: 3,
  },
  rowActive: { backgroundColor: `${theme.accent}1f` },
  rowMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  rowText: { flex: 1 },
  rowLabel: { color: theme.fg, fontSize: 13 },
  rowMeta: { color: theme.fgDim, fontSize: 11, marginTop: 2 },
  star: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
});