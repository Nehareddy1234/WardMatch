import { ReactNode, useEffect, useRef, useState } from 'react';
import { View, Image, ActivityIndicator, Platform, StyleSheet, ViewStyle, useWindowDimensions } from 'react-native';
import { api, WardrobeItem } from './api';
import { errorMessage } from './toast';
import { asWorn, isButtonUp, lacksBottoms } from './outfit-rules';
import { BODY, Fit, placeGarment, visibleBox } from './mannequin-fit';
import { Txt, Button, Segmented, TextButton } from './ui';
import { OnPerson } from './OnPerson';
import { devicePhotos } from './device-photos';
import { itemName } from './Rail';
import { C, SP } from './theme';

/** Shown under a top when no bottoms are chosen, so the mannequin is never half dressed. */
const SAMPLE = { id: 'sample-bottoms', category: 'bottoms', tags: [] as string[] };
const SAMPLE_FIT: Fit = { ratio: 0.62, axis: 0.5, body: 0.9, waist: 0.63, waist_axis: 0.505 };

// How far an open shirt parts: on the mannequin's grid, and in degrees.
const OPEN = { gap: 28, turn: 3 };

// Agreed once per app session for the free service; paid runs ask every time.
let agreed = false;

// The figure is lit from the front: cloth darkens where it turns away at the sides and meets the piece below it.
// Browser styles only; the phone app shows the pieces unshaded.
const web = (style: object) => (Platform.OS === 'web' ? style : {}) as ViewStyle;
const LIFT = web({ filter: 'drop-shadow(0 3px 3px rgba(23,27,58,.3))' });
const shade = (uri: string, p: { left: number; width: number }) => {
  const at = (x: number) => `${((x - p.left) / p.width) * 100}%`;
  const dark = 'rgba(23,27,58,.34)', none = 'rgba(23,27,58,0)';
  return web({ mixBlendMode: 'multiply', maskImage: `url("${uri}")`, maskSize: '100% 100%',
    backgroundImage: `linear-gradient(90deg, ${none} ${at(330)}, ${dark} ${at(425)}, ${none} ${at(520)}, ${none} ${at(660)}, ${dark} ${at(775)}, ${none} ${at(870)})` });
};

type Cutout = { uri: string; fit: Fit };
const pct = (n: number, of: number) => `${(n / of) * 100}%` as const;

