import { useState, useCallback } from 'react';
import { View, Text, StyleSheet, FlatList, Pressable, Image, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { api, WardrobeItem } from '@/src/api';
import { showToast, errorMessage } from '@/src/toast';
import { C, SP, F, CATEGORIES } from '@/src/theme';

export default function Wardrobe() {
  const router = useRouter();
  const [items, setItems] = useState<WardrobeItem[]>([]);
  const [cat, setCat] = useState('all');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (c: string) => {
    setLoading(true);
    try { setItems(await api.listWardrobe(c)); } catch (e) { showToast(errorMessage(e)); }
    setLoading(false);
  }, []);

  useFocusEffect(useCallback(() => { load(cat); }, [cat, load]));

  return (
    <SafeAreaView style={s.root} edges={['top']} testID="wardrobe-screen">
      <View style={s.header}>
        <Text style={s.title}>Closet</Text>
        <Text style={s.count}>{items.length} items</Text>
      </View>
      <View style={s.chipsRow}>
        <FlatList
          horizontal
          data={CATEGORIES}
          keyExtractor={(c) => c}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: SP.sm, paddingHorizontal: SP.xl }}
          renderItem={({ item }) => (
            <Pressable
              testID={`wardrobe-chip-${item}`}
              onPress={() => setCat(item)}
              style={[s.chip, cat === item && s.chipActive]}
            >
              <Text style={[s.chipText, cat === item && s.chipTextActive]}>{item}</Text>
            </Pressable>
          )}
        />
      </View>

      {loading ? (
        <View style={s.center}><ActivityIndicator color={C.brand} /></View>
      ) : items.length === 0 ? (
        <View style={s.center}>
          <Feather name="grid" size={32} color={C.muted} />
          <Text style={s.emptyT}>Your closet is empty.</Text>
          <Text style={s.emptyS}>Add your first piece to begin.</Text>
        </View>
      ) : (
        <FlatList
          data={items}
          numColumns={2}
          keyExtractor={(i) => i.id}
          contentContainerStyle={{ padding: SP.lg, paddingBottom: 120 }}
          columnWrapperStyle={{ gap: SP.md }}
          ItemSeparatorComponent={() => <View style={{ height: SP.md }} />}
          renderItem={({ item }) => (
            <Pressable
              testID={`wardrobe-item-${item.id}`}
              style={s.card}
              onPress={() => router.push(`/item/${item.id}`)}
            >
              <View style={s.cardImgWrap}>
                <Image source={{ uri: item.image_path }} style={s.cardImg} resizeMode="contain" />
              </View>
              <Text style={s.cardCat}>{item.category}</Text>
              <Text style={s.cardColor}>{item.color}</Text>
            </Pressable>
          )}
        />
      )}

      <Pressable style={s.fab} onPress={() => router.push('/add-item')} testID="wardrobe-add-fab">
        <Feather name="plus" size={22} color={C.onSurfaceInverse} />
      </Pressable>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { paddingHorizontal: SP.xl, paddingTop: SP.lg, paddingBottom: SP.md, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  title: { fontFamily: F.display, fontSize: 40, color: C.onSurface },
  count: { color: C.muted, fontSize: 12, letterSpacing: 1.5, paddingBottom: SP.sm },
  chipsRow: { height: 56, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: C.divider },
  chip: { height: 36, paddingHorizontal: 16, borderWidth: 1, borderColor: C.borderStrong, justifyContent: 'center', flexShrink: 0 },
  chipActive: { backgroundColor: C.onSurface, borderColor: C.onSurface },
  chipText: { color: C.onSurface, fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase' },
  chipTextActive: { color: C.onSurfaceInverse },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SP.xl },
  emptyT: { fontFamily: F.display, fontSize: 22, color: C.onSurface, marginTop: SP.md },
  emptyS: { color: C.muted, marginTop: SP.sm },
  card: { flex: 1 },
  cardImgWrap: { aspectRatio: 1, backgroundColor: C.surfaceSecondary, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  cardImg: { width: '85%', height: '85%' },
  cardCat: { color: C.onSurface, fontSize: 14, marginTop: SP.sm, textTransform: 'capitalize' },
  cardColor: { color: C.muted, fontSize: 12, textTransform: 'capitalize' },
  fab: { position: 'absolute', right: SP.xl, bottom: 24, width: 56, height: 56, backgroundColor: C.onSurface, alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
});
