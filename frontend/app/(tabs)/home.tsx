import { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ImageBackground, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import { OutfitCollage } from '@/src/OutfitCollage';
import { api, Outfit } from '@/src/api';
import { showToast, errorMessage } from '@/src/toast';
import { C, SP, F } from '@/src/theme';

const today = new Date().toLocaleDateString('en', { weekday: 'long', month: 'long', day: 'numeric' });

export default function Home() {
  const router = useRouter();
  const [outfit, setOutfit] = useState<Outfit | null>(null);
  const [loading, setLoading] = useState(false);
  const [itemCount, setItemCount] = useState(0);

  useFocusEffect(useCallback(() => {
    api.listWardrobe().then(it => setItemCount(it.length)).catch(() => {});
    api.listOutfits().then(os => setOutfit(os[0] || null)).catch(() => {});
  }, []));

  const generate = async () => {
    setLoading(true);
    try {
      const o = await api.generateOutfit('today');
      setOutfit(o);
    } catch (e) { showToast(errorMessage(e)); }
    setLoading(false);
  };

  return (
    <SafeAreaView style={s.root} testID="home-screen" edges={['top']}>
      <ScrollView contentContainerStyle={{ paddingBottom: SP.xxxl }}>
        <View style={s.header}>
          <Text style={s.date}>{today.toUpperCase()}</Text>
          <Text style={s.greeting}>Good day.</Text>
        </View>

        <Pressable style={s.heroCard} onPress={() => outfit && router.push(`/outfit/${outfit.id}`)} testID="home-daily-outfit">
          {outfit?.flatlay_path ? (
            <ImageBackground source={{ uri: outfit.flatlay_path }} style={{ flex: 1 }}>
              <LinearGradient colors={['transparent', 'rgba(28,27,26,0.85)']} style={s.heroOverlay}>
                <Text style={s.heroEyebrow}>TODAY'S LOOK</Text>
                <Text style={s.heroTitle} numberOfLines={2}>{outfit.rationale || 'Your daily look'}</Text>
              </LinearGradient>
            </ImageBackground>
          ) : outfit ? (
            <View style={{ flex: 1 }}><OutfitCollage items={outfit.items} /><Text style={{ padding: SP.md, color: C.onSurface }}>{outfit.rationale}</Text></View>
          ) : (
            <View style={s.heroEmpty}>
              <Text style={s.heroEyebrow}>TODAY'S LOOK</Text>
              <Text style={s.heroEmptyTitle}>Generate{'\n'}your first outfit.</Text>
              <Pressable
                style={s.heroBtn}
                onPress={itemCount < 1 ? () => router.push('/add-item') : generate}
                disabled={loading}
                testID="home-generate-btn"
              >
                {loading ? <ActivityIndicator color={C.onSurfaceInverse} /> :
                  <Text style={s.heroBtnText}>{itemCount < 1 ? 'Add items' : 'Generate now'}</Text>}
              </Pressable>
            </View>
          )}
        </Pressable>

        <View style={s.section}>
          <Text style={s.sectionTitle}>Quick actions</Text>
          <Pressable style={s.row} onPress={() => router.push('/(tabs)/trends')} testID="home-trends-row">
            <Feather name="trending-up" size={18} color={C.onSurface} />
            <View style={{ flex: 1, marginLeft: SP.md }}>
              <Text style={s.rowTitle}>Style ideas & trends</Text>
              <Text style={s.rowSub}>Offline ideas, with optional online trend reports</Text>
            </View>
            <Feather name="arrow-right" size={18} color={C.muted} />
          </Pressable>
          <Pressable style={s.row} onPress={() => router.push('/(tabs)/stylist')} testID="home-stylist-row">
            <Feather name="message-circle" size={18} color={C.onSurface} />
            <View style={{ flex: 1, marginLeft: SP.md }}>
              <Text style={s.rowTitle}>Ask the stylist</Text>
              <Text style={s.rowSub}>Local styling guide or optional AI chat</Text>
            </View>
            <Feather name="arrow-right" size={18} color={C.muted} />
          </Pressable>
          <Pressable style={s.row} onPress={() => router.push('/color')} testID="home-color-row">
            <Feather name="droplet" size={18} color={C.onSurface} />
            <View style={{ flex: 1, marginLeft: SP.md }}>
              <Text style={s.rowTitle}>Color analysis</Text>
              <Text style={s.rowSub}>Optional AI selfie analysis (uploads your photo)</Text>
            </View>
            <Feather name="arrow-right" size={18} color={C.muted} />
          </Pressable>
          <Pressable style={s.row} onPress={() => router.push('/api-key')} testID="home-key-row">
            <Feather name="key" size={18} color={C.onSurface} />
            <View style={{ flex: 1, marginLeft: SP.md }}>
              <Text style={s.rowTitle}>Optional AI settings</Text>
              <Text style={s.rowSub}>Local tools need no key. Connect AI for extra features.</Text>
            </View>
            <Feather name="arrow-right" size={18} color={C.muted} />
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { paddingHorizontal: SP.xl, paddingTop: SP.lg, paddingBottom: SP.xl },
  date: { fontSize: 11, letterSpacing: 2, color: C.muted, marginBottom: SP.sm },
  greeting: { fontFamily: F.display, fontSize: 38, lineHeight: 42, color: C.onSurface },
  heroCard: { marginHorizontal: SP.xl, height: 420, backgroundColor: C.surfaceSecondary, overflow: 'hidden' },
  heroOverlay: { flex: 1, justifyContent: 'flex-end', padding: SP.xl },
  heroEyebrow: { fontSize: 10, letterSpacing: 2.5, color: C.onSurfaceInverse, marginBottom: SP.sm, opacity: 0.85 },
  heroTitle: { fontFamily: F.display, fontSize: 22, color: C.onSurfaceInverse, lineHeight: 28 },
  heroEmpty: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: SP.xl },
  heroEmptyTitle: { fontFamily: F.display, fontSize: 30, lineHeight: 34, textAlign: 'center', color: C.onSurface, marginBottom: SP.xl, marginTop: SP.md },
  heroBtn: { backgroundColor: C.onSurface, paddingVertical: 14, paddingHorizontal: SP.xl, marginTop: SP.md },
  heroBtnText: { color: C.onSurfaceInverse, letterSpacing: 2, fontWeight: '600', fontSize: 12 },
  section: { paddingHorizontal: SP.xl, paddingTop: SP.xl },
  sectionTitle: { fontSize: 11, letterSpacing: 2, color: C.muted, marginBottom: SP.lg },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: SP.lg, borderBottomWidth: 1, borderBottomColor: C.divider },
  rowTitle: { color: C.onSurface, fontSize: 16, marginBottom: 2 },
  rowSub: { color: C.muted, fontSize: 12 },
});
