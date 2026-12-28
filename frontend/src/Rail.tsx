import { View, Image, Pressable, ScrollView, StyleSheet } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { shownPhoto } from './mannequin-fit';
import { garmentName } from './outfit-rules';
import type { WardrobeItem } from './api';
import { Txt, sentence } from './ui';
import { C, SP } from './theme';

export const itemName = (i: WardrobeItem) => sentence(garmentName(i));

const DROP = 18;

/** One garment hanging from the rail above it. Shoes and accessories stand free. */
export function HangingPiece({ item, width, onPress, onTryOn, label, testID }: { item: WardrobeItem; width: number; onPress: () => void; onTryOn?: () => void; label?: boolean; testID?: string }) {
  const hangs = item.category !== 'shoes' && item.category !== 'accessories';
  const piece = (
    <Pressable accessibilityRole="button" accessibilityLabel={itemName(item)} onPress={onPress} testID={testID}
      style={({ pressed }) => [{ width, transformOrigin: 'top' }, pressed && hangs && { transform: [{ rotate: '2.5deg' }] }]}>
      <Image source={{ uri: shownPhoto(item) }} resizeMode="contain" style={{ width: width - 12, height: width - 12, marginTop: DROP, marginHorizontal: 6 }} />
      {hangs && <><View style={s.ring} /><View style={[s.stem, { height: DROP + width * 0.05 }]} /></>}
      {label && !onTryOn && <Txt kind="small" numberOfLines={2} style={{ textAlign: 'center', paddingHorizontal: 6, marginTop: 2, lineHeight: 18 }}>{itemName(item)}</Txt>}
    </Pressable>
  );
  if (!onTryOn) return piece;
  return <View style={{ width }}>
    {piece}
    <View style={s.foot}>
    {label && <Pressable accessible={false} tabIndex={-1} onPress={onPress} style={{ flex: 1 }}><Txt kind="small" numberOfLines={2} style={{ lineHeight: 18 }}>{itemName(item)}</Txt></Pressable>}
    <Pressable accessibilityRole="button" accessibilityLabel={`Try on ${itemName(item).toLowerCase()}`} onPress={onTryOn} hitSlop={6} testID={testID && `${testID}-try`} style={({ pressed }) => [s.tryOn, pressed && { opacity: 0.7 }]}>
      <MaterialCommunityIcons name="human-handsdown" size={20} color={C.brand} />
    </Pressable>
    </View>
  </View>;
}

export function RailBar() { return <View style={s.bar} />; }

/** A clothes rail holding garments, or empty hangers when there are none. */
export function Rail({ items, width, onPressItem }: { items: WardrobeItem[]; width: number; onPressItem: (i: WardrobeItem) => void }) {
  return (
    <View>
      <RailBar />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: -16 }} contentContainerStyle={{ paddingTop: 16, paddingHorizontal: SP.lg, flexGrow: 1, justifyContent: items.length ? 'flex-start' : 'space-evenly' }}>
        {items.length ? items.map(i => <HangingPiece key={i.id} item={i} width={width} onPress={() => onPressItem(i)} />)
          : [0, 1, 2].map(i => <MaterialCommunityIcons key={i} name="hanger" size={96} color={C.surfaceTertiary} style={{ marginTop: -12 }} />)}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  bar: { height: 6, backgroundColor: C.brand },
  foot: { flexDirection: 'row', alignItems: 'center', gap: SP.xs, paddingLeft: SP.sm, paddingRight: 6, marginTop: SP.xs },
  tryOn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: C.surfaceSecondary },
  ring: { position: 'absolute', top: -10, alignSelf: 'center', width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: C.onSurface },
  stem: { position: 'absolute', top: 3, alignSelf: 'center', width: 2, backgroundColor: C.onSurface },
});
