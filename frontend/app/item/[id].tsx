import { useState, useEffect } from 'react';
import { View, StyleSheet, Image, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { api, WardrobeItem } from '@/src/api';
import { isButtonUp, setButtonUp } from '@/src/outfit-rules';
import { shownPhoto } from '@/src/mannequin-fit';
import { costPerWear } from '@/src/wear';
import { EnhancePanel } from '@/src/EnhancePanel';
import { showToast, errorMessage } from '@/src/toast';
import { Txt, Button, Toggle, TextButton, IconButton, Chip, Field, Page, sentence, useWide, useLeave } from '@/src/ui';
import { itemName } from '@/src/Rail';
import { C, SP, CATEGORIES } from '@/src/theme';

const useOwnService = () => {
  const [own, setOwn] = useState(false);
  useEffect(() => { api.photoAccount().then(a => setOwn(a === 'cloudflare')); }, []);
  return own;
};

export default function Item() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const leave = useLeave();
  const router = useRouter();
  const [price, setPrice] = useState('');
  const [wears, setWears] = useState(0);
  const [it, setIt] = useState<WardrobeItem | null>(null);
  const [category, setCategory] = useState('');
  const [color, setColor] = useState('');
  const [tags, setTags] = useState('');
  const [needsBottom, setNeedsBottom] = useState(false);
  const wide = useWide();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [photo, setPhoto] = useState<string | undefined>();
  const [redrawn, setRedrawn] = useState(false);
  const [before, setBefore] = useState<string | undefined>();
  const [showBefore, setShowBefore] = useState(false);

  useEffect(() => {
    api.getItem(id).then(i => {
      if (!i) { leave(); return; }
      setIt(i); setCategory(i.category); setColor(i.color); setTags((i.tags || []).join(', '));
      setNeedsBottom(!!i.needs_bottom);
      setPrice(i.price ? String(i.price) : '');
      api.wearCounts().then(all => setWears(all[i.id] || 0)).catch(() => {});
    }).catch(e => showToast(errorMessage(e)));
  }, [id]);

  const amount = parseFloat(price.replace(/,/g, '')) || null;
  const perWear = costPerWear(amount, wears);

  const save = async () => {
    setBusy(true);
    try {
      if (it && photo) await (redrawn ? api.setShopPhoto(it, photo) : api.setItemPhoto(it, photo));
      await api.updateWardrobe(id, {
        category,
        color,
        tags: tags.split(',').map(t => t.trim()).filter(Boolean),
        needs_bottom: needsBottom,
        price: amount,
      });
      showToast('Changes saved', 'success');
      leave();
    } catch (e) { showToast(errorMessage(e)); }
    setBusy(false);
  };

  const changed = !!it && (!!photo || category !== it.category || color !== it.color || tags !== (it.tags || []).join(', ') || needsBottom !== !!it.needs_bottom || amount !== (it.price || null));
  const tagList = tags.split(',').map(t => t.trim()).filter(Boolean);
  const canRead = useOwnService();
  const recognise = async () => {
    if (!it) return;
    setBusy(true);
    try {
      const found = await api.recogniseItem(it);
      if (!found.category) throw new Error('We could not tell what this is. Pick the type yourself.');
      setCategory(found.category); setColor(found.color); setTags(found.tags.join(', ')); setNeedsBottom(found.needs_bottom);
      showToast('Filled in from the photo. Check it, then save', 'success');
    } catch (e) { showToast(errorMessage(e)); }
    setBusy(false);
  };

  const restore = async () => {
    if (!it) return;
    setBusy(true);
    try {
      await api.restoreItemPhoto(it);
      setIt(await api.getItem(id)); setPhoto(undefined); setBefore(undefined);
      showToast('Original photo restored', 'success');
    } catch (e) { showToast(errorMessage(e)); }
    setBusy(false);
  };

  const backToReal = async () => {
    if (!it) return;
    setBusy(true);
    try { await api.dropShopPhoto(it); setIt(await api.getItem(id)); } catch (e) { showToast(errorMessage(e)); }
    setBusy(false);
  };

  const del = async () => {
    setBusy(true);
    try { await api.deleteWardrobe(id); leave(); } catch (e) { showToast(errorMessage(e)); }
    setBusy(false);
  };

  if (!it) return <Page><ActivityIndicator color={C.brand} style={{ marginTop: SP.xxxl }} /></Page>;
  const locked = busy || enhancing;

  return (
    <Page testID="item-screen" wide
      right={confirming ? <>
        <Txt kind="small" style={{ marginRight: SP.md }}>Delete this piece?</Txt>
        <TextButton label="Keep" onPress={() => setConfirming(false)} />
        <View style={{ width: SP.lg }} />
        <TextButton label="Delete" color={C.error} disabled={locked} onPress={del} testID="item-delete-confirm" />
        <View style={{ width: SP.md }} />
      </> : <IconButton icon="trash-2" label="Delete this piece" color={C.error} disabled={locked} onPress={() => setConfirming(true)} testID="item-delete-btn" />}
      footer={changed && <Button label="Save changes" onPress={save} busy={busy} disabled={enhancing} testID="item-save-btn" />}>
      <View style={wide && { flexDirection: 'row', gap: SP.xxxl, alignItems: 'flex-start' }}>
        <View style={wide && { flex: 1 }}>
          <Image source={{ uri: photo && !showBefore ? `data:image/${photo.startsWith('iVBOR') ? 'png' : 'jpeg'};base64,${photo}` : shownPhoto(it) }} style={s.photo} resizeMode="contain" />
          <View style={{ gap: SP.sm, marginTop: SP.md, marginBottom: SP.lg }}>
            <Txt kind="title">{itemName({ ...it, category, color })}</Txt>
            <Txt testID="item-wears">{wears ? `Worn on ${wears} ${wears === 1 ? 'day' : 'days'}.` : 'Not worn yet.'}{perWear ? ` ${perWear.toLocaleString()} per wear.` : ''}</Txt>
            <Button label="Try it on" icon="user" disabled={locked} testID="item-build" style={{ alignSelf: 'flex-start' }}
              onPress={() => router.push({ pathname: '/studio', params: { keep: it.id } })} />
          </View>
          {it.cutout_fit?.ironed && <View style={{ gap: SP.xs }} testID="item-shop-photo">
            <Txt kind="small" color={C.muted}>AI made this shop photo. Small details can differ from the real piece. To edit your real photo, switch back to it first.</Txt>
            <TextButton label="Use my real photo" disabled={locked} onPress={backToReal} testID="item-real-photo" />
          </View>}
          {!it.cutout_fit?.ironed && <EnhancePanel getPhoto={async () => photo || api.itemPhoto(it)} before={before} disabled={busy} onBusy={setEnhancing} category={category} tags={tags} color={color}
            showingBefore={showBefore} onShowBefore={setShowBefore}
            onChange={(b64, previous, made) => { setRedrawn(was => !!previous && (made ? made === 'redrawn' : was)); setPhoto(previous ? b64 : undefined); setBefore(previous); }} />}
          {!!photo && <Txt kind="small" color={C.muted}>Save changes to keep this photo. Your original is kept too.</Txt>}
          {!photo && !it.cutout_fit?.ironed && !!it.original_path && <TextButton label="Go back to the original photo" disabled={locked} onPress={restore} testID="item-restore-photo" />}
        </View>
        <View style={[s.form, wide && { flex: 1, marginTop: 0 }]}>
          <View style={{ gap: SP.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Txt kind="heading">Details</Txt>{canRead && <TextButton label="Fill in from the photo" onPress={recognise} disabled={busy} testID="item-recognise" />}</View>
            <Txt kind="strong">Type</Txt>
            <View style={s.chips}>{CATEGORIES.filter(c => c !== 'all').map(c => <Chip key={c} label={sentence(c)} active={category === c} onPress={() => setCategory(c)} />)}</View>
          </View>
          <Field label="Colour" value={color} onChangeText={setColor} />
          <Field label="Tags" value={tags} onChangeText={setTags} placeholder="casual, cotton" hint="Separate with commas. Occasions like office or party give better outfits." />
          <Field label="Price" value={price} onChangeText={setPrice} keyboardType="decimal-pad" testID="item-price" hint="Optional. Used to work out cost per wear." />
          {(category === 'tops' || isButtonUp({ category, tags: tagList })) && <View style={s.toggle}>
            <View style={{ flex: 1 }}>
              <Txt kind="strong">Can be worn open</Txt>
              <Txt kind="small" color={C.muted}>For button-up shirts. Outfits use it as a top or as a layer.</Txt>
            </View>
            <Toggle accessibilityLabel="Can be worn open" value={isButtonUp({ category, tags: tagList })} onValueChange={on => setTags(setButtonUp(tagList, on).join(', '))} testID="item-open-toggle" />
          </View>}
          {category === 'dresses' && <View style={s.toggle}>
            <View style={{ flex: 1 }}>
              <Txt kind="strong">Wear with bottoms</Txt>
              <Txt kind="small" color={C.muted}>On: always, for kurtis and tunics. Off: outfits may or may not add them.</Txt>
            </View>
            <Toggle accessibilityLabel="Wear with bottoms" value={needsBottom} onValueChange={setNeedsBottom} testID="item-needs-bottom-toggle" />
          </View>}
        </View>
      </View>
    </Page>
  );
}

const s = StyleSheet.create({
  photo: { width: '100%', aspectRatio: 1 },
  form: { gap: SP.xl, marginTop: SP.xl },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.sm },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: SP.lg },
});
