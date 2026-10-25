import { View, Image, Text } from 'react-native';
import type { WardrobeItem } from './api';
import { C } from './theme';

export function OutfitCollage({ items = [] }: { items?: WardrobeItem[] }) {
  return <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignContent: 'center', backgroundColor: C.surfaceSecondary }}>
    {items.length ? items.map(item => <Image key={item.id} source={{ uri: item.image_path }} resizeMode="contain" accessibilityLabel={`${item.color} ${item.category}`} style={{ width: '48%', height: items.length > 4 ? '30%' : '45%' }} />) : <Text style={{ color: C.muted, padding: 24 }}>No pieces remain in this outfit.</Text>}
  </View>;
}
