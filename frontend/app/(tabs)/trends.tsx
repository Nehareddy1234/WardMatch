import { useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { api, TrendBrief } from '@/src/api';
import { showToast, errorMessage } from '@/src/toast';
import { C, SP, F } from '@/src/theme';

function timeAgo(iso?: string): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (isNaN(then)) return '';
  const mins = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

const SOURCE_LABEL: Record<string, string> = {
  'local': 'Offline guide — not live trends',
  'rss+ai': 'Live fashion press, AI-distilled',
  'rss': 'Live fashion press',
  'ai': 'AI stylist knowledge',
};

export default function Trends() {
  const router = useRouter();
  const [brief, setBrief] = useState<TrendBrief | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [styling, setStyling] = useState(false);

  const load = useCallback(async (refresh: boolean) => {
    if (refresh) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      setBrief(await api.getTrends(refresh));
    } catch (e) {
      setError(errorMessage(e));
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useFocusEffect(useCallback(() => {
    load(false);
  }, [load]));

  const styleMyCloset = async () => {
    setStyling(true);
    try {
      const o = await api.generateOutfit(brief?.source === 'local' ? 'casual everyday' : 'an on-trend look', undefined, brief?.source !== 'local');
      router.push(`/outfit/${o.id}`);
    } catch (e) {
      showToast(errorMessage(e));
    }
    setStyling(false);
  };

  return (
    <SafeAreaView style={s.root} edges={['top']} testID="trends-screen">
      <View style={s.header}>
        <View style={{ flex: 1 }}>
          <Text style={s.eyebrow}>{brief?.source === 'local' ? 'OFFLINE STYLE GUIDE' : 'THE TREND REPORT'}</Text>
          <Text style={s.title}>{brief?.source === 'local' ? 'Style ideas.' : "What's trending."}</Text>
        </View>
        <Pressable
          onPress={() => load(true)}
          disabled={loading || refreshing}
          style={s.refreshBtn}
          hitSlop={10}
          testID="trends-refresh-btn"
        >
          <Feather name="refresh-cw" size={16} color={C.onSurface} />
        </Pressable>
      </View>

      {loading ? (
        <View style={s.center}>
          <ActivityIndicator color={C.brand} />
          <Text style={s.loadingTxt}>Loading style ideas…</Text>
        </View>
      ) : error ? (
        <View style={s.center}>
          <Feather name="alert-triangle" size={28} color={C.error} />
          <Text style={s.errorTxt}>{error}</Text>
          <Pressable style={s.retryBtn} onPress={() => load(true)} testID="trends-retry-btn">
            <Text style={s.retryTxt}>TRY AGAIN</Text>
          </Pressable>
        </View>
      ) : brief ? (
        <ScrollView
          contentContainerStyle={{ padding: SP.xl, paddingBottom: 140 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={C.brand} />}
        >
          <View style={s.metaRow}>
            <Text style={s.meta}>{SOURCE_LABEL[brief.source] || 'Trend digest'}</Text>
            {!!brief.generated_at && <Text style={s.meta}>· {timeAgo(brief.generated_at)}</Text>}
          </View>

          {!!brief.season && <Text style={s.season}>{brief.season.toUpperCase()}</Text>}
          <Text style={s.headline}>{brief.headline}</Text>

          {brief.colors.length > 0 && (
            <View style={s.section}>
              <Text style={s.sectionTitle}>TRENDING COLORS</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: SP.md }}>
                {brief.colors.map(c => (
                  <View key={c.hex + c.name} style={s.swatchCard} testID={`trend-color-${c.hex}`}>
                    <View style={[s.swatch, { backgroundColor: c.hex }]} />
                    <Text style={s.swatchName} numberOfLines={1}>{c.name}</Text>
                    <Text style={s.swatchHex}>{c.hex.toUpperCase()}</Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          )}

          {brief.themes.length > 0 && (
            <View style={s.section}>
              <Text style={s.sectionTitle}>THEMES</Text>
              <View style={{ gap: SP.md }}>
                {brief.themes.map((t, i) => (
                  <View key={`${t.name}-${i}`} style={s.themeCard} testID={`trend-theme-${i}`}>
                    <Text style={s.themeName}>{t.name}</Text>
                    {!!t.description && <Text style={s.themeDesc}>{t.description}</Text>}
                  </View>
                ))}
              </View>
            </View>
          )}

          {brief.silhouettes.length > 0 && (
            <View style={s.section}>
              <Text style={s.sectionTitle}>SILHOUETTES & KEY PIECES</Text>
              <View style={s.chipWrap}>
                {brief.silhouettes.map((x, i) => (
                  <View key={`${x}-${i}`} style={s.chip}>
                    <Text style={s.chipText}>{x}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {brief.styling_notes.length > 0 && (
            <View style={s.section}>
              <Text style={s.sectionTitle}>HOW TO WEAR IT</Text>
              <View style={{ gap: SP.md }}>
                {brief.styling_notes.map((n, i) => (
                  <View key={i} style={s.noteRow}>
                    <Text style={s.noteIdx}>{String(i + 1).padStart(2, '0')}</Text>
                    <Text style={s.noteText}>{n}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          <Pressable
            style={[s.cta, styling && { opacity: 0.6 }]}
            onPress={styleMyCloset}
            disabled={styling}
            testID="trends-style-btn"
          >
            {styling ? (
              <ActivityIndicator color={C.onSurfaceInverse} />
            ) : (
              <>
                <Feather name="zap" size={15} color={C.onSurfaceInverse} />
                <Text style={s.ctaText}>{brief.source === 'local' ? 'CREATE A LOCAL OUTFIT' : 'STYLE MY CLOSET WITH THESE TRENDS'}</Text>
              </>
            )}
          </Pressable>
        </ScrollView>
      ) : null}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { paddingHorizontal: SP.xl, paddingTop: SP.lg, paddingBottom: SP.md, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  eyebrow: { fontSize: 10, letterSpacing: 2, color: C.muted, marginBottom: 4 },
  title: { fontFamily: F.display, fontSize: 40, color: C.onSurface },
  refreshBtn: { borderWidth: 1, borderColor: C.borderStrong, width: 40, height: 40, borderRadius: 999, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SP.xl, gap: SP.md },
  loadingTxt: { color: C.muted, fontSize: 13 },
  errorTxt: { color: C.onSurface, fontSize: 14, textAlign: 'center', lineHeight: 20 },
  retryBtn: { backgroundColor: C.onSurface, paddingHorizontal: SP.xl, paddingVertical: 12, marginTop: SP.sm },
  retryTxt: { color: C.onSurfaceInverse, letterSpacing: 2, fontWeight: '600', fontSize: 12 },
  metaRow: { flexDirection: 'row', gap: 6, marginBottom: SP.sm },
  meta: { fontSize: 11, letterSpacing: 1, color: C.muted },
  season: { fontSize: 11, letterSpacing: 2.5, color: C.brand, marginBottom: SP.sm },
  headline: { fontFamily: F.display, fontSize: 26, lineHeight: 32, color: C.onSurface, marginBottom: SP.xl },
  section: { marginBottom: SP.xl },
  sectionTitle: { fontSize: 11, letterSpacing: 2, color: C.muted, marginBottom: SP.md },
  swatchCard: { width: 92 },
  swatch: { width: 92, height: 92, borderWidth: 1, borderColor: C.border },
  swatchName: { fontSize: 12, color: C.onSurface, marginTop: SP.sm },
  swatchHex: { fontSize: 10, color: C.muted, marginTop: 2 },
  themeCard: { backgroundColor: C.surfaceSecondary, padding: SP.lg },
  themeName: { fontFamily: F.display, fontSize: 18, color: C.onSurface, marginBottom: 4 },
  themeDesc: { fontSize: 13, color: C.onSurface, opacity: 0.8, lineHeight: 19 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.sm },
  chip: { borderWidth: 1, borderColor: C.borderStrong, paddingHorizontal: 14, paddingVertical: 8 },
  chipText: { fontSize: 12, color: C.onSurface },
  noteRow: { flexDirection: 'row', gap: SP.md, borderBottomWidth: 1, borderBottomColor: C.divider, paddingBottom: SP.md },
  noteIdx: { fontFamily: F.display, fontSize: 16, color: C.brand, width: 26 },
  noteText: { flex: 1, fontSize: 14, color: C.onSurface, lineHeight: 20 },
  cta: { backgroundColor: C.onSurface, paddingVertical: 17, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: SP.sm },
  ctaText: { color: C.onSurfaceInverse, letterSpacing: 1.5, fontWeight: '600', fontSize: 12 },
});
