import { useState } from 'react';
import { View, Text, StyleSheet, Pressable, Image, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import { api } from '@/src/api';
import { C, SP, F } from '@/src/theme';

export default function AddItem() {
  const router = useRouter();
  const [b64, setB64] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const pick = async (mode: 'camera' | 'library') => {
    setErr('');
    const fn = mode === 'camera' ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
    if (mode === 'camera') {
      const p = await ImagePicker.requestCameraPermissionsAsync();
      if (!p.granted) { setErr('Camera permission required'); return; }
    }
    const r = await fn({ mediaTypes: ImagePicker.MediaTypeOptions.Images, base64: true, quality: 0.8 });
    if (!r.canceled && r.assets[0].base64) setB64(r.assets[0].base64);
  };

  const save = async () => {
    if (!b64) return;
    setBusy(true);
    try {
      await api.addWardrobe(b64);
      router.back();
    } catch (e: any) {
      setErr('Could not add item. Try a different photo.');
    }
    setBusy(false);
  };

  return (
    <SafeAreaView style={s.root} testID="add-item-screen">
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} testID="add-item-close-btn">
          <Feather name="x" size={22} color={C.onSurface} />
        </Pressable>
        <Text style={s.headerTitle}>Add item</Text>
        <View style={{ width: 22 }} />
      </View>

      <View style={s.body}>
        <Text style={s.title}>Photograph{'\n'}a piece.</Text>
        <Text style={s.sub}>We'll remove the background and auto-tag it for you.</Text>

        <View style={s.preview}>
          {b64 ? (
            <Image source={{ uri: `data:image/jpeg;base64,${b64}` }} style={s.img} resizeMode="contain" />
          ) : (
            <Feather name="image" size={36} color={C.muted} />
          )}
        </View>

        <View style={s.actions}>
          <Pressable style={s.actBtn} onPress={() => pick('camera')} testID="add-item-camera-btn">
            <Feather name="camera" size={18} color={C.onSurface} />
            <Text style={s.actTxt}>Camera</Text>
          </Pressable>
          <Pressable style={s.actBtn} onPress={() => pick('library')} testID="add-item-library-btn">
            <Feather name="image" size={18} color={C.onSurface} />
            <Text style={s.actTxt}>Library</Text>
          </Pressable>
        </View>
        {!!err && <Text style={s.err}>{err}</Text>}
      </View>

      <Pressable style={[s.cta, (!b64 || busy) && { opacity: 0.4 }]} disabled={!b64 || busy} onPress={save} testID="add-item-save-btn">
        {busy ? <ActivityIndicator color={C.onSurfaceInverse} /> : <Text style={s.ctaText}>Process & Save</Text>}
      </Pressable>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: SP.xl, paddingVertical: SP.md, borderBottomWidth: 1, borderBottomColor: C.divider },
  headerTitle: { fontSize: 12, letterSpacing: 2, color: C.onSurface },
  body: { flex: 1, padding: SP.xl },
  title: { fontFamily: F.display, fontSize: 34, lineHeight: 38, color: C.onSurface, marginBottom: SP.sm },
  sub: { color: C.muted, fontSize: 14, marginBottom: SP.xl },
  preview: { aspectRatio: 1, backgroundColor: C.surfaceSecondary, alignItems: 'center', justifyContent: 'center', marginBottom: SP.xl },
  img: { width: '90%', height: '90%' },
  actions: { flexDirection: 'row', gap: SP.md },
  actBtn: { flex: 1, borderWidth: 1, borderColor: C.borderStrong, paddingVertical: SP.lg, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: SP.sm },
  actTxt: { color: C.onSurface, fontSize: 13, letterSpacing: 1 },
  err: { color: C.error, marginTop: SP.md },
  cta: { backgroundColor: C.onSurface, paddingVertical: 18, alignItems: 'center', margin: SP.xl, marginTop: 0 },
  ctaText: { color: C.onSurfaceInverse, letterSpacing: 2, fontWeight: '600' },
});
