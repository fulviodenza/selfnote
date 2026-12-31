/**
 * "Share link analytics" bottom sheet (docs/features/share-analytics.md §5).
 * Strict parity with web's ShareAnalyticsPanel, adapted to React Native.
 *
 * Opened from the editor's Share action. Lists every share link for the current
 * document with its view count and last-viewed relative time ("Never" when the
 * link has never been resolved), each with a Copy button for the `/shared/:id`
 * URL. Fetches on open; pull-to-refresh re-runs listShares. Creating a link
 * prepends the new (0-view) row and copies its URL, matching web. Gated to
 * owners/editors — the Share entry point is already hidden for viewers.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import { api, type ShareAnalytics } from "../api";
import { getSettings } from "../settings";
import { fonts, radius, shadow, sizing, spacing } from "../theme";
import type { Palette, TypeRoles } from "../theme";
import { useTheme } from "../theme-context";
import { relativeTime } from "../components/history/format";
import { Button, Sheet, useToast } from "../ui";
import { Feather } from "@expo/vector-icons";

/** The web origin that serves `/shared/:id` (strip the trailing `/api`). */
function shareOrigin(): string {
  return getSettings().apiUrl.replace(/\/api\/?$/, "");
}

/**
 * The link to hand to someone. The API returns an absolute `url` when the
 * instance has a public share address (SHARE_BASE_URL); that one is used as is.
 * A relative one (e.g. "/shared/uuid") is joined to the server in Settings.
 */
function absoluteShareUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return `${shareOrigin()}${url}`;
}

export function ShareAnalyticsSheet({
  docId,
  onClose,
}: {
  docId: string;
  onClose: () => void;
}) {
  const { colors, type } = useTheme();
  const styles = useMemo(() => makeStyles(colors, type), [colors, type]);
  const toast = useToast();
  const [shares, setShares] = useState<ShareAnalytics[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [revoking, setRevoking] = useState(false);
  const busy = creating || revoking || refreshing || loading;
  const revoke = (id?: string) => {
    Alert.alert(
      id ? "Revoke this link?" : "Revoke all links?",
      "This disables access through the selected links and deletes their view history.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Revoke",
          style: "destructive",
          onPress: async () => {
            setRevoking(true);
            try {
              if (id) await api.revokeShare(id);
              else await api.revokeAllShares(docId);
              setShares((prev) => id ? prev.filter((s) => s.id !== id) : []);
              toast(id ? "Link revoked." : "All links revoked.");
            } catch {
              toast("Couldn’t revoke access. Refresh to check the links.");
            } finally {
              setRevoking(false);
            }
          },
        },
      ],
    );
  };

  // Fetch analytics on open (and via pull-to-refresh); no live polling.
  const load = useCallback(
    async (mode: "initial" | "refresh") => {
      if (mode === "refresh") setRefreshing(true);
      else setLoading(true);
      try {
        const res = await api.listShares(docId);
        setShares(res.shares);
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message.slice(0, 120) : "Couldn't load share links.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [docId],
  );

  useEffect(() => {
    load("initial");
  }, [load]);

  const copy = useCallback(
    async (share: ShareAnalytics) => {
      await Clipboard.setStringAsync(absoluteShareUrl(share.url));
      toast("Share link copied.");
    },
    [toast],
  );

  // Create a link, prepend the new (0-view) row, and copy its URL — matching web.
  const create = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const s = await api.createShare(docId, "rw");
      const row: ShareAnalytics = {
        id: s.id,
        doc_id: s.doc_id,
        mode: s.mode,
        url: s.url,
        view_count: s.view_count ?? 0,
        last_viewed_at: s.last_viewed_at ?? null,
        expires_at: null,
        created_at: new Date().toISOString(),
      };
      setShares((prev) => [row, ...prev.filter((x) => x.id !== row.id)]);
      await Clipboard.setStringAsync(absoluteShareUrl(row.url));
      toast("Share link created and copied.");
    } catch (e) {
      toast(e instanceof Error ? e.message.slice(0, 120) : "Couldn't create a share link.");
    } finally {
      setCreating(false);
    }
  };

  return (
    // The Modal lifts the sheet above the editor WebView; the sheet is ui/Sheet.
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <Sheet title="Share links" onClose={onClose} scroll={false}>

          {loading ? (
            <ActivityIndicator color={colors.accent} style={styles.loading} />
          ) : (
            <FlatList
              data={shares}
              keyExtractor={(s) => s.id}
              style={styles.list}
              contentContainerStyle={[styles.listContent, shares.length === 0 && styles.emptyContainer]}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => !busy && load("refresh")}
                  tintColor={colors.accent}
                />
              }
              ListEmptyComponent={
                <Text style={[type.meta, styles.empty]}>
                  {error ?? "No share links yet. Create one to start sharing this note."}
                </Text>
              }
              renderItem={({ item }) => (
                <View>
                  <ShareRow share={item} onCopy={() => copy(item)} />
                  <Button variant="destructive" label="Revoke link" disabled={busy} onPress={() => revoke(item.id)} />
                </View>
              )}
            />
          )}

          {shares.length > 1 && (
            <Button variant="destructive" label="Revoke all links" disabled={busy} onPress={() => revoke()} />
          )}
          <Button label="Create share link" onPress={create} loading={creating} disabled={busy} />
      </Sheet>
    </Modal>
  );
}

