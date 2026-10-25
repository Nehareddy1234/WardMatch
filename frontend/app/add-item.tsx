import { useState } from 'react';
import { View, Text, StyleSheet, Pressable, Image, ActivityIndicator, ScrollView, Platform, TextInput, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Feather } from '@expo/vector-icons';
import { useSettings } from '@/src/settings';
import { api } from '@/src/api';
import { C, SP, F, CATEGORIES } from '@/src/theme';

type Pending = { b64: string; original?: string; cleaned?: boolean; classified?: boolean; cleanupError?: string; edited?: { category?: boolean; color?: boolean; tags?: boolean; needs_bottom?: boolean }; note?: string; status: 'idle' | 'processing' | 'done' | 'failed'; category?: string; color?: string; tags?: string; needs_bottom?: boolean };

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
  const { hasKey } = useSettings();
  const [useAI, setUseAI] = useState(false);
  const [cleanup, setCleanup] = useState(true);
  const [items, setItems] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [err, setErr] = useState('');

  const preparePhotos = async (batch = items, offset = 0, alternate = false) => {
    if (busy) return;
    setBusy(true);
    setErr('');
    for (let index = 0; index < batch.length; index++) {
      const original = batch[index];
      if (original.status === 'done') continue;
      const position = offset + index;
      let next: Pending = { ...original, status: 'processing', note: '' };
      const publish = () => { const snapshot = { ...next }; setItems(prev => prev.map((p, i) => i === position ? snapshot : p)); };
      publish();
      const notices: string[] = next.classified && next.note ? [next.note] : [];
      if ((cleanup && !next.cleaned) || alternate) {
        try {
          const source = next.original || next.b64;
          const clean = await api.cleanProductPhoto(source, alternate ? 'birefnet-general-lite' : 'isnet-general-use');
          next = { ...next, original: source, b64: clean, cleaned: true, classified: false, cleanupError: undefined };
          notices.length = 0;
          publish();
        } catch (error: any) { next.cleanupError = error.message || 'Cleanup failed; previous photo retained.'; }
      }
      if (!next.classified && (!cleanup || next.cleaned)) {
        try {
          const suggestion = await api.classifyPhoto(next.b64);
          next = { ...next, classified: true, category: next.edited?.category ? next.category : suggestion.category || undefined,
            color: next.edited?.color ? next.color : suggestion.color, tags: next.edited?.tags ? next.tags : suggestion.tags.join(', '),
            needs_bottom: next.edited?.category || next.edited?.needs_bottom ? next.needs_bottom : suggestion.needs_bottom };
          notices.push(suggestion.needs_review ? 'Uncertain suggestion — please check the category.' : 'Auto-classified — check the labels before saving.');
        } catch (error: any) { notices.push(error.message || 'Classification failed; label manually.'); }
      }
      next = { ...next, status: 'idle', note: notices.join(' ') };
      publish();
    }
    setBusy(false);
  };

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
        if (b) {
          const added: Pending[] = [{ b64: b, status: 'idle' }];
          setItems(prev => [...prev, ...added]);
          await preparePhotos(added, items.length);
        }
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
      const resolved: (Pending | null)[] = await Promise.all(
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
        await preparePhotos(valid, items.length);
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
    if (busy) return;
    if (!useAI && items.some(it => it.status !== 'done' && (!it.category || !it.color?.trim()))) { setErr('Use Auto-classify, then review the category and color for each photo. You can also enter them manually.'); return; }
    if (cleanup && items.some(it => it.status !== 'done' && !it.cleaned)) { setErr('Run Clean & auto-classify first. If cleanup fails, turn it off to save the original.'); return; }
    // Only process items not already done
    const toProcess = items.map((it, i) => ({ it, i })).filter(({ it }) => it.status !== 'done');
    if (toProcess.length === 0) { router.back(); return; }

    setBusy(true);
    setErr('');
    setItems(prev => prev.map(it => it.status === 'done' ? it : { ...it, status: 'processing' }));

    let allSucceeded = true;
    for (const { it, i } of toProcess) {
      try {
        await api.addWardrobe(it.b64, useAI ? undefined : { category: it.category!, color: it.color!.trim(), tags: (it.tags || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean), needs_bottom: it.category === 'tops' || !!it.needs_bottom }, false, !!it.cleaned);
        setItems(prev => prev.map((p, idx) => idx === i ? { ...p, status: 'done' } : p));
      } catch (e: any) {
        allSucceeded = false;
        console.log('save item failed', i, e);
        setErr(e.message || 'Failed to process item');
        setItems(prev => prev.map((p, idx) => idx === i ? { ...p, status: 'failed' } : p));
      }
    }

    setBusy(false);
    if (allSucceeded) router.back();
  };

  const doneCount = items.filter(i => i.status === 'done').length;
  const failedCount = items.filter(i => i.status === 'failed').length;
  const idleCount = items.filter(i => i.status === 'idle').length;

  return (
    <SafeAreaView style={s.root} testID="add-item-screen">
      <View style={s.header}>
        <Pressable onPress={() => router.back()} disabled={busy} hitSlop={12} testID="add-item-close-btn">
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
        <Text style={s.sub}>Photos are cleaned and classified automatically on your local Python service. Review the preview and edit any suggested labels before saving. No paid API or key needed.</Text>

        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
          <Text style={{ flex: 1, color: C.onSurface }}>Product photo cleanup (no AI key)</Text>
          <Switch testID="add-item-cleanup-toggle" accessibilityLabel="Product photo cleanup" value={cleanup} onValueChange={setCleanup} disabled={busy} />
        </View>
        {cleanup && <Text style={s.sub}>Requires the Python backend on your computer. Removes background and straightens onto a white square. First use downloads a model. Inspect connected hangers and strings after processing; automatic removal is not guaranteed.</Text>}
        {hasKey && <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 16 }}><Text style={{ flex: 1, color: C.onSurface }}>Use online AI tagging (uploads photos)</Text><Switch value={useAI} onValueChange={setUseAI} disabled={busy} /></View>}
        {items.length > 0 && <Pressable style={[s.actBtn, { marginBottom: 16 }]} disabled={busy || picking} onPress={() => preparePhotos()} testID="add-item-prepare-btn"><Text style={s.actTxt}>{busy ? 'Processing locally…' : cleanup ? 'Clean & auto-classify' : 'Auto-classify'}</Text></Pressable>}
        {items.length === 0 ? (
          <View style={s.empty}>
            <Feather name="image" size={36} color={C.muted} />
            <Text style={s.emptyTxt}>No items selected yet</Text>
            <Text style={s.emptyHint}>Tip: tap Library and select multiple photos (long-press the first, then tap to add more).</Text>
          </View>
        ) : (
          <View style={s.grid}>
            {items.map((it, idx) => (
              <View key={idx} style={[s.thumb, !useAI && { width: '100%', aspectRatio: undefined, paddingBottom: 12 }]} testID={`add-item-thumb-${idx}`}>
                {!!it.cleanupError && <Text accessibilityRole="alert" style={{ padding: 12, color: C.error }}>Background removal failed; previous photo retained. {it.cleanupError}</Text>}
                <Image source={{ uri: `data:image/${it.b64.startsWith('iVBOR') ? 'png' : 'jpeg'};base64,${it.b64}` }} style={[s.thumbImg, !useAI && { height: 280, backgroundColor: '#fff' }]} resizeMode="contain" />
                {it.cleaned && <Text style={{ padding: 10, color: C.brand }}>Background removed · ready to review</Text>}
                {!!it.note && <Text style={{ padding: 10, color: C.muted }}>{it.note}</Text>}
                {it.status !== 'done' && <Pressable disabled={busy || picking} onPress={() => preparePhotos([it], idx, true)} testID={`add-item-alternate-${idx}`}><Text style={{ padding: 10, color: C.brand }}>Try alternate cleanup (local BiRefNet)</Text></Pressable>}
                {!!it.original && !busy && it.status !== 'done' && <Pressable onPress={() => { setCleanup(false); setItems(prev => prev.map((p, i) => i === idx ? { ...p, b64: p.original!, original: undefined, cleaned: false } : p)); }}><Text style={{ padding: 10, color: C.brand }}>Use original photo</Text></Pressable>}
                {!useAI && <View style={{ padding: 12, gap: 10 }}>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{CATEGORIES.filter(c => c !== 'all').map(c => <Pressable key={c} disabled={busy || it.status === 'done'} onPress={() => setItems(prev => prev.map((p, i) => i === idx ? { ...p, category: c, needs_bottom: c === 'tops', edited: { ...p.edited, category: true } } : p))} style={{ padding: 8, backgroundColor: it.category === c ? C.onSurface : C.surface }}><Text style={{ color: it.category === c ? C.onSurfaceInverse : C.onSurface }}>{c}</Text></Pressable>)}</View>
                  <TextInput accessibilityLabel="Garment color" editable={!busy && it.status !== 'done'} placeholder="Color (e.g. navy blue)" value={it.color || ''} onChangeText={color => setItems(prev => prev.map((p, i) => i === idx ? { ...p, color, edited: { ...p.edited, color: true } } : p))} style={{ padding: 10, color: C.onSurface, backgroundColor: C.surface }} />
                  <TextInput accessibilityLabel="Occasion and style tags" editable={!busy && it.status !== 'done'} placeholder="Tags: casual, office, sport, cotton" value={it.tags || ''} onChangeText={tags => setItems(prev => prev.map((p, i) => i === idx ? { ...p, tags, edited: { ...p.edited, tags: true } } : p))} style={{ padding: 10, color: C.onSurface, backgroundColor: C.surface }} />
                  {it.category === 'dresses' && <View style={{ flexDirection: 'row', alignItems: 'center' }}><Text style={{ flex: 1 }}>Needs a bottom (kurti / tunic)</Text><Switch disabled={busy || it.status === 'done'} value={!!it.needs_bottom} onValueChange={needs_bottom => setItems(prev => prev.map((p, i) => i === idx ? { ...p, needs_bottom, edited: { ...p.edited, needs_bottom: true } } : p))} /></View>}
                </View>}
                {it.status === 'processing'  && (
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
        disabled={items.length === 0 || busy || picking}
        onPress={save}
        testID="add-item-save-btn"
      >
        {busy ? <ActivityIndicator color={C.onSurfaceInverse} /> : (
          <Text style={s.ctaText}>
            {useAI ? 'TAG WITH AI & SAVE' : 'SAVE ON DEVICE'}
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
