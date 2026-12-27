import { useState, useCallback } from 'react';
import { View, StyleSheet, ActivityIndicator } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { api, TrendBrief } from '@/src/api';
import { showToast, errorMessage } from '@/src/toast';
import { Txt, Button, Empty, IconButton, Page } from '@/src/ui';
import { C, SP } from '@/src/theme';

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
  'local': 'Offline guide, not live trends',
  'rss+ai': 'Fashion press, summarised by AI',
  'rss': 'Fashion press',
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

  const heading = (label: string) => <Txt kind="heading" style={{ marginTop: SP.xxl, marginBottom: SP.md }}>{label}</Txt>;
  const local = brief?.source === 'local';

  return (
    <Page testID="trends-screen" title={local ? 'Style ideas' : "What's trending"}
      right={<IconButton icon="refresh-cw" label="Refresh" onPress={() => load(true)} disabled={loading || refreshing} testID="trends-refresh-btn" />}
      footer={brief && !loading && !error ? <Button label={local ? 'Make an outfit' : 'Make an outfit with these trends'} onPress={styleMyCloset} busy={styling} testID="trends-style-btn" /> : undefined}>
      {loading ? <ActivityIndicator color={C.brand} style={{ marginTop: SP.xxxl }} />
        : error ? <Empty title="Style ideas did not load" body={error} action={<Button label="Try again" onPress={() => load(true)} testID="trends-retry-btn" />} />
          : brief ? <>
            <Txt>{brief.headline}</Txt>
            <Txt kind="small" color={C.muted} style={{ marginTop: SP.sm }}>{[brief.season, SOURCE_LABEL[brief.source] || 'Trend digest', local ? '' : timeAgo(brief.generated_at)].filter(Boolean).join(', ')}</Txt>

            {brief.colors.length > 0 && <>
              {heading('Colours')}
              <View style={s.swatches}>{brief.colors.map(c => (
                <View key={c.hex + c.name} style={s.swatch} testID={`trend-color-${c.hex}`}>
                  <View style={[s.cloth, { backgroundColor: c.hex }]} />
                  <Txt kind="small" numberOfLines={2}>{c.name}</Txt>
                </View>
              ))}</View>
            </>}

            {brief.themes.length > 0 && <>
              {heading('Looks')}
              {brief.themes.map((t, i) => <View key={`${t.name}-${i}`} style={s.line} testID={`trend-theme-${i}`}>
                <Txt kind="strong">{t.name}</Txt>
                {!!t.description && <Txt color={C.muted}>{t.description}</Txt>}
              </View>)}
            </>}

            {brief.silhouettes.length > 0 && <>{heading('Shapes and key pieces')}<Txt>{brief.silhouettes.join(', ')}</Txt></>}

            {brief.styling_notes.length > 0 && <>
              {heading('How to wear it')}
              {brief.styling_notes.map((n, i) => <View key={i} style={s.line}><Txt>{n}</Txt></View>)}
            </>}
          </> : null}
    </Page>
  );
}

const s = StyleSheet.create({
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.lg },
  swatch: { width: 84, gap: 6 },
  cloth: { height: 108, borderRadius: 4, borderWidth: 1, borderColor: C.divider },
  line: { paddingVertical: SP.md, borderBottomWidth: 1, borderBottomColor: C.divider },
});
