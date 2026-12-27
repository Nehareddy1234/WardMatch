import { useState, useEffect } from 'react';
import { View, StyleSheet, Image, ActivityIndicator } from 'react-native';
import { api } from '@/src/api';
import { showToast, errorMessage } from '@/src/toast';
import { Txt, CategoryFilter, Empty, Page } from '@/src/ui';
import { C, SP, CATEGORIES } from '@/src/theme';

type P = { id: string; brand: string; name: string; price: number; category: string; image_url: string };

export default function Shop() {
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
    <Page title="Sample shop" testID="shop-screen" wide>
      <Txt color={C.muted}>Example products with made-up prices. Nothing here is for sale.</Txt>
      <View style={{ marginHorizontal: -SP.xl, marginVertical: SP.md }}><CategoryFilter categories={CATEGORIES} value={cat} onChange={setCat} prefix="shop-chip" /></View>
      {loading ? <ActivityIndicator color={C.brand} style={{ marginTop: SP.xxl }} />
        : !products.length ? <Empty title="No products to show" body="The sample shop needs the demo service running on your computer." />
          : <View style={s.grid}>{products.map(item => (
            <View key={item.id} style={s.card} testID={`shop-product-${item.id}`}>
              <Image source={{ uri: item.image_url }} style={s.photo} resizeMode="cover" />
              <Txt kind="strong" numberOfLines={2}>{item.name}</Txt>
              <Txt kind="small" color={C.muted}>{item.brand}, ${item.price}</Txt>
            </View>
          ))}</View>}
    </Page>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.lg },
  card: { flexGrow: 1, flexBasis: 150, maxWidth: 240 },
  photo: { width: '100%', aspectRatio: 3 / 4, borderRadius: 4, marginBottom: SP.sm },
});
