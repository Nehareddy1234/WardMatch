import { View, Image } from 'react-native';
import { shownPhoto } from './mannequin-fit';
import type { WardrobeItem } from './api';
import { Txt } from './ui';
import { C } from './theme';

/** Flat lay: clothes stacked large, shoes and accessories in a side column. */
export function OutfitCollage({ items = [] }: { items?: WardrobeItem[] }) {
  if (!items.length) return <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}><Txt color={C.muted}>The pieces in this outfit were deleted.</Txt></View>;
  const small = items.filter(i => i.category === 'shoes' || i.category === 'accessories');
  const main = items.filter(i => !small.includes(i));
  const column = (list: WardrobeItem[], flex: number) => list.length > 0 && <View style={{ flex, justifyContent: 'center' }}>
    {list.map(i => <Image key={i.id} source={{ uri: shownPhoto(i) }} resizeMode="contain" accessibilityLabel={`${i.color} ${i.category}`} style={{ width: '100%', flex: 1, maxHeight: flex === 1 ? '45%' : undefined }} />)}
  </View>;
  return <View style={{ flex: 1, flexDirection: 'row', backgroundColor: C.surface }}>{column(main, 2)}{column(small, 1)}</View>;
}