/** An outfit really worn, drawn by AI, or as an instant preview layered on a shop mannequin. */
export function Mannequin({ items, tucked = false, onPhotos, aside, more = [], startWorn }: { /** Open on the worn picture: a kept one, or put the clothes on now. */ startWorn?: 'kept' | 'now'; items: WardrobeItem[]; tucked?: boolean; /** Controls kept beside the figure. */ aside?: ReactNode; /** Further ways to look at the outfit. */ more?: { id: string; label: string; content: ReactNode; testID?: string }[]; /** Pieces were saved with new pictures. */ onPhotos?: () => Promise<void> }) {
  const [cutouts, setCutouts] = useState<Record<string, Cutout>>({});
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  // Keep the whole figure visible above the action bar, head to shoes.
  const maxWidth = Math.min(400, Math.max(230, (useWindowDimensions().height - 270) * BODY.width / BODY.height));
  const [view, setView] = useState<string>(startWorn && devicePhotos ? 'person' : 'mannequin');
  const [startNow, setStartNow] = useState(startWorn === 'now');
  // Without the photo service there is no worn picture to open on.
  useEffect(() => { if (startWorn === 'kept') api.canDressPerson().then(can => { if (!can) setView('mannequin'); }); }, [startWorn]);
  const show = (next: string, start = false) => {
    setStartNow(start);
    setView(next);
  };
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
  const worn = asWorn(items), sample = lacksBottoms(items);
  const accessories = items.filter(i => i.category === 'accessories');
  const views = [...(devicePhotos ? [{ id: 'person', label: 'Worn', testID: 'view-person' }] : []), { id: 'mannequin', label: devicePhotos ? 'Quick preview' : 'Mannequin', testID: 'view-mannequin' }, ...more];
  const choice = views.length > 1 && <View style={{ marginBottom: SP.md }}><Segmented options={views} value={view} onChange={id => show(id)} /></View>;
  const extra = more.find(m => m.id === view);
  if (extra) return <View>{choice}{extra.content}</View>;
  if (devicePhotos && view === 'person') return <View>{choice}<OnPerson items={items} tucked={tucked} maxWidth={maxWidth} startNow={startNow} aside={aside} /></View>;
  return (
    <View>
      {choice}
      <View style={aside ? s.beside : undefined}>
      <View style={[s.stage, { maxWidth }, !!aside && { flex: 1 }]} testID="mannequin" accessible accessibilityRole="image" accessibilityLabel={`Mannequin wearing ${items.map(itemName).join(', ') || 'nothing'}`}>
        <Image source={require('@/assets/images/mannequin.png')} style={s.body} resizeMode="stretch" />
        {sample && (p => <Image source={require('@/assets/images/sample-bottoms.png')} resizeMode="stretch" testID="sample-bottoms" style={{ position: 'absolute', zIndex: p.z,
          left: pct(p.left, BODY.width), top: pct(p.top, BODY.height), width: pct(p.width, BODY.width), height: pct(p.height, BODY.height) }} />)(placeGarment(SAMPLE, SAMPLE_FIT))}
        {worn.map(item => {
          const cutout = cutouts[item.id];
          if (!cutout) return null;
          const p = placeGarment(item, cutout.fit, accessories.findIndex(a => a.id === item.id));
          const upper = item.category === 'tops' || item.category === 'dresses';
          const tuckedIn = tucked && item.category === 'tops' && (sample || items.some(i => i.category === 'bottoms'));
          const box = visibleBox(p, { tucked: tuckedIn, layered: upper && worn.some(i => i.category === 'outerwear' && cutouts[i.id]) });
          // An open shirt hangs in two halves, showing what is under it.
          if (item.category === 'outerwear' && isButtonUp(item)) return [-1, 1].map(side => <View key={`${item.id}${side}`} testID={side < 0 ? 'worn-open-shirt' : undefined} style={{
            position: 'absolute', overflow: 'hidden', zIndex: p.z, ...LIFT, transformOrigin: side < 0 ? 'top right' : 'top left', transform: [{ rotate: `${side * -OPEN.turn}deg` }],
            left: pct(side < 0 ? p.left - OPEN.gap : p.left + p.width * cutout.fit.axis + OPEN.gap, BODY.width), top: pct(p.top, BODY.height),
            width: pct(p.width * (side < 0 ? cutout.fit.axis : 1 - cutout.fit.axis), BODY.width), height: pct(p.height, BODY.height),
          }}>
            <Image source={{ uri: cutout.uri }} resizeMode="stretch" style={{ position: 'absolute', top: 0, height: '100%', width: pct(1, side < 0 ? cutout.fit.axis : 1 - cutout.fit.axis),
              ...(side < 0 ? { left: 0 } : { right: 0 }) }} />
          </View>);
          return <View key={item.id} testID={`worn-${item.category}`} style={{
            position: 'absolute', overflow: 'hidden', zIndex: tuckedIn ? 1 : p.z, ...LIFT,
            left: pct(box.left, BODY.width), top: pct(box.top, BODY.height), width: pct(box.width, BODY.width), height: pct(box.height, BODY.height),
          }}>
            <Image source={{ uri: cutout.uri }} resizeMode="stretch" style={{ position: 'absolute', top: 0, left: pct(p.left - box.left, box.width), width: pct(p.width, box.width), height: pct(p.height, box.height) }} />
            {item.category !== 'shoes' && item.category !== 'accessories' && <View style={[{ position: 'absolute', top: 0, left: pct(p.left - box.left, box.width), width: pct(p.width, box.width), height: pct(p.height, box.height) }, shade(cutout.uri, p)]} />}
          </View>;
        })}
        {waiting.length > 0 && !error && <View style={s.wait}><ActivityIndicator color={C.brand} /><Txt kind="small">{aside ? 'Dressing' : 'Dressing the mannequin'}</Txt></View>}
      </View>
      {aside}
      </View>
      {sample && <Txt kind="small" color={C.muted} style={{ textAlign: 'center', marginTop: SP.sm }}>The jeans are only an example. Add your own bottoms to replace them.</Txt>}
      <View style={s.look}>
        {ironing ? <View style={s.row}><ActivityIndicator color={C.brand} /><Txt kind="small">{ironing}</Txt></View>
          : asking ? <>
            <Txt>{paid ? 'This sends the photos of these clothes to Google and is billed to your Gemini API account.' : own ? 'This sends the photos of these clothes to your own Cloudflare photo service.' : 'This sends the photos of these clothes to a free public Hugging Face demo, run by a third party.'}</Txt>
            <View style={s.row}><Button label="Send photos" onPress={iron} testID="iron-confirm" /><TextButton label="Cancel" onPress={() => setAsking(false)} /></View>
          </> : <>
            {!!devicePhotos && items.length > 0 && !waiting.length && <Button label="See it worn" icon="user" kind="highlight" onPress={() => show('person', true)} testID="see-on-person" />}
            {canIron && plain.length > 0 && !waiting.length && <View><TextButton label={plain.length === 1 ? 'Make 1 shop photo' : `Make ${plain.length} shop photos`} testID="iron-btn" onPress={() => (paid || !agreed ? setAsking(true) : iron())} /></View>}
            {ironed.length > 0 && <><Txt kind="small" color={C.muted} style={{ textAlign: 'center' }}>AI made these pictures. Small details can differ from the real pieces.</Txt><View><TextButton label="Use my real photos" onPress={backToReal} testID="iron-undo" /></View></>}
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
  beside: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-start', gap: SP.md },
  body: { position: 'absolute', width: '100%', height: '100%', zIndex: 0 },
  wait: { position: 'absolute', bottom: SP.sm, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: SP.sm, backgroundColor: C.surface, paddingHorizontal: SP.md, paddingVertical: SP.sm, borderRadius: 20, zIndex: 9 },
  look: { alignItems: 'center', gap: SP.sm, marginTop: SP.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: SP.lg },
  error: { gap: SP.sm, marginTop: SP.md },
});
