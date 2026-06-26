import { useState } from 'react';
import { View, Text, StyleSheet, Pressable, Image, ActivityIndicator, ScrollView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Feather } from '@expo/vector-icons';
import { api } from '@/src/api';
import { C, SP, F } from '@/src/theme';

type Pending = { b64: string; status: 'idle' | 'processing' | 'done' | 'failed' };

// Helper: ensure we have base64 for every asset (iOS multi-select sometimes omits it)
async function assetToB64(asset: ImagePicker.ImagePickerAsset): Promise<string | null> {
  if (asset.base64 && asset.base64.length > 0) return asset.base64;
  try {
    if (Platform.OS === 'web') {
      // On web, fetch the blob URL and convert
      const res = await fetch(asset.uri);
      const blob = await res.blob();
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = reader.result as string;
          resolve(result.split(',')[1] || '');
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }
    const b64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
    return b64;
  } catch (e) {
    console.log('assetToB64 failed:', e);
    return null;
  }
}

export default function AddItem() {
  const router = useRouter();
  const [items, setItems] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [err, setErr] = useState('');

  const pickCamera = async () => {
    setErr('');
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) { setErr('Camera permission required'); return; }
    setPicking(true);
    try {
      const r = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        base64: true,
        quality: 0.8,
      });
      if (!r.canceled && r.assets[0]) {
        const b = await assetToB64(r.assets[0]);
        if (b) setItems(prev => [...prev, { b64: b, status: 'idle' }]);
      }
    } catch (e) {
      console.log('camera error', e);
      setErr('Could not open camera.');
    }
    setPicking(false);
  };

  const pickLibrary = async () => {
    setErr('');
    // Request media-library permission too (iOS PHPicker doesn't always need it, but be safe)
    const p = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!p.granted) { setErr('Photo library permission required'); return; }
    setPicking(true);
    try {
      const r = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        base64: true,
        quality: 0.8,
        allowsMultipleSelection: true,
        selectionLimit: 10,
      });
      if (r.canceled) { setPicking(false); return; }
      console.log('picked', r.assets.length, 'assets');

      // Resolve base64 in parallel
      const resolved = await Promise.all(
        r.assets.map(async a => {
          const b = await assetToB64(a);
          return b ? { b64: b, status: 'idle' as const } : null;
        })
      );
      const valid = resolved.filter((x): x is Pending => !!x);
      if (valid.length === 0) {
        setErr('Could not read selected photos. Try again or pick fewer.');
      } else {
        setItems(prev => [...prev, ...valid]);
      }
    } catch (e) {
      console.log('library error', e);
      setErr('Could not open library.');
    }
    setPicking(false);
  };

  const remove = (idx: number) => {
    setItems(prev => prev.filter((_, i) => i !== idx));
  };

  const clearAll = () => setItems([]);

  const save = async () => {
    // Only process items not already done
    const toProcess = items.map((it, i) => ({ it, i })).filter(({ it }) => it.status !== 'done');
    if (toProcess.length === 0) { router.back(); return; }

    setBusy(true);
    setErr('');
    setItems(prev => prev.map(it => it.status === 'done' ? it : { ...it, status: 'processing' }));

    await Promise.all(toProcess.map(async ({ it, i }) => {
      try {
        await api.addWardrobe(it.b64);
        setItems(prev => prev.map((p, idx) => idx === i ? { ...p, status: 'done' } : p));
      } catch (e) {
        console.log('save item failed', i, e);
        setItems(prev => prev.map((p, idx) => idx === i ? { ...p, status: 'failed' } : p));
      }
    }));

    setBusy(false);
    // Auto-return if everything succeeded
    setTimeout(() => {
      setItems(prev => {
        if (prev.length > 0 && prev.every(p => p.status === 'done')) {
          router.back();
        }
        return prev;
      });
    }, 700);
  };

  const doneCount = items.filter(i => i.status === 'done').length;
  const failedCount = items.filter(i => i.status === 'failed').length;
  const idleCount = items.filter(i => i.status === 'idle').length;

  return (
    <SafeAreaView style={s.root} testID="add-item-screen">
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} testID="add-item-close-btn">
          <Feather name="x" size={22} color={C.onSurface} />
        </Pressable>
        <Text style={s.headerTitle}>{items.length > 0 ? `${items.length} SELECTED` : 'ADD ITEMS'}</Text>
        {items.length > 0 && !busy ? (
          <Pressable onPress={clearAll} hitSlop={12} testID="add-item-clear-btn">
            <Text style={s.clear}>Clear</Text>
          </Pressable>
        ) : <View style={{ width: 36 }} />}
      </View>

      <ScrollView contentContainerStyle={{ padding: SP.xl, paddingBottom: 140 }}>
        <Text style={s.title}>Add your{'\n'}pieces.</Text>
        <Text style={s.sub}>Pick one or many — we'll remove backgrounds, straighten each garment, and auto-tag them.</Text>

        {items.length === 0 ? (
          <View style={s.empty}>
            <Feather name="image" size={36} color={C.muted} />
            <Text style={s.emptyTxt}>No items selected yet</Text>
            <Text style={s.emptyHint}>Tip: tap Library and select multiple photos (long-press the first, then tap to add more).</Text>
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
                  <View style={[s.thumbOverlay, { backgroundColor: 'rgba(74,107,83,0.78)' }]}>
                    <Feather name="check" size={26} color={C.onSurfaceInverse} />
                  </View>
                )}
                {it.status === 'failed' && (
                  <View style={[s.thumbOverlay, { backgroundColor: 'rgba(150,69,69,0.78)' }]}>
                    <Feather name="alert-triangle" size={22} color={C.onSurfaceInverse} />
                  </View>
                )}
                {it.status === 'idle' && !busy && (
                  <Pressable onPress={() => remove(idx)} style={s.thumbX} hitSlop={8} testID={`add-item-remove-${idx}`}>
                    <Feather name="x" size={14} color={C.onSurfaceInverse} />
                  </Pressable>
                )}
              </View>
            ))}
          </View>
        )}

        <View style={s.actions}>
          <Pressable style={[s.actBtn, picking && { opacity: 0.5 }]} onPress={pickCamera} disabled={busy || picking} testID="add-item-camera-btn">
            <Feather name="camera" size={18} color={C.onSurface} />
            <Text style={s.actTxt}>Camera</Text>
          </Pressable>
          <Pressable style={[s.actBtn, picking && { opacity: 0.5 }]} onPress={pickLibrary} disabled={busy || picking} testID="add-item-library-btn">
            <Feather name="image" size={18} color={C.onSurface} />
            <Text style={s.actTxt}>{picking ? 'Opening…' : items.length > 0 ? 'Add more' : 'Library'}</Text>
          </Pressable>
        </View>
        {!!err && <Text style={s.err}>{err}</Text>}

        {busy && (
          <Text style={s.progress}>
            Processing… {doneCount}/{items.length} done{failedCount > 0 ? ` • ${failedCount} failed` : ''}
          </Text>
        )}
        {!busy && (doneCount > 0 || failedCount > 0) && idleCount === 0 && (
          <Text style={s.progress}>
            ✓ {doneCount} added{failedCount > 0 ? ` • ${failedCount} failed (tap save to retry)` : ''}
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
            {items.length <= 1 ? 'PROCESS & SAVE' : `PROCESS ${items.length} ITEMS`}
          </Text>
        )}
      </Pressable>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: SP.xl, paddingVertical: SP.md, borderBottomWidth: 1, borderBottomColor: C.divider },
  headerTitle: { fontSize: 11, letterSpacing: 2, color: C.onSurface },
  clear: { fontSize: 12, letterSpacing: 1, color: C.brand },
  title: { fontFamily: F.display, fontSize: 34, lineHeight: 38, color: C.onSurface, marginBottom: SP.sm },
  sub: { color: C.muted, fontSize: 14, marginBottom: SP.xl, lineHeight: 20 },
  empty: { aspectRatio: 16 / 9, backgroundColor: C.surfaceSecondary, alignItems: 'center', justifyContent: 'center', marginBottom: SP.lg, gap: SP.sm, padding: SP.xl },
  emptyTxt: { color: C.muted, fontSize: 13 },
  emptyHint: { color: C.muted, fontSize: 11, textAlign: 'center', marginTop: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.sm, marginBottom: SP.lg },
  thumb: { width: '31.5%', aspectRatio: 1, backgroundColor: C.surfaceSecondary, overflow: 'hidden', position: 'relative' },
  thumbImg: { width: '100%', height: '100%' },
  thumbOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(28,27,26,0.5)' },
  thumbX: { position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(28,27,26,0.7)', alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: SP.md },
  actBtn: { flex: 1, borderWidth: 1, borderColor: C.borderStrong, paddingVertical: SP.lg, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: SP.sm },
  actTxt: { color: C.onSurface, fontSize: 13, letterSpacing: 1 },
  err: { color: C.error, marginTop: SP.md, fontSize: 13 },
  progress: { color: C.muted, marginTop: SP.md, fontSize: 13, textAlign: 'center' },
  cta: { position: 'absolute', left: SP.xl, right: SP.xl, bottom: SP.xl, backgroundColor: C.onSurface, paddingVertical: 18, alignItems: 'center' },
  ctaText: { color: C.onSurfaceInverse, letterSpacing: 2, fontWeight: '600' },
});
