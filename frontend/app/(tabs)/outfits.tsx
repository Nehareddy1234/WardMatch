import { useState, useCallback } from 'react';
import { View, Text, StyleSheet, FlatList, Pressable, Image, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { api, Outfit } from '@/src/api';
import { C, SP, F } from '@/src/theme';

export default function Outfits() {
  const router = useRouter();
  const [outfits, setOutfits] = useState<Outfit[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setOutfits(await api.listOutfits()); } catch {}
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const generate = async () => {
    setBusy(true);
    try {
      const o = await api.generateOutfit('today');
      router.push(`/outfit/${o.id}`);
      load();
    } catch (e) {}
    setBusy(false);
  };

  return (
    <SafeAreaView style={s.root} edges={['top']} testID="outfits-screen">
      <View style={s.header}>
        <Text style={s.title}>Outfits</Text>
        <Text style={s.count}>{outfits.length} looks</Text>
      </View>

      {outfits.length === 0 ? (
        <View style={s.center}>
          <Feather name="layers" size={32} color={C.muted} />
          <Text style={s.emptyT}>No outfits yet.</Text>
          <Text style={s.emptyS}>Generate your first AI-styled look.</Text>
        </View>
      ) : (
        <FlatList
          data={outfits}
          keyExtractor={(o) => o.id}
          contentContainerStyle={{ paddingHorizontal: SP.xl, paddingBottom: 140, gap: SP.lg }}
          renderItem={({ item }) => (
            <Pressable testID={`outfit-${item.id}`} style={s.card} onPress={() => router.push(`/outfit/${item.id}`)}>
              <View style={s.cardImg}>
                {item.flatlay_b64 ? (
                  <Image source={{ uri: `data:image/png;base64,${item.flatlay_b64}` }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                ) : (
                  <View style={s.cardImgPh}><Feather name="image" size={28} color={C.muted} /></View>
                )}
              </View>
              <View style={s.cardMeta}>
                <Text style={s.cardOccasion}>{(item.occasion || 'look').toUpperCase()}</Text>
                <Text style={s.cardRationale} numberOfLines={2}>{item.rationale || 'A curated combination from your closet.'}</Text>
              </View>
            </Pressable>
          )}
        />
      )}

      <Pressable style={s.fab} onPress={generate} disabled={busy} testID="outfits-generate-fab">
        {busy ? <ActivityIndicator color={C.onSurfaceInverse} /> : (
          <>
            <Feather name="zap" size={16} color={C.onSurfaceInverse} />
            <Text style={s.fabText}>GENERATE</Text>
          </>
        )}
      </Pressable>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { paddingHorizontal: SP.xl, paddingTop: SP.lg, paddingBottom: SP.lg, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  title: { fontFamily: F.display, fontSize: 40, color: C.onSurface },
  count: { color: C.muted, fontSize: 12, letterSpacing: 1.5, paddingBottom: SP.sm },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SP.xl },
  emptyT: { fontFamily: F.display, fontSize: 22, color: C.onSurface, marginTop: SP.md },
  emptyS: { color: C.muted, marginTop: SP.sm, textAlign: 'center' },
  card: { backgroundColor: C.surfaceSecondary },
  cardImg: { aspectRatio: 4 / 5, overflow: 'hidden' },
  cardImgPh: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.surfaceTertiary },
  cardMeta: { padding: SP.lg },
  cardOccasion: { fontSize: 10, letterSpacing: 2, color: C.muted, marginBottom: SP.sm },
  cardRationale: { fontFamily: F.display, fontSize: 16, color: C.onSurface, lineHeight: 22 },
  fab: { position: 'absolute', alignSelf: 'center', bottom: 24, backgroundColor: C.onSurface, paddingHorizontal: SP.xl, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999 },
  fabText: { color: C.onSurfaceInverse, letterSpacing: 2, fontWeight: '600', fontSize: 12 },
});
