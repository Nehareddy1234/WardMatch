import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { api } from '@/src/api';
import { useSettings } from '@/src/settings';
import { showToast, errorMessage } from '@/src/toast';
import { Txt, Button, TextButton, Field, Page } from '@/src/ui';
import { C, SP } from '@/src/theme';

export default function ApiKeySetup() {
  const { apiKey, saveKey, logout } = useSettings();
  const router = useRouter();
  const [input, setInput] = useState(apiKey || '');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (busy || !input.trim()) return;
    setBusy(true);
    try {
      const result = await api.testKey(input.trim());
      if (!result.ok) throw new Error('Key validation failed.');
      await saveKey(input.trim());
      router.replace('/(tabs)/home');
    } catch (e) { showToast(errorMessage(e)); }
    finally { setBusy(false); }
  };
  return <Page title="Online AI" testID="api-key-screen" footer={<Button label="Check and save key" onPress={submit} busy={busy} disabled={!input.trim()} testID="api-key-submit-btn" />}>
    <View style={{ gap: SP.lg }}>
      <Txt>You do not need this. Your closet, outfits and background removal all work without it.</Txt>
      <Txt>A key adds photo tagging, open-ended chat, live trends, colour analysis and try-on pictures. These send your request and the photos involved to an AI provider, which may charge you.</Txt>
      <Field label="Emergent LLM key" hint="Get one from app.emergent.sh. In a browser the key is forgotten when the page reloads. On a phone it is kept in the secure keychain." testID="api-key-input" value={input} onChangeText={setInput} secureTextEntry autoCapitalize="none" autoCorrect={false} />
      {!!apiKey && <TextButton label="Delete key" color={C.error} disabled={busy} onPress={async () => { try { await logout(); setInput(''); showToast('Key deleted', 'success'); } catch (e) { showToast(errorMessage(e)); } }} />}
    </View>
  </Page>;
}
