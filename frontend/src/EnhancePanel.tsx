import { ReactNode, useEffect, useRef, useState } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { api } from '@/src/api';
import { sendToGemini, GEMINI_LOOKS, GeminiLook } from '@/src/gemini-handoff';
import { errorMessage } from '@/src/toast';
import { Txt, Button, TextButton, IconButton, Chip, Disclosure, Field } from '@/src/ui';
import { C, SP } from '@/src/theme';

type Props = {
  /** Reads the photo currently shown, as base64. */
  getPhoto: () => Promise<string>;
  /** The photo before enhancement, when the current one is enhanced. */
  before?: string;
  /** Called with the new photo and the photo to return to (undefined after undo). */
  onChange: (b64: string, before?: string, made?: 'enhanced' | 'redrawn') => void;
  showingBefore: boolean;
  onShowBefore: (show: boolean) => void;
  onBusy?: (busy: boolean) => void;
  disabled?: boolean;
  /** What the piece is, so an AI redraw keeps it that way. Redrawing waits until the type is picked. */
  category?: string;
  tags?: string;
  color?: string;
  /** Set where the screen has no type picker. */
  typeOptional?: boolean;
  /** How the current photo was made, when it was enhanced automatically. */
  autoMade?: 'enhanced' | 'redrawn';
  /** More fixes, shown with the other tools. */
  children?: ReactNode;
};
type Job = { kind: 'look' } | { kind: 'refine' };

// Agreed once per app session for the free service; paid runs ask every time.
let agreedToUpload = false;

