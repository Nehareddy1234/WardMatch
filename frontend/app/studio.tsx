import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Image, StyleSheet, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { api, WardrobeItem, Weather } from '@/src/api';
import { shownPhoto } from '@/src/mannequin-fit';
import { Mannequin } from '@/src/Mannequin';
import { showToast, errorMessage } from '@/src/toast';
import { Txt, Button, Chip, Empty, IconButton, Page, Toggle, useWide } from '@/src/ui';
import { itemName } from '@/src/Rail';
import { C, SP } from '@/src/theme';

const SLOTS = [['tops', 'Top'], ['dresses', 'Dress'], ['bottoms', 'Bottoms'], ['outerwear', 'Layer'], ['shoes', 'Shoes'], ['accessories', 'Accessory']] as const;
type Look = Record<string, WardrobeItem | undefined>;

/** Mix and match on the mannequin: step through each kind of piece, hold what you like, shuffle the rest. */
export default function Studio() {
  const params = useLocalSearchParams<{ occasion?: string; weather?: Weather; keep?: string; outfit?: string }>();
  const router = useRouter();
  const wide = useWide();
  const [closet, setCloset] = useState<WardrobeItem[] | null>(null);
  const [look, setLook] = useState<Look>({});
  const [held, setHeld] = useState<string[]>([]);
  const [tucked, setTucked] = useState(false);
  const [busy, setBusy] = useState(false);
  const seen = useRef<string[][]>([]);
  const occasion = params.occasion || 'casual everyday';

  const worn = useMemo(() => SLOTS.map(([c]) => look[c]).filter((i): i is WardrobeItem => !!i), [look]);

  const suggest = async (keep: string[]) => {
    try {
      const pieces = await api.suggestLook(occasion, { weather: params.weather, keep, seen: seen.current });
      seen.current.push(pieces.map(i => i.id));
      setLook(Object.fromEntries(pieces.map(i => [i.category, i])));
    } catch (e) { showToast(errorMessage(e)); }
  };

  useEffect(() => {
    (async () => {
      const all = await api.listWardrobe();
      setCloset(all);
      const start = params.outfit ? await api.getOutfit(params.outfit) : null;
      if (start?.items?.length) { setLook(Object.fromEntries(start.items.map(i => [i.category, i]))); setTucked(!!start.tucked); return; }
      const keep = params.keep && all.some(i => i.id === params.keep) ? [params.keep] : [];
      setHeld(keep);
      // Show the chosen piece even when the closet cannot complete an outfit around it.
      if (keep.length) { const piece = all.find(i => i.id === keep[0])!; setLook({ [piece.category]: piece }); }
      if (all.length) await suggest(keep);
    })().catch(e => { setCloset(c => c || []); showToast(errorMessage(e)); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const step = (category: string, by: number) => {
    const options: (WardrobeItem | undefined)[] = [undefined, ...(closet || []).filter(i => i.category === category)];
    const at = options.findIndex(i => i?.id === look[category]?.id);
    const next = options[(at + by + options.length) % options.length];
    const change: Look = { [category]: next };
    // A top and a dress cannot be worn together, nor bottoms under a full dress.
    if (next && category === 'tops') change.dresses = undefined;
    if (next && category === 'dresses') { change.tops = undefined; if (!next.needs_bottom) change.bottoms = undefined; }
    if (next && category === 'bottoms' && look.dresses && !look.dresses.needs_bottom) change.dresses = undefined;
    const after = { ...look, ...change };
    setLook(after);
    setHeld(ids => ids.filter(id => Object.values(after).some(i => i?.id === id)));
  };

  const refresh = async () => {
    const all = await api.listWardrobe();
    setCloset(all);
    setLook(now => Object.fromEntries(Object.entries(now).map(([c, piece]) => [c, piece && all.find(i => i.id === piece.id)])));
  };

  const save = async () => {
    setBusy(true);
    try { const o = await api.createOutfit(worn, occasion, tucked); router.replace(`/outfit/${o.id}`); }
    catch (e) { showToast(errorMessage(e)); }
    setBusy(false);
  };

  if (!closet) return <Page><ActivityIndicator color={C.brand} style={{ marginTop: SP.xxxl }} /></Page>;
  if (!closet.length) return <Page><Empty title="Your closet is empty" body="Add a top and bottoms, or a dress, then dress the mannequin." action={<Button label="Add clothes" icon="plus" onPress={() => router.push('/add-item')} />} /></Page>;

  return (
    <Page title="Mix and match" wide testID="studio-screen"
      footer={<View style={s.footer}>
        <Button label="Shuffle" icon="shuffle" kind="secondary" onPress={() => suggest(held)} testID="studio-shuffle" style={{ flex: 1 }} />
        <Button label="Save outfit" onPress={save} busy={busy} disabled={!worn.length} testID="studio-save" style={{ flex: 1 }} />
      </View>}>
      <View style={wide && { flexDirection: 'row', gap: SP.xxxl, alignItems: 'flex-start' }}>
        <View style={wide && { flex: 1 }}><Mannequin items={worn} tucked={tucked} onPhotos={refresh} /></View>
        <View style={[{ marginTop: SP.lg }, wide && { flex: 1, marginTop: 0 }]}>
          <Txt color={C.muted} style={{ marginBottom: SP.sm }}>Use the arrows to change a piece. Hold the ones you like, then shuffle the rest.</Txt>
          {SLOTS.filter(([c]) => closet.some(i => i.category === c)).map(([category, label]) => {
            const piece = look[category];
            const holding = !!piece && held.includes(piece.id);
            return <View key={category} style={s.slot} testID={`slot-${category}`}>
              <IconButton icon="chevron-left" label={`Previous ${label.toLowerCase()}`} onPress={() => step(category, -1)} />
              <View style={s.thumb}>{!!piece && <Image source={{ uri: shownPhoto(piece) }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />}</View>
              <View style={{ flex: 1 }}>
                <Txt kind="small" color={C.muted}>{label}</Txt>
                <Txt kind="strong" numberOfLines={1}>{piece ? itemName(piece) : 'None'}</Txt>
              </View>
              {!!piece && <Chip label={holding ? 'Held' : 'Hold'} active={holding} testID={`hold-${category}`}
                onPress={() => setHeld(ids => holding ? ids.filter(id => id !== piece.id) : [...ids, piece.id])} />}
              <IconButton icon="chevron-right" label={`Next ${label.toLowerCase()}`} onPress={() => step(category, 1)} testID={`next-${category}`} />
            </View>;
          })}
          {!!look.tops && !!look.bottoms && <View style={s.tuck}><Txt kind="strong" style={{ flex: 1 }}>Tuck the top in</Txt><Toggle accessibilityLabel="Tuck the top in" value={tucked} onValueChange={setTucked} testID="studio-tuck" /></View>}
        </View>
      </View>
    </Page>
  );
}

const s = StyleSheet.create({
  footer: { flexDirection: 'row', gap: SP.md },
  slot: { flexDirection: 'row', alignItems: 'center', gap: SP.sm, paddingVertical: SP.sm, borderBottomWidth: 1, borderBottomColor: C.divider },
  thumb: { width: 56, height: 56 },
  tuck: { flexDirection: 'row', alignItems: 'center', paddingVertical: SP.lg },
});
