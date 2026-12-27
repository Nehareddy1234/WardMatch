import { useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { useRouter } from 'expo-router';
import { api, readServiceLink } from '@/src/api';
import { showToast, errorMessage } from '@/src/toast';
import { Txt, Button, TextButton, Field, Page } from '@/src/ui';
import { C, SP } from '@/src/theme';

const NAMES = { cloudflare: 'Your Cloudflare photo service', huggingface: 'Your Hugging Face account' };

export default function AiPhotos() {
  const router = useRouter();
  const [account, setAccount] = useState<keyof typeof NAMES | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.photoAccount().then(setAccount);
    // Opened from a connect link: fill it in, but let the person decide.
    if (Platform.OS === 'web' && window.location.hash.startsWith('#photos=')) {
      setInput(window.location.href);
      window.history.replaceState(window.history.state, '', window.location.pathname);
    }
  }, []);
  const service = readServiceLink(input);

  const connect = async () => {
    if (busy || !input.trim()) return;
    setBusy(true);
    try {
      await api.connectPhotos(input.trim());
      showToast('Connected. New photos become shop photos by themselves', 'success');
      router.replace('/(tabs)/wardrobe');
    } catch (e) { showToast(errorMessage(e)); }
    setBusy(false);
  };
  const disconnect = async () => {
    try { await api.disconnectPhotos(); setAccount(null); showToast('Disconnected', 'success'); } catch (e) { showToast(errorMessage(e)); }
  };

  return <Page title="Shop photos" testID="ai-photos-screen" footer={<Button label={account ? 'Replace connection' : 'Connect'} onPress={connect} busy={busy} disabled={!input.trim()} testID="ai-photos-save" />}>
    <View style={{ gap: SP.lg }}>
      <Txt>AI turns your photos into ironed shop photos, as if worn on a mannequin. Without a connection you get only a few a day.</Txt>
      {account && <View style={{ gap: SP.sm }}><Txt kind="strong" color={C.success}>{NAMES[account]} is connected.</Txt><TextButton label="Disconnect" color={C.error} onPress={disconnect} testID="ai-photos-remove" /></View>}
      {service && <Txt kind="strong" testID="ai-photos-found">Your photos will go to {service.url.replace('https://', '')}. Connect only if this is your own photo service.</Txt>}
      <Field label="Connect link or Hugging Face key" placeholder="Paste it here" hint="Kept only on this device. Do not connect on a shared computer." value={input} onChangeText={setInput} secureTextEntry autoCapitalize="none" autoCorrect={false} testID="ai-photos-input" />
      <Txt kind="small" color={C.muted}>No photo service of your own? A free Hugging Face key of the type Read gives you a few more a day.</Txt>
      <TextButton label="Open the Hugging Face key page" onPress={() => Linking.openURL('https://huggingface.co/settings/tokens/new?tokenType=read')} testID="ai-photos-open" />
    </View>
  </Page>;
}
