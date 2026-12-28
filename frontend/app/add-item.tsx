import { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet, Image, ActivityIndicator, Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSettings } from '@/src/settings';
import { api, ClothingSuggestion } from '@/src/api';
import { garmentName, isButtonUp, setButtonUp } from '@/src/outfit-rules';
import { onPhotoProgress, serviceless } from '@/src/device-photos';
import { EnhancePanel } from '@/src/EnhancePanel';
import { Txt, Button, Toggle, TextButton, IconButton, Chip, Disclosure, Field, Page, sentence, useLeave } from '@/src/ui';
import { C, SP, CATEGORIES } from '@/src/theme';

type Pending = { b64: string; original?: string; beforeEnhance?: string; autoMade?: 'enhanced' | 'redrawn'; enhanceNote?: string; autoDone?: boolean; /** Best guess at the type, used for enhancing until the person picks one. */ guess?: string; /** Type the AI was told, so picking another one enhances again. */ enhancedAs?: string; beforeRetouch?: string; smoothed?: boolean; cropped?: boolean; cleanupModel?: 'isnet-general-use' | 'birefnet-general-lite'; cleaned?: boolean; classified?: boolean; cleanupError?: string; edited?: { category?: boolean; color?: boolean; tags?: boolean; needs_bottom?: boolean }; note?: string; status: 'idle' | 'processing' | 'done' | 'failed'; category?: string; color?: string; tags?: string; guesses?: Record<string, string>; needs_bottom?: boolean };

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

const tagList = (tags?: string) => (tags || '').split(',').map(t => t.trim()).filter(Boolean);
const FILLED = 'Named from your photo. Check it before saving.';
const photoUri = (b64: string) => `data:image/${b64.startsWith('iVBOR') ? 'png' : 'jpeg'};base64,${b64}`;

