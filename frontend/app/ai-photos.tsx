import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { api } from '@/src/api';
import { showToast, errorMessage } from '@/src/toast';
import { Txt, Button, TextButton, Field, Page, useLeave } from '@/src/ui';
import { C, SP } from '@/src/theme';

export default function AiPhotos() {
  const leave = useLeave();
  const [saved, setSaved] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.getHfKey().then(key => setSaved(!!key)); }, []);

  const connect = async () => {
    if (busy || !input.trim()) return;
    setBusy(true);
    try {
      const name = await api.setHfKey(input.trim());
      showToast(name ? `Connected as ${name}` : 'Connected', 'success');
      leave();
    } catch (e) { showToast(errorMessage(e)); }
    setBusy(false);
  };
  const disconnect = async () => {
    try { await api.setHfKey(null); setSaved(false); showToast('Account disconnected', 'success'); } catch (e) { showToast(errorMessage(e)); }
  };

  return <Page title="Shop photos" testID="ai-photos-screen" footer={<Button label={saved ? 'Replace key' : 'Connect'} onPress={connect} busy={busy} disabled={!input.trim()} testID="ai-photos-save" />}>
    <View style={{ gap: SP.lg }}>
      <Txt>AI turns your photos into ironed shop photos, as if worn on a mannequin. Without an account you get only a few a day. A free Hugging Face account gives you more.</Txt>
      {saved && <View style={{ gap: SP.sm }}><Txt kind="strong" color={C.success}>Your account is connected.</Txt><TextButton label="Disconnect" color={C.error} onPress={disconnect} testID="ai-photos-remove" /></View>}
      <View style={{ gap: SP.sm }}>
        <Txt>1. Sign in or make a free account at Hugging Face.</Txt>
        <Txt>2. Create a key of the type Read, then copy it.</Txt>
        <Txt>3. Paste it below.</Txt>
      </View>
      <TextButton label="Open the Hugging Face key page" onPress={() => Linking.openURL('https://huggingface.co/settings/tokens/new?tokenType=read')} testID="ai-photos-open" />
      <Field label="Hugging Face key" placeholder="hf_…" hint="Kept only on this device and sent only to Hugging Face. Do not connect on a shared computer." value={input} onChangeText={setInput} secureTextEntry autoCapitalize="none" autoCorrect={false} testID="ai-photos-input" />
    </View>
  </Page>;
}
