import { useState, useCallback } from 'react';
import { View, StyleSheet, FlatList, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { api, WardrobeItem } from '@/src/api';
import { showToast, errorMessage } from '@/src/toast';
import { Txt, Button, CategoryFilter, Empty } from '@/src/ui';
import { HangingPiece, RailBar } from '@/src/Rail';
import { C, SP, CATEGORIES } from '@/src/theme';

export default function Wardrobe() {
  const router = useRouter();
  const [items, setItems] = useState<WardrobeItem[]>([]);
  const [cat, setCat] = useState('all');
  const [loading, setLoading] = useState(false);
  const [width, setWidth] = useState(0);

  const load = useCallback(async (c: string) => {
    setLoading(true);
    try { setItems(await api.listWardrobe(c)); } catch (e) { showToast(errorMessage(e)); }
    setLoading(false);
  }, []);
  useFocusEffect(useCallback(() => { load(cat); }, [cat, load]));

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
  root: { flex: 1, backgroundColor: C.surface },
  header: { paddingHorizontal: SP.xl, paddingTop: SP.xl, paddingBottom: SP.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
