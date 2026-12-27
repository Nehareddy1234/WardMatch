import { useState, useEffect } from 'react';
import { View, StyleSheet, Image } from 'react-native';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useSettings } from '@/src/settings';
import { api } from '@/src/api';
import { showToast, errorMessage } from '@/src/toast';
import { Txt, Button, Page } from '@/src/ui';
import { C, SP } from '@/src/theme';

export default function ColorAnalysis() {
  const router = useRouter();
  const { hasKey } = useSettings();
  const [b64, setB64] = useState<string | null>(null);
  const [result, setResult] = useState<{ season: string; description: string; best_colors: string[]; avoid_colors: string[] } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.latestColor().then(r => { if (r?.season) setResult(r as any); }); }, []);

  const pick = async () => {
    if (!hasKey) { router.push('/api-key'); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.8 });
    if (!r.canceled && r.assets[0].base64) { setB64(r.assets[0].base64); setResult(null); }
  };

  const analyze = async () => {
    if (!b64) return;
    setBusy(true);
    try { setResult(await api.colorAnalyze(b64)); } catch (e) { showToast(errorMessage(e)); }
    setBusy(false);
  };

  const swatches = (label: string, colors: string[]) => <View>
    <Txt kind="heading" style={{ marginTop: SP.xl, marginBottom: SP.md }}>{label}</Txt>
    <View style={s.swatches}>{colors.map((c, i) => <View key={i} accessibilityLabel={c} style={[s.cloth, { backgroundColor: c }]} />)}</View>
  </View>;

  return (
    <Page title="Your colours" testID="color-screen">
      {result ? <>
        <Txt kind="heading">{result.season}</Txt>
        <Txt style={{ marginTop: SP.sm }}>{result.description}</Txt>
        {swatches('Wear more of', result.best_colors)}
        {swatches('Wear less of', result.avoid_colors)}
        <Button label="Try another selfie" kind="secondary" style={{ alignSelf: 'flex-start', marginTop: SP.xxl }} onPress={() => { setResult(null); setB64(null); }} />
      </> : <>
        <Txt>See which shades suit your skin, hair and eyes. Your selfie is sent to an online AI service, so this needs an AI key.</Txt>
        {!!b64 && <Image source={{ uri: `data:image/jpeg;base64,${b64}` }} style={s.selfie} resizeMode="cover" />}
        <View style={s.actions}>
          {!!b64 && <Button label="Find my colours" onPress={analyze} busy={busy} testID="color-analyze-btn" />}
          <Button label={!hasKey ? 'Set up online AI' : b64 ? 'Change photo' : 'Choose a selfie'} kind={b64 ? 'secondary' : 'primary'} onPress={pick} disabled={busy} testID="color-upload-btn" />
        </View>
      </>}
    </Page>
  );
}

const s = StyleSheet.create({
  selfie: { width: '100%', maxWidth: 360, aspectRatio: 1, borderRadius: 4, marginTop: SP.xl },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.md, marginTop: SP.xl },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.md },
  cloth: { width: 72, height: 96, borderRadius: 4, borderWidth: 1, borderColor: C.divider },
});
