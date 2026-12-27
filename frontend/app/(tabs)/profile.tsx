import { useState, useCallback } from 'react';
import { View, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { api, WardrobeItem } from '@/src/api';
import { costPerWear, wearCounts } from '@/src/wear';
import { itemName } from '@/src/Rail';
import { Txt, LinkRow } from '@/src/ui';
import { C, SP } from '@/src/theme';

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default function Profile() {
  const router = useRouter();
  const [stats, setStats] = useState({ items: 0, outfits: 0 });
  const [facts, setFacts] = useState<{ id: string; title: string; sub: string }[]>([]);
  const [color, setColor] = useState<any>(null);

  useFocusEffect(useCallback(() => {
    Promise.all([api.listWardrobe(), api.listOutfits(), api.latestColor()]).then(([i, o, c]) => {
      setStats({ items: i.length, outfits: o.length });
      const wears = wearCounts(o);
      const by = (rank: (x: WardrobeItem) => number | null) => i.filter(x => rank(x) !== null).sort((a, b) => rank(b)! - rank(a)!)[0];
      const most = by(x => wears[x.id] || null);
      const value = by(x => { const cost = costPerWear(x.price, wears[x.id]); return cost && -cost; });
      const idle = i.filter(x => !wears[x.id]);
      setFacts(!most ? [] : [
        { id: most.id, title: `Most worn: ${itemName(most)}`, sub: count(wears[most.id], 'day') },
        ...(value ? [{ id: value.id, title: `Best value: ${itemName(value)}`, sub: `${costPerWear(value.price, wears[value.id])!.toLocaleString()} per wear` }] : []),
        ...(idle.length ? [{ id: idle[0].id, title: `${count(idle.length, 'piece')} not worn yet`, sub: `Start with ${itemName(idle[0]).toLowerCase()}` }] : []),
      ]);
      if (c) setColor(c);
    }).catch(() => {});
  }, []));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.surface }} edges={['top']} testID="profile-screen">
      <ScrollView contentContainerStyle={{ padding: SP.xl, maxWidth: 720 }}>
        <Txt kind="title">You</Txt>
        <Txt style={{ marginTop: SP.md }}>You have {count(stats.items, 'piece')} in your closet and {count(stats.outfits, 'outfit')}.</Txt>
        {facts.length > 0 && <>
          <Txt kind="heading" style={{ marginTop: SP.xxl }}>What you wear</Txt>
          {facts.map((f, n) => <LinkRow key={n} icon={(['repeat', 'tag', 'archive'] as const)[f.title.startsWith('Most') ? 0 : f.title.startsWith('Best') ? 1 : 2]} title={f.title} sub={f.sub} onPress={() => router.push(f.title.startsWith('Most') || f.title.startsWith('Best') ? `/item/${f.id}` : { pathname: '/studio', params: { keep: f.id } })} />)}
        </>}
        <View style={{ marginTop: SP.xl, borderTopWidth: 1, borderTopColor: C.divider }}>
          <LinkRow icon="droplet" title="Your colours" sub={color?.season ? `Your season is ${color.season}` : 'Find the shades that suit you'} onPress={() => router.push('/color')} testID="profile-color-row" />
          <LinkRow icon="star" title="Shop photos" sub="Connect a free account to make more each day" onPress={() => router.push('/ai-photos')} testID="profile-ai-photos-row" />
          <LinkRow icon="key" title="Online AI" sub="Optional. Adds chat, try-on and colour analysis" onPress={() => router.navigate('/api-key')} testID="profile-key-row" />
        </View>
        <Txt kind="heading" style={{ marginTop: SP.xxl }}>Where your clothes are kept</Txt>
        <Txt color={C.muted} style={{ marginTop: SP.sm }}>Your closet is saved on this device. Photos leave it only when you use Enhance, Gemini or online AI. Background removal runs on this device.</Txt>
      </ScrollView>
    </SafeAreaView>
  );
}
