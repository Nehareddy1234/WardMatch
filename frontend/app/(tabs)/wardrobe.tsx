import { useState, useCallback } from 'react';
import { View, StyleSheet, FlatList, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { api, WardrobeItem } from '@/src/api';
import { serviceless } from '@/src/device-photos';
import { showToast, errorMessage } from '@/src/toast';
import { Txt, Button, TextButton, CategoryFilter, Empty } from '@/src/ui';
import { HangingPiece, RailBar } from '@/src/Rail';
import { C, SP, CATEGORIES } from '@/src/theme';

export default function Wardrobe() {
  const router = useRouter();
  const [items, setItems] = useState<WardrobeItem[]>([]);
  const [cat, setCat] = useState('all');
  const [loading, setLoading] = useState(false);
  const [width, setWidth] = useState(0);

  // Pieces saved while the free AI was used up get their shop photo here.
  const [plain, setPlain] = useState(0);
  const [making, setMaking] = useState(0);
  const [problem, setProblem] = useState('');
  const [account, setAccount] = useState<'cloudflare' | 'huggingface' | null>('cloudflare');

  const load = useCallback(async (c: string) => {
    setLoading(true);
    try { setItems(await api.listWardrobe(c)); } catch (e) { showToast(errorMessage(e)); }
    setLoading(false);
  }, []);
  const makePhotos = useCallback(async (asked: boolean) => {
    setProblem('');
    const refresh = async () => { setItems(await api.listWardrobe(cat)); setPlain((await api.plainPieces()).length); };
    try {
      const why = await api.finishShopPhotos(asked, left => { setMaking(left); refresh().catch(() => {}); });
      setProblem(why);
    } catch (e) { setProblem(errorMessage(e)); }
  }, [cat]);
  useFocusEffect(useCallback(() => {
    load(cat);
    api.photoAccount().then(setAccount);
    api.plainPieces().then(list => setPlain(list.length)).then(() => makePhotos(false)).catch(() => {});
  }, [cat, load, makePhotos]));

  const columns = Math.max(2, Math.floor(width / 220));
  const rows: WardrobeItem[][] = [];
  for (let i = 0; i < items.length; i += columns) rows.push(items.slice(i, i + columns));
  const add = () => router.push('/add-item');

  return (
    <SafeAreaView style={s.root} edges={['top']} testID="wardrobe-screen">
      <View style={s.header}>
        <Txt kind="title">Closet</Txt>
        <Button label="Add clothes" icon="plus" kind="highlight" onPress={add} testID="wardrobe-add-fab" />
      </View>
      <CategoryFilter categories={CATEGORIES} value={cat} onChange={setCat} prefix="wardrobe-chip" />
      {(making > 0 || plain > 0) && <View style={s.notice} testID="shop-photo-notice">
        {making > 0 ? <View style={s.noticeRow}><ActivityIndicator color={C.brand} /><Txt kind="small" style={{ flex: 1 }}>Making shop photos, {making} to go. Keep the app open.</Txt></View> : <>
          <Txt kind="small">{problem || `${plain === 1 ? '1 piece is' : `${plain} pieces are`} still a plain cut-out.`}</Txt>
          <View style={s.noticeRow}>
            <TextButton label={plain === 1 ? 'Make its shop photo' : 'Make shop photos'} onPress={() => makePhotos(true)} testID="shop-photo-make" />
            {serviceless && !account && <TextButton label="Get more a day" onPress={() => router.push('/ai-photos')} testID="shop-photo-connect" />}
          </View>
          <Txt kind="small" color={C.muted}>Sends these photos to {account === 'cloudflare' ? 'your own Cloudflare photo service' : 'a free public Hugging Face demo'}.</Txt>
        </>}
      </View>}
      <View style={{ flex: 1 }} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
        {loading && !items.length ? <ActivityIndicator color={C.brand} style={{ marginTop: SP.xxxl }} />
          : !items.length ? <Empty title={cat === 'all' ? 'Your closet is empty' : `No ${cat} yet`} body="Add photos of your clothes and they will hang here." action={cat === 'all' ? undefined : <Button label="Show everything" kind="secondary" onPress={() => setCat('all')} />} />
            : width > 0 && <FlatList
              data={rows}
              keyExtractor={row => row[0].id}
              contentContainerStyle={{ paddingTop: SP.md, paddingBottom: SP.xxxl, gap: SP.xl }}
              renderItem={({ item: row }) => (
                <View>
                  <RailBar />
                  <View style={{ flexDirection: 'row' }}>
                    {row.map(i => <HangingPiece key={i.id} item={i} width={width / columns} label onPress={() => router.push(`/item/${i.id}`)} onTryOn={() => router.push({ pathname: '/studio', params: { keep: i.id } })} testID={`wardrobe-item-${i.id}`} />)}
                  </View>
                </View>
              )}
            />}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  notice: { marginHorizontal: SP.xl, marginBottom: SP.md, gap: SP.xs },
  noticeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SP.lg },
  root: { flex: 1, backgroundColor: C.surface },
  header: { paddingHorizontal: SP.xl, paddingTop: SP.xl, paddingBottom: SP.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
