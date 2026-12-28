import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Image, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { api, WardrobeItem, Weather } from '@/src/api';
import { shownPhoto } from '@/src/mannequin-fit';
import { Mannequin } from '@/src/Mannequin';
import { Look, canBe, completeLook, lacksBottoms, stepLook, toLook } from '@/src/outfit-rules';
import { showToast, errorMessage } from '@/src/toast';
import { Txt, Button, Empty, Page, Toggle } from '@/src/ui';
import { itemName } from '@/src/Rail';
import { C, SP } from '@/src/theme';

const SLOTS = [['tops', 'Top'], ['dresses', 'Dress'], ['bottoms', 'Bottoms'], ['outerwear', 'Layer'], ['shoes', 'Shoes'], ['accessories', 'Accessory']] as const;

/** Mix and match on the mannequin: step through each kind of piece, hold what you like, shuffle the rest. */
export default function Studio() {
  const params = useLocalSearchParams<{ occasion?: string; weather?: Weather; keep?: string; outfit?: string }>();
  const router = useRouter();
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
      const pieces = await api.suggestLook(occasion, { weather: params.weather, keep, layer: look.outerwear?.id, seen: seen.current });
      seen.current.push(pieces.map(i => i.id));
      setLook(toLook(pieces));
    } catch (e) { showToast(errorMessage(e)); }
  };

  useEffect(() => {
    (async () => {
      const all = await api.listWardrobe();
      setCloset(all);
      const start = params.outfit ? await api.getOutfit(params.outfit) : null;
      if (start?.items?.length) { setLook(completeLook(toLook(start.items), all)); setTucked(!!start.tucked); return; }
      const keep = params.keep && all.some(i => i.id === params.keep) ? [params.keep] : [];
      setHeld(keep);
      // Show the chosen piece even when the closet cannot complete an outfit around it.
      const piece = all.find(i => i.id === keep[0]);
      const first = piece ? completeLook({ [piece.category]: piece }, all) : {};
      setLook(first);
      // Without any bottoms there is nothing to suggest for a top; the screen says so.
      if (all.length && !(first.tops && !first.bottoms)) await suggest(keep);
    })().catch(e => { setCloset(c => c || []); showToast(errorMessage(e)); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const step = (category: string, by: number) => {
    const after = stepLook(look, closet || [], category, by);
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
    <Page barTitle="Mix and match" testID="studio-screen"
      footer={<View style={s.footer}>
        <Button label="Shuffle" icon="shuffle" kind="secondary" onPress={() => suggest(held)} testID="studio-shuffle" style={{ flex: 1 }} />
        <Button label="Save outfit" onPress={save} busy={busy} disabled={!worn.length || lacksBottoms(worn)} testID="studio-save" style={{ flex: 1 }} />
      </View>}>
      <Mannequin items={worn} tucked={tucked} onPhotos={refresh} aside={<View style={s.slots}>
        {SLOTS.filter(([c]) => closet.some(i => canBe(i, c))).map(([category, label]) => {
          const piece = look[category];
          const holding = !!piece && held.includes(piece.id);
          const arrow = (by: number, icon: 'chevron-left' | 'chevron-right', word: string) => <Pressable accessibilityRole="button" accessibilityLabel={`${word} ${label.toLowerCase()}`} onPress={() => step(category, by)} hitSlop={{ top: 4, bottom: 4 }}
            testID={by > 0 ? `next-${category}` : `previous-${category}`} style={({ pressed }) => [s.arrow, pressed && { backgroundColor: C.surfaceSecondary }]}><Feather name={icon} size={22} color={C.brand} /></Pressable>;
          return <View key={category} style={s.slot} testID={`slot-${category}`}>
            {arrow(-1, 'chevron-left', 'Previous')}
            <Pressable accessibilityRole="button" accessibilityLabel={piece ? `${label}: ${itemName(piece)}. ${holding ? 'Kept when you shuffle' : 'Keep when you shuffle'}` : `Add ${label.toLowerCase()}`} accessibilityState={{ selected: holding }}
              onPress={() => (piece ? setHeld(ids => holding ? ids.filter(id => id !== piece.id) : [...ids, piece.id]) : step(category, 1))} testID={`hold-${category}`}
              style={[s.thumb, !piece && s.none, holding && s.held]}>
              {piece ? <Image source={{ uri: shownPhoto(piece) }} style={{ width: '100%', height: '100%' }} resizeMode="contain" /> : <Txt kind="small" color={C.muted} numberOfLines={1} style={{ fontSize: 12 }}>{label}</Txt>}
              {holding && <View style={s.lock}><Feather name="lock" size={11} color={C.onSurface} /></View>}
            </Pressable>
            {arrow(1, 'chevron-right', 'Next')}
          </View>;
        })}
      </View>} />
      <View style={s.below}>
        <Txt kind="small" color={C.muted} style={{ textAlign: 'center' }}>Tap a piece to keep it when you shuffle.</Txt>
        {lacksBottoms(worn) && <View style={{ gap: SP.sm, paddingVertical: SP.md }} testID="studio-needs-bottoms">
          <Txt>A top needs bottoms. Add a pair to your closet to save this outfit.</Txt>
          <Button label="Add bottoms" icon="plus" kind="secondary" onPress={() => router.push('/add-item')} style={{ alignSelf: 'flex-start' }} />
        </View>}
        {!!look.tops && !!look.bottoms && <View style={s.tuck}><Txt kind="strong" style={{ flex: 1 }}>Tuck the top in</Txt><Toggle accessibilityLabel="Tuck the top in" value={tucked} onValueChange={setTucked} testID="studio-tuck" /></View>}
      </View>
    </Page>
  );
}

const s = StyleSheet.create({
  footer: { flexDirection: 'row', gap: SP.md },
  slots: { width: 140, flexDirection: 'column', gap: SP.xs, alignSelf: 'center' },
  slot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: { width: 38, height: 58, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  thumb: { width: 60, height: 60, borderRadius: 10, borderWidth: 2, borderColor: 'transparent', padding: 2, alignItems: 'center', justifyContent: 'center' },
  none: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.surfaceTertiary },
  held: { borderColor: C.highlight },
  lock: { position: 'absolute', right: -6, top: -6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: C.highlight },
  below: { marginTop: SP.lg, width: '100%', maxWidth: 480, alignSelf: 'center' },
  tuck: { flexDirection: 'row', alignItems: 'center', paddingVertical: SP.lg },
});
