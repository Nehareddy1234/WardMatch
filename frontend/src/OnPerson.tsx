import { ReactNode, useEffect, useRef, useState } from 'react';
import { View, Image, Pressable, ActivityIndicator, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { api, PEOPLE, WardrobeItem } from './api';
import { errorMessage } from './toast';
import { personPhoto } from './device-photos';
import { lacksBottoms } from './outfit-rules';
import { itemName } from './Rail';
import { Txt, Button, TextButton } from './ui';
import { C, SP } from './theme';

/** The outfit drawn by AI as really worn, on the body type the person picks. */
export function OnPerson({ items, tucked, maxWidth, startNow, aside }: { aside?: ReactNode; items: WardrobeItem[]; tucked: boolean; maxWidth: number; /** Dress the person at once unless a picture is kept. */ startNow: boolean }) {
  const router = useRouter();
  const [person, setPerson] = useState<string>();
  const [ready, setReady] = useState<boolean>();
  const [picture, setPicture] = useState<string | null>(null);
  const [makingKey, setMaking] = useState('');
  const [error, setError] = useState('');
  const key = person ? api.lookKey(items, tucked, person) : '';
  const shown = useRef(key);
  shown.current = key;
  const making = !!key && makingKey === key;
  const start = useRef(startNow);

  useEffect(() => { Promise.all([api.canDressPerson(), api.getPerson()]).then(([can, who]) => { setReady(can); setPerson(who); }); }, []);
  useEffect(() => {
    setPicture(null); setError('');
    if (key) api.lookOnPerson(key).then(kept => {
      if (shown.current !== key) return;
      setPicture(kept);
      if (api.isDressing(key) || (start.current && ready && !kept)) make();
      start.current = false;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const choose = (id: string) => { setPerson(id); api.setPerson(id); };
  const make = async () => {
    if (!person) return;
    setMaking(key); setError('');
    try {
      const made = await api.dressPerson(items, tucked, person);
      // The outfit may have been changed meanwhile; the picture is kept for when it comes back.
      if (shown.current === key) setPicture(made);
    } catch (e) { if (shown.current === key) setError(errorMessage(e)); }
    setMaking(now => now === key ? '' : now);
  };

  if (ready === undefined || !person) return <ActivityIndicator color={C.brand} style={{ marginVertical: SP.xxl }} />;
  const label = PEOPLE.find(p => p.id === person)!.label;
  return <View style={{ gap: SP.md }}>
    <View style={[s.stage, { maxWidth: maxWidth * 1.35 }]} testID="on-person">
      <Image source={{ uri: picture || personPhoto(person) }} style={s.picture} resizeMode="cover" testID={picture ? 'person-look' : 'person-plain'}
        accessibilityLabel={picture ? `${label} wearing ${items.map(itemName).join(', ')}` : `${label} in plain grey clothes`} />
      {making && <View style={s.wait}><ActivityIndicator color={C.brand} /><Txt kind="small">Putting the clothes on. About 20 seconds</Txt></View>}
    </View>
    {!ready ? <View style={s.actions}>
      <Txt style={s.centre}>Dressing a person needs your free photo service.</Txt>
      <Button label="Connect it" onPress={() => router.push('/ai-photos')} testID="person-connect" />
    </View> : <View style={s.actions}>
      {picture ? <View><TextButton label="Make it again" onPress={make} disabled={making} testID="person-again" /></View>
        : <Button label="Put this outfit on" icon="user" kind="highlight" onPress={make} busy={making} disabled={!items.length} testID="person-make" />}
      <Txt kind="small" color={C.muted} style={s.centre}>{picture ? 'AI drew this from your clothes. It shows how the outfit looks, not whether your size fits.'
        : 'Sends these clothes to your own photo service. Each new picture uses some of today\'s free limit.'}{lacksBottoms(items) ? ' The jeans are only an example.' : ''}</Txt>
    </View>}
    {!!error && <Txt accessibilityRole="alert" color={C.error} style={s.centre}>{error}</Txt>}
    <View style={s.people}>{PEOPLE.map(p => <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={p.label} accessibilityState={{ selected: p.id === person }} disabled={making}
      onPress={() => choose(p.id)} testID={`person-${p.id}`} style={[s.person, p.id === person && { borderColor: C.brand }]}>
      <Image source={{ uri: personPhoto(p.id) }} style={s.thumb} resizeMode="cover" />
    </Pressable>)}</View>
    <Txt kind="small" color={C.muted} style={s.centre}>{person === 'mannequin' ? 'Mannequin. Or pick the build closest to yours.' : `${label}. Pick the build closest to yours.`}</Txt>
    {aside}
  </View>;
}

const s = StyleSheet.create({
  stage: { width: '100%', alignSelf: 'center', aspectRatio: 832 / 1216, borderRadius: 16, overflow: 'hidden', backgroundColor: C.surfaceSecondary },
  picture: { width: '100%', height: '100%' },
  wait: { position: 'absolute', bottom: SP.md, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: SP.sm, backgroundColor: C.surface, paddingHorizontal: SP.md, paddingVertical: SP.sm, borderRadius: 20 },
  people: { flexDirection: 'row', justifyContent: 'center', gap: SP.sm },
  person: { width: 52, height: 76, borderRadius: 10, borderWidth: 2, borderColor: 'transparent', overflow: 'hidden' },
  thumb: { width: '100%', height: '100%' },
  actions: { alignItems: 'center', gap: SP.sm },
  centre: { textAlign: 'center' },
});
