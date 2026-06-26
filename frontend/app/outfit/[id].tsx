import { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Image, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import { api, Outfit } from '@/src/api';
import { C, SP, F } from '@/src/theme';

export default function OutfitDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [o, setO] = useState<Outfit | null>(null);
  const [tab, setTab] = useState<'flatlay' | 'tryon'>('flatlay');
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.getOutfit(id).then(setO); }, [id]);

  const generateTryOn = async (withSelfie: boolean) => {
    setBusy(true);
    try {
      let selfie: string | undefined;
      if (withSelfie) {
        const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, base64: true, quality: 0.8 });
        if (r.canceled || !r.assets[0].base64) { setBusy(false); return; }
        selfie = r.assets[0].base64;
      }
      const updated = await api.tryOn(id, selfie);
      setO(updated);
      setTab('tryon');
    } catch {}
    setBusy(false);
  };

  const saveLook = async () => { if (o) { await api.saveOutfit(o.id); setO({ ...o, saved: true }); } };

  if (!o) return <SafeAreaView style={s.root}><ActivityIndicator color={C.brand} style={{ marginTop: 80 }} /></SafeAreaView>;

  const imageB64 = tab === 'flatlay' ? o.flatlay_b64 : o.tryon_b64;

  return (
    <SafeAreaView style={s.root} testID="outfit-screen">
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}><Feather name="arrow-left" size={22} color={C.onSurface} /></Pressable>
        <Pressable onPress={saveLook} hitSlop={12} testID="outfit-save-btn">
          <Feather name={o.saved ? 'bookmark' : 'bookmark'} size={20} color={o.saved ? C.brand : C.onSurface} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 140 }}>
        <View style={s.tabs}>
          <Pressable onPress={() => setTab('flatlay')} style={[s.tab, tab === 'flatlay' && s.tabActive]} testID="outfit-tab-flatlay">
            <Text style={[s.tabText, tab === 'flatlay' && s.tabTextActive]}>FLAT LAY</Text>
          </Pressable>
          <Pressable onPress={() => setTab('tryon')} style={[s.tab, tab === 'tryon' && s.tabActive]} testID="outfit-tab-tryon">
            <Text style={[s.tabText, tab === 'tryon' && s.tabTextActive]}>TRY ON</Text>
          </Pressable>
        </View>

        <View style={s.imgWrap}>
          {imageB64 ? (
            <Image source={{ uri: `data:image/png;base64,${imageB64}` }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
          ) : (
            <View style={s.imgEmpty}>
              <Feather name="image" size={28} color={C.muted} />
              <Text style={s.imgEmptyTxt}>No try-on yet</Text>
              <Pressable style={s.genBtn} onPress={() => generateTryOn(false)} disabled={busy} testID="tryon-generic-btn">
                {busy ? <ActivityIndicator color={C.onSurfaceInverse} /> : <Text style={s.genBtnTxt}>Generate on model</Text>}
              </Pressable>
              <Pressable style={[s.genBtn, { backgroundColor: 'transparent', borderWidth: 1, borderColor: C.onSurface, marginTop: SP.sm }]} onPress={() => generateTryOn(true)} disabled={busy} testID="tryon-selfie-btn">
                <Text style={[s.genBtnTxt, { color: C.onSurface }]}>Try on me (upload selfie)</Text>
              </Pressable>
            </View>
          )}
        </View>

        <View style={s.body}>
          <Text style={s.eyebrow}>{(o.occasion || 'look').toUpperCase()}</Text>
          <Text style={s.rationale}>{o.rationale}</Text>

          <Text style={s.itemsLabel}>THE PIECES</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: SP.md, paddingRight: SP.xl }}>
            {(o.items || []).map(it => (
              <Pressable key={it.id} style={s.pieceCard} onPress={() => router.push(`/item/${it.id}`)}>
                <View style={s.pieceImg}>
                  <Image source={{ uri: `data:image/png;base64,${it.image_b64}` }} style={{ width: '85%', height: '85%' }} resizeMode="contain" />
                </View>
                <Text style={s.pieceCat}>{it.category}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: SP.xl, paddingVertical: SP.md },
  tabs: { flexDirection: 'row', marginHorizontal: SP.xl, marginBottom: SP.md },
  tab: { flex: 1, paddingVertical: SP.md, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: C.divider },
  tabActive: { borderBottomColor: C.onSurface },
  tabText: { fontSize: 11, letterSpacing: 2, color: C.muted },
  tabTextActive: { color: C.onSurface, fontWeight: '600' },
  imgWrap: { aspectRatio: 4 / 5, backgroundColor: C.surfaceSecondary, marginHorizontal: SP.xl, overflow: 'hidden' },
  imgEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SP.xl },
  imgEmptyTxt: { color: C.muted, marginTop: SP.sm, marginBottom: SP.lg },
  genBtn: { backgroundColor: C.onSurface, paddingVertical: 12, paddingHorizontal: SP.xl },
  genBtnTxt: { color: C.onSurfaceInverse, letterSpacing: 1.5, fontWeight: '600', fontSize: 12 },
  body: { padding: SP.xl },
  eyebrow: { fontSize: 10, letterSpacing: 2, color: C.muted, marginBottom: SP.sm },
  rationale: { fontFamily: F.display, fontSize: 22, lineHeight: 30, color: C.onSurface, marginBottom: SP.xl },
  itemsLabel: { fontSize: 11, letterSpacing: 2, color: C.muted, marginBottom: SP.md },
  pieceCard: { width: 110 },
  pieceImg: { width: 110, height: 110, backgroundColor: C.surfaceSecondary, alignItems: 'center', justifyContent: 'center' },
  pieceCat: { fontSize: 12, color: C.onSurface, marginTop: SP.sm, textTransform: 'capitalize' },
});
