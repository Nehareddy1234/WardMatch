import { useState, useEffect } from 'react';
import { View, StyleSheet, Image, Pressable, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import { shownPhoto } from '@/src/mannequin-fit';
import { Mannequin } from '@/src/Mannequin';
import { dayKey, nextDays } from '@/src/wear';
import { OutfitCollage } from '@/src/OutfitCollage';
import { useSettings } from '@/src/settings';
import { api, Outfit, OutfitTip } from '@/src/api';
import { showToast, errorMessage } from '@/src/toast';
import { Txt, Button, TextButton, Chip, Page, sentence, useWide, useLeave } from '@/src/ui';
import { itemName } from '@/src/Rail';
import { C, SP } from '@/src/theme';

export default function OutfitDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const leave = useLeave();
  const { hasKey } = useSettings();
  const [o, setO] = useState<Outfit | null>(null);
  const [tab, setTab] = useState<'mannequin' | 'flatlay' | 'tryon'>('mannequin');
  const wide = useWide();
  const [busy, setBusy] = useState(false);
  const [tips, setTips] = useState<OutfitTip[]>([]);

  useEffect(() => {
    api.getOutfit(id).then(fetched => {
      if (!fetched) { leave(); return; }
      setO(fetched);
      api.improveOutfit(fetched).then(setTips).catch(() => setTips([]));
    }).catch(e => showToast(errorMessage(e)));
  }, [id]);

  const generateTryOn = async (withSelfie: boolean) => {
    if (!hasKey) { router.push('/api-key'); return; }
    setBusy(true);
    try {
      let selfie: string | undefined;
      if (withSelfie) {
        const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.8 });
        if (r.canceled || !r.assets[0].base64) { setBusy(false); return; }
        selfie = r.assets[0].base64;
      }
      const updated = await api.tryOn(id, selfie);
      setO(updated);
      setTab('tryon');
    } catch (e) { showToast(errorMessage(e)); }
    setBusy(false);
  };

  const applyTip = async (itemId: string) => {
    if (!o) return;
    try { const next = await api.applyTip(o, itemId); router.replace(`/outfit/${next.id}`); }
    catch (e) { showToast(errorMessage(e)); }
  };

  const toggleDay = async (day: string) => {
    if (!o) return;
    const dates = o.dates || [];
    const next = dates.includes(day) ? dates.filter(d => d !== day) : [...dates, day].sort();
    try { await api.setOutfitDates(o.id, next); setO({ ...o, dates: next }); } catch (e) { showToast(errorMessage(e)); }
  };

  const saveLook = async () => {
    if (!o) return;
    try {
      await api.saveOutfit(o.id);
      setO({ ...o, saved: true });
      showToast('Outfit saved', 'success');
    } catch (e) { showToast(errorMessage(e)); }
  };

  if (!o) return <Page><ActivityIndicator color={C.brand} style={{ marginTop: SP.xxxl }} /></Page>;

  return (
    <Page testID="outfit-screen" wide
      right={o.saved ? <Txt kind="strong" color={C.brand} style={{ paddingHorizontal: SP.md }}>Saved</Txt> : <View style={{ paddingHorizontal: SP.md }}><TextButton label="Save outfit" onPress={saveLook} testID="outfit-save-btn" /></View>}>
      <View style={wide && { flexDirection: 'row', gap: SP.xxxl, alignItems: 'flex-start' }}>
        <View style={wide && { flex: 1 }}>
          <View style={s.chips}>
            <Chip label="Worn" active={tab === 'mannequin'} onPress={() => setTab('mannequin')} testID="outfit-tab-mannequin" />
            <Chip label="Flat lay" active={tab === 'flatlay'} onPress={() => setTab('flatlay')} testID="outfit-tab-flatlay" />
            {(hasKey || !!o.tryon_path) && <Chip label="Try it on" active={tab === 'tryon'} onPress={() => setTab('tryon')} testID="outfit-tab-tryon" />}
          </View>
          {tab === 'mannequin' ? <View style={{ gap: SP.md }}>
            <Mannequin items={o.items || []} tucked={o.tucked} onPhotos={async () => { const fresh = await api.getOutfit(o.id); if (fresh) setO(fresh); }} />
            <Button label="Change pieces" icon="sliders" kind="secondary" onPress={() => router.push({ pathname: '/studio', params: { outfit: o.id, occasion: o.occasion } })} testID="outfit-mix" style={{ alignSelf: 'center' }} />
          </View> : tab === 'flatlay' ? <View style={s.photo}>
            {o.flatlay_path ? <Image source={{ uri: o.flatlay_path }} style={{ width: '100%', height: '100%' }} resizeMode="contain" /> : <OutfitCollage items={o.items} />}
          </View> : <View style={s.tryon}>
            {!!o.tryon_path && <Image source={{ uri: o.tryon_path }} style={s.photo} resizeMode="contain" />}
            <Txt kind="heading">{o.tryon_path ? 'Make another picture' : 'See this outfit on a person'}</Txt>
            <Txt color={C.muted}>This sends the clothes, and your selfie if you add one, to an online AI service.{hasKey ? '' : ' It needs an AI key.'}</Txt>
            <View style={[s.chips, { marginBottom: 0 }]}>
              <Button label="Show on a model" onPress={() => generateTryOn(false)} busy={busy} testID="tryon-generic-btn" />
              <Button label="Use my selfie" kind="secondary" onPress={() => generateTryOn(true)} disabled={busy} testID="tryon-selfie-btn" />
            </View>
          </View>}
        </View>

        <View style={[{ marginTop: SP.xl }, wide && { flex: 1, marginTop: 0 }]}>
          <Txt kind="title">{sentence(o.occasion || 'Your outfit')}</Txt>
          <Txt style={{ marginTop: SP.md }}>{o.rationale}</Txt>
          {o.trend && <Txt kind="small" color={C.brand} style={{ marginTop: SP.sm }}>Uses current trends</Txt>}

          <Txt kind="heading" style={s.heading}>When will you wear it?</Txt>
          <View style={s.chips}>{nextDays(7).map((d, i) => {
            const day = dayKey(d);
            return <Chip key={day} label={i === 0 ? 'Today' : d.toLocaleDateString('en', { weekday: 'short', day: 'numeric' })} active={!!o.dates?.includes(day)} onPress={() => toggleDay(day)} testID={`wear-day-${i}`} />;
          })}</View>
          {!!o.dates?.length && <Txt kind="small" color={C.muted}>Worn or planned on {o.dates.length} {o.dates.length === 1 ? 'day' : 'days'}. A planned day counts as worn once it arrives.</Txt>}

          <Txt kind="heading" style={s.heading} testID="outfit-tips-label">Make it better</Txt>
          {tips.length === 0 ? <Txt color={C.muted}>Nothing to change. This look is complete.</Txt>
            : tips.map((t, i) => (
              <View key={i} style={s.tip} testID={`outfit-tip-${i}`}>
                <Feather name={t.kind === 'swap' ? 'repeat' : t.kind === 'add' ? 'plus' : t.kind === 'color' ? 'droplet' : 'tag'} size={18} color={C.brand} />
                <Txt style={{ flex: 1 }}>{t.text}</Txt>
                {!!t.itemId && <TextButton label={t.kind === 'add' ? 'Add' : 'Swap'} onPress={() => applyTip(t.itemId!)} />}
              </View>
            ))}

          <Txt kind="heading" style={s.heading}>Pieces</Txt>
          <View style={s.pieces}>{(o.items || []).map(i => (
            <Pressable key={i.id} accessibilityRole="button" style={{ width: 112 }} onPress={() => router.push(`/item/${i.id}`)}>
              <Image source={{ uri: shownPhoto(i) }} style={{ width: 112, height: 112 }} resizeMode="contain" />
              <Txt kind="small" style={{ textAlign: 'center' }} numberOfLines={2}>{itemName(i)}</Txt>
            </Pressable>
          ))}</View>
        </View>
      </View>
    </Page>
  );
}

const s = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.sm, marginBottom: SP.md },
  photo: { width: '100%', aspectRatio: 1 },
  tryon: { gap: SP.md, paddingVertical: SP.lg },
  heading: { marginTop: SP.xxl, marginBottom: SP.sm },
  tip: { flexDirection: 'row', alignItems: 'center', gap: SP.md, paddingVertical: SP.sm, borderBottomWidth: 1, borderBottomColor: C.divider },
  pieces: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.md },
});