export default function AddItem() {
  const leave = useLeave();
  const router = useRouter();
  const [ownPhotos, setOwnPhotos] = useState(false);
  useFocusEffect(useCallback(() => { api.photoAccount().then(a => setOwnPhotos(a === 'cloudflare')); }, []));
  const { hasKey } = useSettings();
  const [useAI, setUseAI] = useState(false);
  const [cleanup, setCleanup] = useState(true);
  const [items, setItems] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [showBefore, setShowBefore] = useState<number | null>(null);
  const [settings, setSettings] = useState(false);
  const [editing, setEditing] = useState<number[]>([]);
  const [err, setErr] = useState('');
  const [autoAI, setAutoAI] = useState(true);
  useEffect(() => { api.getAutoAI().then(setAutoAI); }, []);
  const [progress, setProgress] = useState('');
  useEffect(() => onPhotoProgress(setProgress), []);

  const update = (idx: number, patch: Partial<Pending>) => setItems(prev => prev.map((p, i) => i === idx ? { ...p, ...patch } : p));
  // Runs once per cut-out, as soon as we know what the piece is.
  const enhanced = async (it: Pending): Promise<Pending> => {
    const category = it.category || it.guess;
    try {
      const result = await api.autoEnhance(it.b64, { category, color: it.color, tags: !it.category ? [it.guesses?.[category || ''] || ''].filter(Boolean) : (it.tags || '').split(',').map(t => t.trim()).filter(Boolean) }, await api.getAutoAI());
      return { ...it, b64: result.b64, beforeEnhance: it.b64, autoMade: result.made, autoDone: true, enhancedAs: category,
        enhanceNote: result.reason && `This is only a cut-out for now. ${result.reason} Save it, and the closet makes the shop photo later.` };
    } catch (e: any) { return { ...it, autoDone: true, enhancedAs: category, enhanceNote: `Not enhanced. ${e?.message || ''}`.trim() }; }
  };
  // Fills in the labels, without touching what the person already changed.
  const labelled = (it: Pending, suggestion: ClothingSuggestion): Pending => ({ ...it, classified: true,
    category: it.edited?.category ? it.category : (!suggestion.needs_review && suggestion.category) || undefined,
    guess: suggestion.category || undefined, color: it.edited?.color ? it.color : suggestion.color,
    tags: it.edited?.tags ? it.tags : suggestion.needs_review ? '' : suggestion.tags.join(', '), guesses: suggestion.guesses,
    needs_bottom: it.edited?.category || it.edited?.needs_bottom ? it.needs_bottom : suggestion.needs_bottom });
  // AI shop photo straight from the camera picture, or null when it could not be made.
  const shopPhoto = async (it: Pending): Promise<Pending | null> => {
    const guess = await api.classifyPhoto(it.b64).catch(() => null);
    const category = it.category || (guess && !guess.needs_review && guess.category) || undefined;
    try {
      const b64 = await api.reshapePhoto(it.b64, 'ghost', undefined, { category, tags: category ? [guess?.guesses?.[category] || ''].filter(Boolean) : [], color: guess?.color });
      const made: Pending = { ...it, b64, original: it.b64, beforeEnhance: it.b64, autoMade: 'redrawn', autoDone: true, enhancedAs: category, cleaned: true, classified: false, cleanupError: undefined };
      // Read from the real photo, so there is no need to look at the drawing.
      return guess?.read && !guess.needs_review ? { ...labelled(made, guess), note: FILLED } : made;
    } catch { return null; } // the usual steps follow, and say why if the AI is unavailable
  };
  const pickType = async (idx: number, next: Pending) => {
    update(idx, next);
    // Already enhanced as this type: keep it. As another type: start again from the cut-out.
    // A finished AI picture made without knowing the type is kept too.
    if (!next.cleaned || (next.autoDone && (next.enhancedAs === next.category || !next.enhancedAs && next.autoMade === 'redrawn'))) return;
    if (next.autoDone && next.beforeEnhance) next = { ...next, b64: next.beforeEnhance };
    setEnhancing(true);
    update(idx, { status: 'processing' });
    const { b64, beforeEnhance, autoMade, autoDone, enhanceNote, enhancedAs } = await enhanced(next);
    update(idx, { b64, beforeEnhance, autoMade, autoDone, enhanceNote, enhancedAs, status: 'idle' });
    setEnhancing(false);
  };
  const preparePhotos = async (batch = items, offset = 0, alternate = false, smooth = false) => {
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
      // On a phone the background remover is slow, and the AI makes a white background anyway: try it first.
      if (serviceless && cleanup && !next.cleaned && !alternate && !smooth && await api.getAutoAI()) {
        const redrawn = await shopPhoto(next);
        if (redrawn) { next = redrawn; if (next.classified && next.note) notices.push(next.note); publish(); }
      }
      if ((cleanup && !next.cleaned) || alternate || smooth) {
        try {
          const source = next.original || next.b64;
          const model = alternate ? 'isnet-general-use' : next.cleanupModel || 'birefnet-general-lite';
          let cropped = false;
          const clean = await api.cleanProductPhoto(source, model, smooth, c => { cropped = c; });
          next = { ...next, original: source, beforeRetouch: smooth ? next.b64 : undefined, smoothed: smooth, cropped, cleanupModel: model, b64: clean, beforeEnhance: undefined, autoMade: undefined, autoDone: false, enhanceNote: undefined, cleaned: true, classified: false, cleanupError: undefined };
          notices.length = 0;
          publish();
        } catch (error: any) {
          next.cleanupError = error.message || 'Cleanup failed; previous photo retained.';
        }
      }
      if (!next.classified && (!cleanup || next.cleaned)) {
        try {
          const suggestion = await api.classifyPhoto(next.b64);
          next = labelled(next, suggestion);
          notices.push(suggestion.needs_review ? 'We are not sure what this is. Pick the type below.' : FILLED);
        } catch (error: any) { notices.push(error.message || 'Could not label this photo. Fill it in below.'); }
      }
      if (next.cleaned && !next.autoDone) { publish(); next = await enhanced(next); }
      next = { ...next, status: 'idle', note: notices.join(' ') };
      publish();
    }
    setBusy(false);
  };

  const pickCamera = async () => {
    setErr('');
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) { setErr('Allow camera access to take a photo.'); return; }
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
    if (!p.granted) { setErr('Allow photo access to choose photos.'); return; }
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
    setEditing(now => now.filter(i => i !== idx).map(i => (i > idx ? i - 1 : i)));
  };

  const clearAll = () => { setItems([]); setEditing([]); };

  const save = async () => {
    if (busy || enhancing) return;
    if (!useAI && items.some(it => it.status !== 'done' && (!it.category || !it.color?.trim()))) { setErr('Choose a type and colour for every photo before saving.'); return; }
    if (cleanup && items.some(it => it.status !== 'done' && !it.cleaned)) { setErr('Some photos still have a background. Tap "Remove background and label", or turn off Remove background to save them as they are.'); return; }
    // Only process items not already done
    const toProcess = items.map((it, i) => ({ it, i })).filter(({ it }) => it.status !== 'done');
    if (toProcess.length === 0) { leave(); return; }

    setBusy(true);
    setErr('');
    setItems(prev => prev.map(it => it.status === 'done' ? it : { ...it, status: 'processing' }));

    let allSucceeded = true;
    for (const { it, i } of toProcess) {
      try {
        // An AI picture is kept as the shop photo; the real cut-out stays the piece's own photo.
        const shop = it.autoMade === 'redrawn' && it.beforeEnhance ? it.b64 : undefined;
        const saved = await api.addWardrobe(shop ? it.beforeEnhance! : it.b64, useAI ? undefined : { category: it.category!, color: it.color!.trim(), tags: (it.tags || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean), needs_bottom: it.category === 'tops' || !!it.needs_bottom }, false, !!it.cleaned, shop ? undefined : it.beforeEnhance);
        // If the photo service stopped meanwhile, still keep the enhanced picture.
        if (shop) await api.setShopPhoto(saved, shop).catch(() => api.setItemPhoto(saved, shop));
        else if (it.enhanceNote && await api.getAutoAI()) await api.awaitShopPhoto(saved.id);
        setItems(prev => prev.map((p, idx) => idx === i ? { ...p, status: 'done' } : p));
      } catch (e: any) {
        allSucceeded = false;
        console.log('save item failed', i, e);
        setErr(e.message || 'Failed to process item');
        setItems(prev => prev.map((p, idx) => idx === i ? { ...p, status: 'failed' } : p));
      }
    }

    setBusy(false);
    if (allSucceeded) leave();
  };

  const failedCount = items.filter(i => i.status === 'failed').length;
  const locked = busy || picking || enhancing;
  const needsPrep = items.some(i => i.status !== 'done' && (!i.classified || (cleanup && !i.cleaned)));

  const pickers = <View style={s.pickers}>
        <Button label={items.length ? 'Take another' : 'Take a photo'} icon="camera" kind={items.length ? 'secondary' : 'primary'} onPress={pickCamera} disabled={locked} testID="add-item-camera-btn" style={{ flexGrow: 1 }} />
        <Button label={items.length ? 'Choose more' : 'Choose photos'} icon="image" kind="secondary" onPress={pickLibrary} disabled={locked} testID="add-item-library-btn" style={{ flexGrow: 1 }} />
      </View>;

  return (
    <Page testID="add-item-screen" barTitle="Add clothes" backIcon="x" backDisabled={busy} backTestID="add-item-close-btn"
      right={items.length > 0 && !busy && !enhancing ? <View style={{ paddingHorizontal: SP.md }}><TextButton label="Remove all" onPress={clearAll} testID="add-item-clear-btn" /></View> : undefined}
      footer={items.length > 0 ? <View style={{ gap: SP.sm }}>
        {!!err && <Txt accessibilityRole="alert" color={C.error}>{err}</Txt>}
        <Button label={busy ? '' : `${useAI ? 'Tag with AI and save' : 'Save'} ${items.length === 1 ? 'to closet' : `${items.length} pieces to closet`}`} busy={busy} disabled={picking || enhancing} onPress={save} testID="add-item-save-btn" />
        {failedCount > 0 && !busy && <Txt kind="small" color={C.muted}>{failedCount} did not save. Save again to retry.</Txt>}
      </View> : undefined}>
      {items.length === 0 && <View style={s.intro}>
        <View style={s.example}>
          <Image source={require('@/assets/images/sample-bottoms.png')} style={s.exampleImage} resizeMode="contain" accessibilityLabel="Jeans laid flat with space all around" />
          <View style={[s.corner, { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4 }]} /><View style={[s.corner, { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4 }]} />
          <View style={[s.corner, { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4 }]} /><View style={[s.corner, { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4 }]} />
        </View>
        {['One piece in each photo', 'Laid flat on a plain floor or bed', 'The whole piece in view, with space around it'].map(tip => <View key={tip} style={s.tip}><Feather name="check" size={18} color={C.success} /><Txt style={{ flex: 1 }}>{tip}</Txt></View>)}
      </View>}
      {items.length === 0 && pickers}
      {!!err && items.length === 0 && <Txt accessibilityRole="alert" color={C.error} style={{ marginBottom: SP.md }}>{err}</Txt>}

      {items.length > 0 && needsPrep && !busy && <Button label={cleanup ? 'Remove background and label' : 'Label photos'} kind="highlight" disabled={locked} onPress={() => preparePhotos()} testID="add-item-prepare-btn" style={{ marginTop: SP.lg }} />}

      {items.map((it, idx) => {
        const done = it.status === 'done';
        // Everything needed to save is filled in, and was not just typed here.
        const known = !!it.category && !!it.color?.trim() && !!it.classified;
        // Filling in the last gap must not close the form while typing.
        const keepOpen = () => setEditing(now => (now.includes(idx) ? now : [...now, idx]));
        const editLabel = (patch: Partial<Pending>, field: 'category' | 'color' | 'tags' | 'needs_bottom') => { keepOpen(); update(idx, { ...patch, edited: { ...it.edited, [field]: true } }); };
        return (
          <View key={idx} style={s.piece} testID={`add-item-thumb-${idx}`}>
            <View>
              <Image source={{ uri: photoUri(showBefore === idx && it.beforeEnhance ? it.beforeEnhance : it.b64) }} style={[s.photo, it.status === 'processing' && { opacity: 0.35 }]} resizeMode="contain" />
              {it.status === 'processing' && <View style={s.over}><ActivityIndicator color={C.brand} size="large" /><Txt kind="strong" style={{ textAlign: 'center' }}>{progress || (it.cleaned && it.classified ? 'Enhancing, up to a minute' : it.cleaned || !cleanup ? 'Working on it' : serviceless && autoAI ? 'Making the shop photo, up to a minute' : 'Removing background')}</Txt></View>}
              {it.status === 'idle' && !busy && !enhancing && <View style={s.removeOne}><IconButton icon="x" label="Remove this photo" onPress={() => remove(idx)} testID={`add-item-remove-${idx}`} /></View>}
            </View>
            {it.status !== 'processing' && known && <View>
              <Txt kind="heading">{sentence(garmentName({ category: it.category!, color: it.color!, tags: tagList(it.tags) }))}</Txt>
              {!done && !!it.note && <Txt kind="small" color={C.muted}>{it.note}</Txt>}
            </View>}
            {it.status !== 'processing' && !known && !done && !!it.note && <Txt>{it.note}</Txt>}
            {done && <Txt kind="strong" color={C.success}>Saved to closet</Txt>}
            {it.status === 'failed' && <Txt kind="strong" color={C.error}>Not saved</Txt>}
            {!!it.cleanupError && <Txt accessibilityRole="alert" color={C.error}>The background was not removed, so your photo is unchanged. {it.cleanupError}</Txt>}

            {it.cleaned && it.cropped && !done && <Txt kind="small" color={C.muted}>Part of this piece was outside the photo, so its sides look cut off. Step back and retake it with floor showing all around.</Txt>}
            {!!it.enhanceNote && !done && <Txt kind="small" color={C.muted} testID={`add-item-enhance-note-${idx}`}>{it.enhanceNote}</Txt>}
            {serviceless && !done && /limit/i.test(it.enhanceNote || '') && <TextButton label="Get more shop photos a day" disabled={locked} onPress={() => router.push('/ai-photos')} testID={`add-item-more-ai-${idx}`} />}
            {it.cleaned && !done && <EnhancePanel getPhoto={async () => it.b64} before={it.beforeEnhance}
              onChange={(b64, beforeEnhance, made) => update(idx, { b64, beforeEnhance, enhanceNote: undefined, ...(!beforeEnhance ? { autoMade: undefined } : made ? { autoMade: made } : {}) })} autoMade={it.autoMade} onBusy={setEnhancing} disabled={locked} category={it.category} tags={it.tags} color={it.color} typeOptional={useAI}
              showingBefore={showBefore === idx} onShowBefore={show => setShowBefore(show ? idx : null)}>
              <View testID={`add-item-fixes-${idx}`}>
                <Txt kind="strong">Cut-out looks wrong?</Txt>
                <TextButton label="Cut it out a different way" disabled={locked} onPress={() => preparePhotos([it], idx, true)} testID={`add-item-alternate-${idx}`} />
                {!it.smoothed && <TextButton label="Soften wrinkle shadows" disabled={locked} onPress={() => preparePhotos([it], idx, false, true)} testID={`add-item-smooth-${idx}`} />}
                {it.smoothed && <Txt kind="small" color={C.muted}>Shadows softened. Check prints and seams.</Txt>}
                {!!it.beforeRetouch && <TextButton label="Undo softening" disabled={locked} onPress={() => update(idx, { b64: it.beforeRetouch!, beforeRetouch: undefined, smoothed: false, classified: false })} testID={`add-item-undo-smooth-${idx}`} />}
                {!!it.original && <TextButton label="Use my original photo" disabled={locked} onPress={() => { setCleanup(false); update(idx, { b64: it.original!, original: undefined, beforeRetouch: undefined, beforeEnhance: undefined, smoothed: false, classified: false, cleaned: false }); }} />}
              </View>
            </EnhancePanel>}

            {!useAI && !done && it.status !== 'processing' && <Disclosure title={known ? 'Details' : 'What is it?'} open={!known || editing.includes(idx)} testID={`add-item-details-${idx}`}
              summary={[sentence(it.category || ''), it.color, it.tags].filter(Boolean).join(', ')} onToggle={() => known && setEditing(now => now.includes(idx) ? now.filter(i => i !== idx) : [...now, idx])}><View style={s.labels}>
              <View style={s.chips}>{CATEGORIES.filter(c => c !== 'all').map(c => <Chip key={c} label={sentence(c)} active={it.category === c} disabled={busy || enhancing} onPress={() => { keepOpen(); pickType(idx, { ...it, category: c, needs_bottom: c === 'tops', ...(!it.edited?.tags && it.guesses?.[c] ? { tags: it.guesses[c] } : {}), edited: { ...it.edited, category: true } }); }} />)}</View>
              <Field label="Colour" editable={!busy} placeholder="Navy blue" value={it.color || ''} onChangeText={color => editLabel({ color }, 'color')} />
              <Field label="Tags" editable={!busy} placeholder="casual, office, cotton" value={it.tags || ''} onChangeText={tags => editLabel({ tags }, 'tags')} hint="Separate with commas. Occasions like office or party give better outfits." />
              {(it.category === 'tops' || isButtonUp({ category: it.category || '', tags: tagList(it.tags) })) && <View style={s.option}>
                <View style={{ flex: 1 }}><Txt kind="strong">Can be worn open</Txt><Txt kind="small" color={C.muted}>For button-up shirts. Outfits use it as a top or as a layer.</Txt></View>
                <Toggle accessibilityLabel="Can be worn open" disabled={busy} testID={`add-item-open-${idx}`} value={isButtonUp({ category: it.category!, tags: tagList(it.tags) })} onValueChange={on => editLabel({ tags: setButtonUp(tagList(it.tags), on).join(', ') }, 'tags')} />
              </View>}
              {it.category === 'dresses' && <View style={s.option}>
                <View style={{ flex: 1 }}><Txt kind="strong">Wear with bottoms</Txt><Txt kind="small" color={C.muted}>On: always, for kurtis and tunics. Off: outfits may or may not add them.</Txt></View>
                <Toggle accessibilityLabel="Wear with bottoms" disabled={busy} value={!!it.needs_bottom} onValueChange={needs_bottom => editLabel({ needs_bottom }, 'needs_bottom')} />
              </View>}
            </View></Disclosure>}
          </View>
        );
      })}
      {items.length > 0 && pickers}
      <View style={{ marginTop: SP.lg }}>
      <Disclosure title="Photo settings" summary={`Background ${cleanup ? 'removed' : 'kept'}${cleanup ? `, AI shop photo ${autoAI ? 'on' : 'off'}` : ''}`} open={settings} onToggle={() => setSettings(v => !v)} testID="add-item-settings">
      <View style={s.option}>
        <View style={{ flex: 1 }}>
          <Txt kind="strong">Remove background</Txt>
          <Txt kind="small" color={C.muted}>Runs on this device, free. The first photo downloads up to 70 MB once, so use Wi-Fi.</Txt>
        </View>
        <Toggle testID="add-item-cleanup-toggle" accessibilityLabel="Remove background" value={cleanup} onValueChange={setCleanup} disabled={busy} />
      </View>
      {cleanup && <View style={s.option}>
        <View style={{ flex: 1 }}>
          <Txt kind="strong">Enhance with AI</Txt>
          <Txt kind="small" color={C.muted}>Runs by itself on every photo and makes an ironed shop photo. Sends the photo to {ownPhotos ? 'your own Cloudflare photo service' : 'a free public Hugging Face demo'}, and small details can change. When off, or when the free limit is used up, we only brighten the photo on this device.</Txt>
        </View>
        <Toggle testID="add-item-auto-ai-toggle" accessibilityLabel="Enhance with AI" value={autoAI} onValueChange={on => { setAutoAI(on); api.setAutoAI(on); }} disabled={locked} />
      </View>}
      {hasKey && <View style={s.option}>
        <View style={{ flex: 1 }}>
          <Txt kind="strong">Label with online AI</Txt>
          <Txt kind="small" color={C.muted}>Uploads your photos to an AI provider.</Txt>
        </View>
        <Toggle accessibilityLabel="Label with online AI" value={useAI} onValueChange={setUseAI} disabled={busy} />
      </View>}
      </Disclosure>
      </View>
    </Page>
  );
}

const s = StyleSheet.create({
  pickers: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.md, marginTop: SP.xl },
  intro: { gap: SP.sm, marginTop: SP.md },
  example: { width: 230, height: 230, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', marginBottom: SP.lg },
  exampleImage: { width: 170, height: 170 },
  corner: { position: 'absolute', width: 32, height: 32, borderColor: C.brand },
  tip: { flexDirection: 'row', alignItems: 'center', gap: SP.md },
  option: { flexDirection: 'row', alignItems: 'center', gap: SP.lg, paddingVertical: SP.sm },
  piece: { marginTop: SP.xl, paddingTop: SP.xl, borderTopWidth: 1, borderTopColor: C.divider, gap: SP.md },
  photo: { width: '100%', height: 340 },
  over: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: SP.md },
  removeOne: { position: 'absolute', top: 0, right: 0 },
  labels: { gap: SP.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.sm },
});
