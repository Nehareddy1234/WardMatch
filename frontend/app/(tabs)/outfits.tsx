import { useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, Pressable, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { OutfitCollage } from '@/src/OutfitCollage';
import { api, Outfit, Weather } from '@/src/api';
import { dayKey, nextDays } from '@/src/wear';
import { showToast, errorMessage } from '@/src/toast';
import { Txt, Button, Chip, Field, Empty, sentence } from '@/src/ui';
import { C, SP } from '@/src/theme';

const WEATHERS: Weather[] = ['hot', 'mild', 'cold', 'rainy'];
const OCCASIONS = ['casual everyday', 'office', 'party', 'sport'];

export default function Outfits() {
  const router = useRouter();
  const [outfits, setOutfits] = useState<Outfit[]>([]);
  const [busy, setBusy] = useState(false);
  const [occasion, setOccasion] = useState('casual everyday');
  const [weather, setWeather] = useState<Weather | undefined>();
  const [other, setOther] = useState(false);
  const [width, setWidth] = useState(0);

  const load = useCallback(async () => {
    try { setOutfits(await api.listOutfits()); } catch (e) { showToast(errorMessage(e)); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const generate = async () => {
    setBusy(true);
    try {
      const o = await api.generateOutfit(occasion.trim() || 'casual everyday', undefined, false, { weather });
      router.push(`/outfit/${o.id}`);
      load();
    } catch (e) { showToast(errorMessage(e)); }
    setBusy(false);
  };

  const columns = Math.max(2, Math.floor(width / 280));
  const cardWidth = (width - SP.lg * (columns - 1)) / columns;

  return (
    <SafeAreaView style={s.root} edges={['top']} testID="outfits-screen">
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: SP.xl, paddingBottom: SP.xxxl }}>
        <Txt kind="title">Outfits</Txt>
        <View style={s.maker}>
          <Txt kind="strong">Where are you going?</Txt>
          <View style={s.chips}>{OCCASIONS.map(o => <Chip key={o} label={o === 'casual everyday' ? 'Everyday' : sentence(o)} active={!other && occasion === o} onPress={() => { setOther(false); setOccasion(o); }} />)}
            <Chip label="Somewhere else" active={other} onPress={() => { setOther(true); setOccasion(''); }} testID="occasion-other" /></View>
          {other && <Field label="The occasion" value={occasion} onChangeText={setOccasion} placeholder="Wedding, picnic, interview" autoFocus />}
          <Txt kind="strong">What is the weather like? <Txt color={C.muted}>Optional</Txt></Txt>
          <View style={s.chips}>{WEATHERS.map(w => <Chip key={w} label={sentence(w)} active={weather === w} onPress={() => setWeather(weather === w ? undefined : w)} testID={`weather-${w}`} />)}</View>
          <View style={s.chips}>
            <Button label="Make an outfit" onPress={generate} busy={busy} testID="outfits-generate-fab" />
            <Button label="Mix and match" icon="sliders" kind="secondary" testID="outfits-studio"
              onPress={() => router.push({ pathname: '/studio', params: { occasion: occasion.trim() || 'casual everyday', ...(weather && { weather }) } })} />
          </View>
        </View>
        {outfits.length > 0 && <>
          <Txt kind="heading" style={{ marginTop: SP.xxl }}>Your week</Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: SP.md }} contentContainerStyle={{ gap: SP.md }}>
            {nextDays(7).map((d, i) => {
              const planned = outfits.find(o => o.dates?.includes(dayKey(d)));
              return <Pressable key={i} accessibilityRole="button" disabled={!planned} onPress={() => planned && router.push(`/outfit/${planned.id}`)} style={{ width: 88 }} testID={`week-${i}`}>
                <Txt kind="small">{i === 0 ? 'Today' : d.toLocaleDateString('en', { weekday: 'short', day: 'numeric' })}</Txt>
                <View style={[s.photo, { marginTop: SP.sm }]}>{planned ? <OutfitCollage items={planned.items} /> : <View style={s.free}><Txt kind="small" color={C.muted}>No plan</Txt></View>}</View>
              </Pressable>;
            })}
          </ScrollView>
          <Txt kind="small" color={C.muted} style={{ marginTop: SP.sm }}>Open an outfit to choose the days you will wear it.</Txt>
        </>}
        {outfits.length > 0 && <Txt kind="heading" style={{ marginTop: SP.xxl }}>Your outfits</Txt>}
        <View style={s.grid} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
          {!outfits.length ? <View style={{ flex: 1 }}><Empty title="No outfits yet" body="Choose where you are going, then make an outfit from your own clothes." /></View>
            : width > 0 && outfits.map(o => (
              <Pressable key={o.id} accessibilityRole="button" testID={`outfit-${o.id}`} style={{ width: cardWidth }} onPress={() => router.push(`/outfit/${o.id}`)}>
                <View style={s.photo}>
                  {o.flatlay_path ? <Image source={{ uri: o.flatlay_path }} style={{ width: '100%', height: '100%' }} resizeMode="contain" /> : <OutfitCollage items={o.items} />}
                </View>
                <View style={s.caption}>
                  <Txt kind="strong" style={{ flex: 1 }} numberOfLines={1}>{sentence(o.occasion || 'Everyday')}</Txt>
                  {o.trend && <Txt kind="small" style={s.tag}>On trend</Txt>}
                </View>
                <Txt kind="small" color={C.muted} numberOfLines={2}>{o.rationale || 'Made from your closet.'}</Txt>
              </Pressable>
            ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  maker: { gap: SP.md, marginTop: SP.lg, maxWidth: 560 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.lg, rowGap: SP.xl, marginTop: SP.md },
  photo: { aspectRatio: 1, borderWidth: 1, borderColor: C.divider, borderRadius: 4, overflow: 'hidden', padding: SP.sm },
  free: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  caption: { flexDirection: 'row', alignItems: 'center', gap: SP.sm, marginTop: SP.sm },
  tag: { backgroundColor: C.highlight, paddingHorizontal: 10, paddingVertical: 2, borderRadius: 4, overflow: 'hidden' },
});