/**
 * One share link as a sheet row: the whole row copies the URL (DESIGN.md §5,
 * sheets are lists). Mode badge, the URL, then views and last-viewed below.
 */
function ShareRow({ share, onCopy }: { share: ShareAnalytics; onCopy: () => void }) {
  const { colors, type } = useTheme();
  const styles = useMemo(() => makeStyles(colors, type), [colors, type]);
  const lastViewed = share.last_viewed_at ? relativeTime(share.last_viewed_at) : "Never";
  const views = `${share.view_count} view${share.view_count === 1 ? "" : "s"}`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Copy share link, ${share.mode === "rw" ? "can edit" : "read only"}, ${views}`}
      onPress={onCopy}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed ? colors.hover : "transparent" },
      ]}
    >
      <View style={styles.rowBody}>
        <View style={styles.rowTop}>
          <Text style={[styles.badge, share.mode === "rw" && styles.badgeRw]}>{share.mode}</Text>
          <Text style={[type.body, styles.url]} numberOfLines={1}>
            {absoluteShareUrl(share.url)}
          </Text>
        </View>
        <Text style={type.meta}>
          {views} · Last viewed {lastViewed}
        </Text>
      </View>
      <Feather name="copy" size={20} color={colors.inkSoft} />
    </Pressable>
  );
}

const makeStyles = (colors: Palette, type: TypeRoles) =>
  StyleSheet.create({
    loading: { alignSelf: "center", paddingVertical: spacing.xl },
    // Widened by the rows' bleed so the pressed tint is not clipped.
    list: { maxHeight: 360, marginHorizontal: -spacing.md },
    listContent: { paddingHorizontal: spacing.md },
    emptyContainer: { paddingVertical: spacing.xl },
    empty: { textAlign: "center", color: colors.inkSoft },
    // A SheetItem's shape (52, no border, pressed tint), two lines tall.
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      minHeight: sizing.row,
      paddingVertical: spacing.sm,
      marginHorizontal: -spacing.md,
      paddingHorizontal: spacing.md,
      borderRadius: radius.sm,
    },
    rowBody: { flex: 1, gap: spacing.xs },
    rowTop: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    badge: {
      ...type.meta,
      color: colors.inkSoft,
      backgroundColor: colors.surfaceSunken,
      borderRadius: radius.full,
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      overflow: "hidden",
      fontFamily: fonts.sansSemiBold,
    },
    badgeRw: { color: colors.accent, backgroundColor: colors.accentWash },
    url: { flex: 1, color: colors.ink },
  });
