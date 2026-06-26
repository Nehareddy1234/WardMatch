import { useState } from 'react';
import { View, Text, StyleSheet, Pressable, Image, ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import { api } from '@/src/api';
import { C, SP, F } from '@/src/theme';

type Pending = { b64: string; status: 'idle' | 'processing' | 'done' | 'failed' };

export default function AddItem() {
  const router = useRouter();
  const [items, setItems] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const pickCamera = async () => {
    setErr('');
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) { setErr('Camera permission required'); return; }
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, base64: true, quality: 0.8 });
    if (!r.canceled && r.assets[0].base64) {
      setItems(prev => [...prev, { b64: r.assets[0].base64!, status: 'idle' }]);
    }
  };

  const pickLibrary = async () => {
    setErr('');
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      base64: true,
      quality: 0.8,
      allowsMultipleSelection: true,
      selectionLimit: 10,
    });
    if (r.canceled) return;
    const newOnes: Pending[] = r.assets.filter(a => !!a.base64).map(a => ({ b64: a.base64!, status: 'idle' }));
    setItems(prev => [...prev, ...newOnes]);
  };

  const remove = (idx: number) => {
    setItems(prev => prev.filter((_, i) => i !== idx));
  };

  const save = async () => {
    if (items.length === 0) return;
    setBusy(true);
    setErr('');
    // Mark all as processing
    setItems(prev => prev.map(it => ({ ...it, status: 'processing' })));

    // Process in parallel; update each as it completes
    await Promise.all(items.map(async (it, idx) => {
      try {
        await api.addWardrobe(it.b64);
        setItems(prev => prev.map((p, i) => i === idx ? { ...p, status: 'done' } : p));
      } catch {
        setItems(prev => prev.map((p, i) => i === idx ? { ...p, status: 'failed' } : p));
      }
    }));

    setBusy(false);
    // If all succeeded, go back
    setTimeout(() => {
      setItems(prev => {
        if (prev.every(p => p.status === 'done')) {
          router.back();
        }
        return prev;
      });
    }, 600);
  };

  const doneCount = items.filter(i => i.status === 'done').length;
  const failedCount = items.filter(i => i.status === 'failed').length;

  return (
    <SafeAreaView style={s.root} testID="add-item-screen">
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} testID="add-item-close-btn">
          <Feather name="x" size={22} color={C.onSurface} />
        </Pressable>
        <Text style={s.headerTitle}>Add items</Text>
        <View style={{ width: 22 }} />
      </View>

      <ScrollView contentContainerStyle={{ padding: SP.xl, paddingBottom: 140 }}>
        <Text style={s.title}>Photograph{'\n'}your pieces.</Text>
        <Text style={s.sub}>Pick one or many. We'll remove backgrounds and auto-tag each item.</Text>

        {items.length === 0 ? (
          <View style={s.empty}>
            <Feather name="image" size={36} color={C.muted} />
            <Text style={s.emptyTxt}>No items selected yet</Text>
          </View>
        ) : (
          <View style={s.grid}>
            {items.map((it, idx) => (
              <View key={idx} style={s.thumb} testID={`add-item-thumb-${idx}`}>
                <Image source={{ uri: `data:image/jpeg;base64,${it.b64}` }} style={s.thumbImg} resizeMode="cover" />
                {it.status === 'processing' && (
                  <View style={s.thumbOverlay}><ActivityIndicator color={C.onSurfaceInverse} /></View>
                )}
                {it.status === 'done' && (
                  <View style={[s.thumbOverlay, { backgroundColor: 'rgba(74,107,83,0.7)' }]}>
                    <Feather name="check" size={26} color={C.onSurfaceInverse} />
                  </View>
                )}
                {it.status === 'failed' && (
                  <View style={[s.thumbOverlay, { backgroundColor: 'rgba(150,69,69,0.7)' }]}>
                    <Feather name="alert-triangle" size={22} color={C.onSurfaceInverse} />
                  </View>
                )}
                {it.status === 'idle' && (
                  <Pressable onPress={() => remove(idx)} style={s.thumbX} hitSlop={8} testID={`add-item-remove-${idx}`}>
                    <Feather name="x" size={14} color={C.onSurfaceInverse} />
                  </Pressable>
                )}
              </View>
            ))}
          </View>
        )}

        <View style={s.actions}>
          <Pressable style={s.actBtn} onPress={pickCamera} disabled={busy} testID="add-item-camera-btn">
            <Feather name="camera" size={18} color={C.onSurface} />
            <Text style={s.actTxt}>Camera</Text>
          </Pressable>
          <Pressable style={s.actBtn} onPress={pickLibrary} disabled={busy} testID="add-item-library-btn">
            <Feather name="image" size={18} color={C.onSurface} />
            <Text style={s.actTxt}>Library{items.length > 0 ? ' (add more)' : ''}</Text>
          </Pressable>
        </View>
        {!!err && <Text style={s.err}>{err}</Text>}

        {busy && (
          <Text style={s.progress}>
            Processing… {doneCount}/{items.length} done{failedCount > 0 ? ` • ${failedCount} failed` : ''}
          </Text>
        )}
        {!busy && failedCount > 0 && (
          <Text style={s.progress}>
            {doneCount} added • {failedCount} failed — tap save to retry the failed ones, or remove them.
          </Text>
        )}
      </ScrollView>

      <Pressable
        style={[s.cta, (items.length === 0 || busy) && { opacity: 0.4 }]}
        disabled={items.length === 0 || busy}
        onPress={save}
        testID="add-item-save-btn"
      >
        {busy ? <ActivityIndicator color={C.onSurfaceInverse} /> : (
          <Text style={s.ctaText}>
            {items.length === 1 ? 'PROCESS & SAVE' : items.length > 1 ? `PROCESS ${items.length} ITEMS` : 'PROCESS & SAVE'}
          </Text>
        )}
      </Pressable>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: SP.xl, paddingVertical: SP.md, borderBottomWidth: 1, borderBottomColor: C.divider },
  headerTitle: { fontSize: 12, letterSpacing: 2, color: C.onSurface },
  title: { fontFamily: F.display, fontSize: 34, lineHeight: 38, color: C.onSurface, marginBottom: SP.sm },
  sub: { color: C.muted, fontSize: 14, marginBottom: SP.xl },
  empty: { aspectRatio: 16 / 9, backgroundColor: C.surfaceSecondary, alignItems: 'center', justifyContent: 'center', marginBottom: SP.lg, gap: SP.sm },
  emptyTxt: { color: C.muted, fontSize: 13 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.sm, marginBottom: SP.lg },
  thumb: { width: '31%', aspectRatio: 1, backgroundColor: C.surfaceSecondary, overflow: 'hidden', position: 'relative' },
  thumbImg: { width: '100%', height: '100%' },
  thumbOverlay: { position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(28,27,26,0.5)' },
  thumbX: { position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(28,27,26,0.7)', alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: SP.md },
  actBtn: { flex: 1, borderWidth: 1, borderColor: C.borderStrong, paddingVertical: SP.lg, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: SP.sm },
  actTxt: { color: C.onSurface, fontSize: 13, letterSpacing: 1 },
  err: { color: C.error, marginTop: SP.md },
  progress: { color: C.muted, marginTop: SP.md, fontSize: 13, textAlign: 'center' },
  cta: { position: 'absolute', left: SP.xl, right: SP.xl, bottom: SP.xl, backgroundColor: C.onSurface, paddingVertical: 18, alignItems: 'center' },
  ctaText: { color: C.onSurfaceInverse, letterSpacing: 2, fontWeight: '600' },
});
