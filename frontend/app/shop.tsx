import { useState, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, Pressable, Image, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { api } from '@/src/api';
import { showToast, errorMessage } from '@/src/toast';
import { C, SP, F, CATEGORIES } from '@/src/theme';

type P = { id: string; brand: string; name: string; price: number; category: string; image_url: string };

export default function Shop() {
  const router = useRouter();
  const [products, setProducts] = useState<P[]>([]);
  const [cat, setCat] = useState('all');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    api.shop(cat)
      .then(setProducts)
      .catch(e => { setProducts([]); showToast(errorMessage(e)); })
      .finally(() => setLoading(false));
  }, [cat]);

  return (
    <SafeAreaView style={s.root} testID="shop-screen">
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}><Feather name="arrow-left" size={22} color={C.onSurface} /></Pressable>
        <Text style={s.headerTxt}>THE EDIT</Text>
        <View style={{ width: 22 }} />
      </View>
      <Text style={s.title}>Demo catalog</Text>

      <Text style={{ color: C.muted, paddingHorizontal: SP.xl }}>Sample products and illustrative prices, not personalized recommendations or a live shop. Requires the demo backend.</Text>
      <View style={s.chipsRow}>
        <FlatList
          horizontal
          data={CATEGORIES}
          keyExtractor={(c) => c}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: SP.sm, paddingHorizontal: SP.xl }}
          renderItem={({ item }) => (
            <Pressable testID={`shop-chip-${item}`} onPress={() => setCat(item)} style={[s.chip, cat === item && s.chipActive]}>
              <Text style={[s.chipText, cat === item && s.chipTextActive]}>{item}</Text>
            </Pressable>
          )}
        />
      </View>

      {loading ? (
        <ActivityIndicator color={C.brand} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={products}
          numColumns={2}
          keyExtractor={(p) => p.id}
          contentContainerStyle={{ padding: SP.lg, paddingBottom: 60 }}
          columnWrapperStyle={{ gap: SP.md }}
          ItemSeparatorComponent={() => <View style={{ height: SP.lg }} />}
          renderItem={({ item }) => (
            <View style={s.card} testID={`shop-product-${item.id}`}>
              <View style={s.imgWrap}>
                <Image source={{ uri: item.image_url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
              </View>
              <Text style={s.brand}>{item.brand}</Text>
              <Text style={s.name} numberOfLines={2}>{item.name}</Text>
              <Text style={s.price}>${item.price}</Text>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: SP.xl, paddingVertical: SP.md },
  headerTxt: { fontSize: 11, letterSpacing: 2, color: C.onSurface },
  title: { fontFamily: F.display, fontSize: 36, color: C.onSurface, paddingHorizontal: SP.xl, marginBottom: SP.md },
  chipsRow: { height: 56, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: C.divider },
  chip: { height: 36, paddingHorizontal: 16, borderWidth: 1, borderColor: C.borderStrong, justifyContent: 'center', flexShrink: 0 },
  chipActive: { backgroundColor: C.onSurface, borderColor: C.onSurface },
  chipText: { color: C.onSurface, fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase' },
  chipTextActive: { color: C.onSurfaceInverse },
  card: { flex: 1 },
  imgWrap: { aspectRatio: 3 / 4, backgroundColor: C.surfaceSecondary, overflow: 'hidden' },
  brand: { fontFamily: F.display, fontSize: 14, color: C.onSurface, marginTop: SP.sm },
  name: { color: C.muted, fontSize: 12, marginTop: 2 },
  price: { color: C.onSurface, fontSize: 13, marginTop: SP.sm },
});