export function EnhancePanel({ getPhoto, before, onChange, showingBefore, onShowBefore, onBusy, disabled, category, tags, color, typeOptional, autoMade, children }: Props) {
  const [info, setInfo] = useState<{ configured: boolean; paid: boolean; provider?: string }>({ configured: false, paid: false });
  const [look, setLook] = useState<GeminiLook>('ghost');
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [asking, setAsking] = useState<Job | null>(null);
  const [working, setWorking] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [change, setChange] = useState('');
  const [made, setMade] = useState<'' | 'enhanced' | 'redrawn'>('');
  const state = before ? made || autoMade || '' : ''; // Undo or a new photo clears it.
  useEffect(() => { api.reshapeStatus().then(setInfo); }, []);
  const off = disabled || !!working;
  const needsType = !category && !typeOptional;

  const run = async (label: string, task: () => Promise<void>) => {
    setWorking(label); setError(''); setNote(''); onShowBefore(false); onBusy?.(true);
    try { await task(); } catch (e) {
      const message = errorMessage(e);
      setError(message);
      if (/limit/i.test(message)) { setOpen(true); setMore(true); } // Show the free Gemini route.
    }
    setWorking(''); onBusy?.(false);
  };
  const start = (job: Job) => run(job.kind === 'refine' ? 'Changing… about 1 minute' : 'Redrawing… about 1 minute', async () => {
    const current = await getPhoto();
    // "Try again" restarts from the real photo so AI changes do not pile up.
    const source = job.kind === 'refine' ? current : before || current;
    const result = await api.reshapePhoto(source, look, job.kind === 'refine' ? change.trim() : undefined,
      { category, tags: (tags || '').split(',').map(t => t.trim()).filter(Boolean), color });
    onChange(result, before || current, 'redrawn');
    setMade('redrawn');
    if (job.kind === 'refine') setChange('');
  });
  const request = (job: Job) => { if (info.paid || !agreedToUpload) setAsking(job); else start(job); };
  const confirm = () => { const job = asking!; if (!info.paid) agreedToUpload = true; setAsking(null); start(job); };

  // Always turn from the same starting photo, so repeated taps do not blur it.
  const turned = useRef({ base: '', angle: 0, result: '' });
  const turn = (step: number) => run('Turning…', async () => {
    const current = await getPhoto();
    const t = turned.current.result === current ? turned.current : { base: current, angle: 0, result: '' };
    const angle = t.angle + step;
    const result = angle === 0 ? t.base : await api.rotatePhoto(t.base, angle);
    turned.current = { base: t.base, angle, result };
    onChange(result, before || current);
  });
  const enhance = () => run('Enhancing…', async () => {
    const current = await getPhoto();
    onChange(await api.enhancePhoto(current), before || current, 'enhanced');
    setMade('enhanced');
  });
  const lighting = () => run('Fixing lighting…', async () => {
    const current = await getPhoto();
    onChange(await api.fixLighting(current), before || current);
  });
  const send = () => run('Opening Gemini…', async () => { setNote(await sendToGemini(before || await getPhoto(), look, category)); });
  const importResult = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.9 });
    if (r.canceled) return;
    const b64 = r.assets[0].base64;
    if (!b64) { setError('Could not read that image.'); return; }
    await run('Loading…', async () => { onChange(b64, before || await getPhoto(), 'redrawn'); setMade('redrawn'); });
  };

  const idle = !asking && !working;

  return (
    <View style={s.panel} testID="enhance-panel">
      {!!before && <View style={s.row}>
        <Chip label="Before" active={showingBefore} onPress={() => onShowBefore(true)} disabled={off} testID="enhance-before" />
        <Chip label="After" active={!showingBefore} onPress={() => onShowBefore(false)} disabled={off} testID="enhance-after" />
        <TextButton label="Undo" disabled={off} onPress={() => { onShowBefore(false); setMade(''); onChange(before); }} testID="enhance-undo" />
      </View>}
      {state === 'redrawn' && <Txt kind="small" color={C.muted}>AI drew this picture. Check the colour, length and details against the real piece.</Txt>}

      {!!asking && <View style={s.ask}>
        <Txt>{info.paid ? 'This sends the photo to Google and is billed to your Gemini API account.' : info.provider === 'cloudflare' ? 'This sends the photo to your own Cloudflare photo service.' : 'This sends the photo to a free public Hugging Face demo, run by a third party.'}</Txt>
        <View style={s.row}>
          <Button label="Send photo" onPress={confirm} testID="enhance-confirm" />
          <TextButton label="Cancel" onPress={() => setAsking(null)} />
        </View>
      </View>}
      {!!working && <View style={s.row}><ActivityIndicator color={C.brand} /><Txt kind="strong">{working}</Txt></View>}
      <Disclosure title="Edit photo" summary="Lighting, straightening and redrawing" open={open} onToggle={() => setOpen(v => !v)} testID="enhance-open">
      <View style={{ gap: SP.sm }}>
      {idle && <View style={s.row}>
        {!state && <Button label="Enhance photo" kind="highlight" disabled={off} onPress={enhance} testID="enhance-btn" />}
        <TextButton label="Fix lighting" disabled={off} onPress={lighting} testID="enhance-lighting" />
        <TextButton label={more ? 'Fewer options' : 'More options'} disabled={off} onPress={() => setMore(v => !v)} testID="enhance-more" />
      </View>}
      {idle && <View style={[s.row, { columnGap: 0 }]}>
        <Txt kind="strong">Straighten by hand</Txt>
        <View style={{ width: SP.sm }} />
        <IconButton icon="rotate-ccw" label="Turn left" disabled={off} onPress={() => turn(-2)} testID="enhance-turn-left" />
        <IconButton icon="rotate-cw" label="Turn right" disabled={off} onPress={() => turn(2)} testID="enhance-turn-right" />
      </View>}
      {idle && !state && <Txt kind="small" color={C.muted}>Enhance softens creases on your real photo. Deep folds stay, and no detail is changed.</Txt>}

      {more && idle && <View style={s.ai}>
        <Txt kind="strong">Redraw with AI</Txt>
        <Txt kind="small" color={C.muted}>AI draws a new, fully ironed picture. It can change buttons, pattern, length or shape.</Txt>
        <View style={s.row}>{GEMINI_LOOKS.map(l => <Chip key={l.id} label={l.label} active={look === l.id} onPress={() => setLook(l.id)} testID={`enhance-look-${l.id}`} />)}</View>
        {needsType && <Txt kind="small" color={C.muted} testID="enhance-needs-type">Pick the type below first, so it stays the same kind of piece.</Txt>}
        {info.configured && <View style={s.row}><Button label={state === 'redrawn' ? 'Redraw again' : 'Redraw with AI'} kind="secondary" disabled={off || needsType} onPress={() => request({ kind: 'look' })} testID="enhance-redraw" /></View>}
        {state === 'redrawn' && info.configured && <View style={s.refine}>
          <View style={{ flex: 1 }}><Field label="Change something" value={change} onChangeText={setChange} maxLength={300} placeholder="Straighten the left sleeve" testID="enhance-refine-input" /></View>
          <Button label="Refine" kind="secondary" disabled={off || needsType || !change.trim()} onPress={() => request({ kind: 'refine' })} testID="enhance-refine" />
        </View>}
        <Txt kind="small" color={C.muted}>Or make it in your own Gemini app, then bring the result back.</Txt>
        <View style={s.row}>
          <TextButton label="1. Send to Gemini" disabled={off || needsType} onPress={send} testID="enhance-gemini-send" />
          <TextButton label="2. Use its result" disabled={off} onPress={importResult} testID="enhance-gemini-import" />
        </View>
      </View>}
      {idle && children}
      </View>
      </Disclosure>
      {!!note && <Txt kind="small" color={C.muted}>{note}</Txt>}
      {!!error && <Txt accessibilityRole="alert" color={C.error}>{error}</Txt>}
    </View>
  );
}

const s = StyleSheet.create({
  panel: { gap: SP.sm, paddingVertical: SP.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: SP.lg, rowGap: SP.sm },
  ask: { gap: SP.md, padding: SP.lg, borderRadius: 8, backgroundColor: C.surfaceSecondary },
  ai: { gap: SP.sm, paddingLeft: SP.lg, borderLeftWidth: 2, borderLeftColor: C.divider },
  refine: { flexDirection: 'row', alignItems: 'flex-end', gap: SP.md },
});
