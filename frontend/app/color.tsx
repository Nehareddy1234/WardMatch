import { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable, Image, ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import { useSettings } from '@/src/settings';
import { api } from '@/src/api';
import { showToast, errorMessage } from '@/src/toast';
import { C, SP, F } from '@/src/theme';

export default function ColorAnalysis() {
  const router = useRouter();
  const { hasKey } = useSettings();
  const [b64, setB64] = useState<string | null>(null);
  const [result, setResult] = useState<{ season: string; description: string; best_colors: string[]; avoid_colors: string[] } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.latestColor().then(r => { if (r?.season) setResult(r as any); }); }, []);

  const pick = async () => {
    if (!hasKey) { router.push('/api-key'); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.8 });
    if (!r.canceled && r.assets[0].base64) { setB64(r.assets[0].base64); setResult(null); }
  };

  const analyze = async () => {
    if (!b64) return;
    setBusy(true);
    try { setResult(await api.colorAnalyze(b64)); } catch (e) { showToast(errorMessage(e)); }
    setBusy(false);
  };

  return (
    <SafeAreaView style={s.root} testID="color-screen">
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}><Feather name="arrow-left" size={22} color={C.onSurface} /></Pressable>
        <Text style={s.headerTxt}>COLOR ANALYSIS</Text>
        <View style={{ width: 22 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: SP.xl, paddingBottom: 120 }}>
        <Text style={s.title}>Discover your{'\n'}seasonal palette.</Text>
        <Text style={s.sub}>Optional online AI analysis. Your selfie is uploaded to the backend and AI provider; a key is required.</Text>

        <Pressable style={s.uploader} onPress={pick} testID="color-upload-btn">
          {b64 ? (
            <Image source={{ uri: `data:image/jpeg;base64,${b64}` }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
          ) : (
            <View style={s.uploadEmpty}><Feather name="camera" size={28} color={C.muted} /><Text style={s.uploadTxt}>Tap to upload selfie</Text></View>
          )}
        </Pressable>

        {b64 && !result && (
          <Pressable style={s.cta} onPress={analyze} disabled={busy} testID="color-analyze-btn">
            {busy ? <ActivityIndicator color={C.onSurfaceInverse} /> : <Text style={s.ctaText}>Analyze</Text>}
          </Pressable>
        )}

        {result && (
          <View style={s.result}>
            <Text style={s.eyebrow}>YOUR SEASON</Text>
            <Text style={s.season}>{result.season}</Text>
            <Text style={s.desc}>{result.description}</Text>

            <Text style={s.swatchLabel}>BEST COLORS</Text>
            <View style={s.swatchGrid}>
              {result.best_colors.map((c, i) => (
                <View key={i} style={s.swatchCard}>
                  <View style={[s.swatch, { backgroundColor: c }]} />
                  <Text style={s.swatchHex}>{c.toUpperCase()}</Text>
                </View>
              ))}
            </View>

            <Text style={s.swatchLabel}>AVOID</Text>
            <View style={s.swatchGrid}>
              {result.avoid_colors.map((c, i) => (
                <View key={i} style={s.swatchCard}>
                  <View style={[s.swatch, { backgroundColor: c }]} />
                  <Text style={s.swatchHex}>{c.toUpperCase()}</Text>
                </View>
              ))}
            </View>

            <Pressable style={[s.cta, { marginTop: SP.xl }]} onPress={() => { setResult(null); setB64(null); }}>
              <Text style={s.ctaText}>Re-analyze</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: SP.xl, paddingVertical: SP.md, borderBottomWidth: 1, borderBottomColor: C.divider },
  headerTxt: { fontSize: 11, letterSpacing: 2, color: C.onSurface },
  title: { fontFamily: F.display, fontSize: 34, lineHeight: 38, color: C.onSurface, marginBottom: SP.sm },
  sub: { color: C.muted, fontSize: 14, marginBottom: SP.xl },
  uploader: { aspectRatio: 1, backgroundColor: C.surfaceSecondary, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  uploadEmpty: { alignItems: 'center' },
  uploadTxt: { color: C.muted, marginTop: SP.sm },
  cta: { backgroundColor: C.onSurface, paddingVertical: 16, alignItems: 'center', marginTop: SP.xl },
  ctaText: { color: C.onSurfaceInverse, letterSpacing: 2, fontWeight: '600' },
  result: { marginTop: SP.xl },
  eyebrow: { fontSize: 10, letterSpacing: 2, color: C.muted, marginBottom: SP.sm },
  season: { fontFamily: F.display, fontSize: 32, color: C.onSurface, marginBottom: SP.sm },
  desc: { color: C.onSurface, fontSize: 14, lineHeight: 22, marginBottom: SP.xl },
  swatchLabel: { fontSize: 11, letterSpacing: 2, color: C.muted, marginTop: SP.lg, marginBottom: SP.md },
  swatchGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.sm },
  swatchCard: { width: '31%', alignItems: 'center' },
  swatch: { width: '100%', aspectRatio: 1, borderWidth: 1, borderColor: C.border },
  swatchHex: { fontSize: 10, color: C.muted, marginTop: 4 },
});
