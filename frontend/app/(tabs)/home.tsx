import { useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, Pressable, Image, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { api, Outfit, WardrobeItem } from '@/src/api';
import { showToast, errorMessage } from '@/src/toast';
import { Txt, Button, TextButton, LinkRow, useWide } from '@/src/ui';
import { Rail } from '@/src/Rail';
import { C, SP } from '@/src/theme';

export default function Home() {
  const router = useRouter();
  const wide = useWide();
  const { width: screen } = useWindowDimensions();
  const [outfit, setOutfit] = useState<Outfit | null>(null);
  const [items, setItems] = useState<WardrobeItem[]>([]);
  const [loading, setLoading] = useState(false);

  useFocusEffect(useCallback(() => {
    api.listWardrobe().then(setItems).catch(() => {});
    api.listOutfits().then(os => setOutfit(os[0] || null)).catch(() => {});
  }, []));

  const generate = async () => {
    setLoading(true);
    try { setOutfit(await api.generateOutfit('today')); } catch (e) { showToast(errorMessage(e)); }
    setLoading(false);
  };

  const today = new Date().toLocaleDateString('en', { weekday: 'long', month: 'long', day: 'numeric' });
  const pieces = outfit?.items || [];
  const look = pieces.length > 0;
  const hanging = look ? pieces : items.slice(0, 12);
  // On a phone, size a look so up to three pieces show without scrolling.
  const width = wide ? 270 : look ? (screen - SP.lg * 2) / Math.min(3, Math.max(2, pieces.length)) : 165;

  return (
    <SafeAreaView style={s.root} testID="home-screen" edges={['top']}>
      <ScrollView contentContainerStyle={{ paddingBottom: SP.xxxl }}>
        <View style={s.header}>
          <Txt kind="title">{today}</Txt>
        </View>

        <Rail items={hanging} width={width} onPressItem={i => router.push(`/item/${i.id}`)} />

        <View style={s.look}>
          {look ? <>
            {!!outfit?.flatlay_path && <Pressable accessibilityRole="button" accessibilityLabel="Open this outfit" onPress={() => router.push(`/outfit/${outfit.id}`)}><Image source={{ uri: outfit.flatlay_path }} style={s.flatlay} resizeMode="contain" /></Pressable>}
            <Txt kind="heading">Your latest look</Txt>
            {!!outfit?.rationale && <Txt style={s.measure}>{outfit.rationale}</Txt>}
            <View style={s.actions}>
              <Button label="See this outfit" onPress={() => router.push(`/outfit/${outfit!.id}`)} testID="home-daily-outfit" />
              <Button label="Pick another" kind="secondary" icon="shuffle" busy={loading} onPress={generate} testID="home-generate-btn" />
            </View>
          </> : items.length ? <>
            <Txt kind="heading">What are you wearing today?</Txt>
            <Txt style={s.measure}>Get an outfit made from the {items.length === 1 ? 'piece' : `${items.length} pieces`} in your closet.</Txt>
            <View style={s.actions}><Button label="Pick my outfit" busy={loading} onPress={generate} testID="home-generate-btn" /></View>
          </> : <>
            <Txt kind="heading">Hang your first piece</Txt>
            <Txt style={s.measure}>Take a photo of something you wear. The background is removed for you, and outfits are made from what you add.</Txt>
            <View style={s.actions}><Button label="Add clothes" icon="plus" onPress={() => router.push('/add-item')} testID="home-generate-btn" /></View>
          </>}
          {items.length > 0 && <TextButton label="Add clothes" onPress={() => router.push('/add-item')} testID="home-add" />}
        </View>

        <View style={s.links}>
          <LinkRow icon="book-open" title="Style ideas" sub="Colours, shapes and ways to wear them" onPress={() => router.push('/(tabs)/trends')} testID="home-trends-row" />
          <LinkRow icon="message-circle" title="Ask the stylist" sub="What to wear, and what goes with what" onPress={() => router.push('/(tabs)/stylist')} testID="home-stylist-row" />
          <LinkRow icon="droplet" title="Find your colours" sub="Uses online AI and a selfie" onPress={() => router.push('/color')} testID="home-color-row" />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { paddingHorizontal: SP.xl, paddingTop: SP.xl, paddingBottom: SP.xl },
  look: { paddingHorizontal: SP.xl, paddingTop: SP.xl, gap: SP.sm },
  measure: { maxWidth: 560 },
  flatlay: { width: '100%', maxWidth: 420, aspectRatio: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.md, marginTop: SP.md },
  links: { marginTop: SP.xl, marginHorizontal: SP.xl, maxWidth: 720, borderTopWidth: 1, borderTopColor: C.divider },
});
