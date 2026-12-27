import { useEffect, useRef, useState } from 'react';
import { View, Image, ActivityIndicator, StyleSheet, useWindowDimensions } from 'react-native';
import { api, WardrobeItem } from './api';
import { errorMessage } from './toast';
import { BODY, Fit, placeGarment, visibleBox } from './mannequin-fit';
import { Txt, Button, TextButton } from './ui';
import { itemName } from './Rail';
import { C, SP } from './theme';

// Agreed once per app session for the free service; paid runs ask every time.
let agreed = false;

type Cutout = { uri: string; fit: Fit };
const pct = (n: number, of: number) => `${(n / of) * 100}%` as const;

/** The user's own clothes, cut out of their photos and layered on a shop mannequin. */
export function Mannequin({ items, tucked = false, onPhotos }: { items: WardrobeItem[]; tucked?: boolean; /** Pieces were saved with new pictures. */ onPhotos?: () => Promise<void> }) {
  const [cutouts, setCutouts] = useState<Record<string, Cutout>>({});
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  // Keep the whole figure visible above the action bar, head to shoes.
  const maxWidth = Math.min(400, Math.max(230, (useWindowDimensions().height - 270) * BODY.width / BODY.height));
  const done = useRef(cutouts);
  done.current = cutouts;
  const key = items.map(i => `${i.id}:${i.image_path.length}:${i.image_path.slice(-24)}`).join('|');

  useEffect(() => {
    let live = true;
    setError('');
    (async () => {
      for (const item of items) {
        if (!live) return;
        if (done.current[item.id]) continue;
        try {
          const cutout = await api.cutout(item);
          if (live) setCutouts(all => ({ ...all, [item.id]: cutout }));
        } catch (e) { if (live) setError(errorMessage(e)); }
      }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  const [asking, setAsking] = useState(false);
  const [paid, setPaid] = useState(false);
  const [own, setOwn] = useState(false);
  const [canIron, setCanIron] = useState(false);
  const [ironing, setIroning] = useState('');
  useEffect(() => { api.reshapeStatus().then(s => { setCanIron(s.configured); setPaid(s.paid); setOwn(s.provider === 'cloudflare'); }); }, []);
  const plain = items.filter(i => cutouts[i.id] && !cutouts[i.id].fit.ironed);
  const ironed = items.filter(i => cutouts[i.id]?.fit.ironed);

  const iron = async () => {
    agreed = true; setAsking(false); setError('');
    for (const [n, item] of plain.entries()) {
      setIroning(`Making shop photo ${n + 1} of ${plain.length}. About a minute each`);
      try {
        const cutout = await api.ironForMannequin(item);
        setCutouts(all => ({ ...all, [item.id]: cutout }));
      } catch (e) { setError(`${itemName(item)}: ${errorMessage(e)}`); break; }
    }
    await onPhotos?.().catch(() => {});
    setIroning('');
  };
  const backToReal = async () => {
    setError(''); setIroning('Going back to your photos');
    try {
      for (const item of ironed) await api.dropShopPhoto(item);
      await onPhotos?.();
      for (const item of ironed) { const cutout = await api.cutout({ ...item, cutout_path: null, cutout_fit: null }); setCutouts(all => ({ ...all, [item.id]: cutout })); }
    } catch (e) { setError(errorMessage(e)); }
    setIroning('');
  };

  const waiting = items.filter(i => !cutouts[i.id]);
  const accessories = items.filter(i => i.category === 'accessories');
  return (
    <View>
      <View style={[s.stage, { maxWidth }]} testID="mannequin" accessible accessibilityRole="image" accessibilityLabel={`Mannequin wearing ${items.map(itemName).join(', ') || 'nothing'}`}>
        <Image source={require('@/assets/images/mannequin.png')} style={s.body} resizeMode="stretch" />
        {items.map(item => {
          const cutout = cutouts[item.id];
          if (!cutout) return null;
          const p = placeGarment(item, cutout.fit, accessories.indexOf(item));
          const upper = item.category === 'tops' || item.category === 'dresses';
          const tuckedIn = tucked && item.category === 'tops' && items.some(i => i.category === 'bottoms');
          const box = visibleBox(p, { tucked: tuckedIn, layered: upper && items.some(i => i.category === 'outerwear' && cutouts[i.id]) });
          return <View key={item.id} testID={`worn-${item.category}`} style={{
            position: 'absolute', overflow: 'hidden', zIndex: tuckedIn ? 1 : p.z,
            left: pct(box.left, BODY.width), top: pct(box.top, BODY.height), width: pct(box.width, BODY.width), height: pct(box.height, BODY.height),
          }}>
            <Image source={{ uri: cutout.uri }} resizeMode="stretch" style={{ position: 'absolute', top: 0, left: pct(p.left - box.left, box.width), width: pct(p.width, box.width), height: pct(p.height, box.height) }} />
          </View>;
        })}
        {waiting.length > 0 && !error && <View style={s.wait}><ActivityIndicator color={C.brand} /><Txt kind="small">Dressing the mannequin</Txt></View>}
      </View>
      <View style={s.look}>
        {ironing ? <View style={s.row}><ActivityIndicator color={C.brand} /><Txt kind="small">{ironing}</Txt></View>
          : asking ? <>
            <Txt>{paid ? 'This sends the photos of these clothes to Google and is billed to your Gemini API account.' : own ? 'This sends the photos of these clothes to your own Cloudflare photo service.' : 'This sends the photos of these clothes to a free public Hugging Face demo, run by a third party.'}</Txt>
            <View style={s.row}><Button label="Send photos" onPress={iron} testID="iron-confirm" /><TextButton label="Cancel" onPress={() => setAsking(false)} /></View>
          </> : <>
            {canIron && plain.length > 0 && !waiting.length && <Button label="Make them shop photos" icon="star" kind="highlight" testID="iron-btn" onPress={() => (paid || !agreed ? setAsking(true) : iron())} />}
            {ironed.length > 0 && <><Txt kind="small" color={C.muted} style={{ textAlign: 'center' }}>AI made these pictures. Small details can differ from the real pieces.</Txt><TextButton label="Use my real photos" onPress={backToReal} testID="iron-undo" /></>}
          </>}
        {!!error && !waiting.length && <Txt accessibilityRole="alert" color={C.error}>{error}</Txt>}
      </View>
      {!!error && waiting.length > 0 && <View style={s.error}>
        <Txt>Could not put {waiting.length === 1 ? itemName(waiting[0]).toLowerCase() : `${waiting.length} pieces`} on the mannequin. {error}</Txt>
        <Button label="Try again" kind="secondary" onPress={() => setAttempt(n => n + 1)} style={{ alignSelf: 'flex-start' }} />
      </View>}
    </View>
  );
}

const s = StyleSheet.create({
  stage: { width: '100%', alignSelf: 'center', aspectRatio: BODY.width / BODY.height, overflow: 'hidden' },
  body: { position: 'absolute', width: '100%', height: '100%', zIndex: 0 },
  wait: { position: 'absolute', bottom: SP.sm, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: SP.sm, backgroundColor: C.surface, paddingHorizontal: SP.md, paddingVertical: SP.sm, borderRadius: 20, zIndex: 9 },
  look: { alignItems: 'center', gap: SP.sm, marginTop: SP.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: SP.lg },
  error: { gap: SP.sm, marginTop: SP.md },
});
