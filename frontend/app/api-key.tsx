import { useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { api } from '@/src/api';
import { useSettings } from '@/src/settings';
import { showToast, errorMessage } from '@/src/toast';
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
  return <SafeAreaView style={{ flex: 1, backgroundColor: C.surface }} testID="api-key-screen">
    <ScrollView contentContainerStyle={{ padding: SP.xl, gap: SP.lg }}>
      <Pressable onPress={() => router.replace('/(tabs)/home')}><Text style={{ color: C.brand }}>Continue without AI</Text></Pressable>
      <Text style={{ fontSize: 32, color: C.onSurface }}>Optional AI</Text>
      <Text style={{ color: C.muted }}>Your wardrobe and local outfit builder work without a server or API key. Connect AI only for photo tagging, open-ended chat, live trend styling, selfie analysis and generated try-on images.</Text>
      <Text style={{ color: C.muted }}>AI sends your request and relevant photos to the configured backend and AI provider. Use an Emergent LLM key from app.emergent.sh. On web, the key stays in memory until the page reloads. On mobile, it is stored in the device keychain.</Text>
      <TextInput accessibilityLabel="AI API key" testID="api-key-input" value={input} onChangeText={setInput} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="Emergent LLM key" style={{ padding: 16, borderWidth: 1, borderColor: C.borderStrong, color: C.onSurface }} />
      <Pressable testID="api-key-submit-btn" disabled={busy || !input.trim()} onPress={submit} style={{ padding: 16, backgroundColor: C.onSurface }}>
        {busy ? <ActivityIndicator color={C.onSurfaceInverse} /> : <Text style={{ color: C.onSurfaceInverse }}>Validate and save key</Text>}
      </Pressable>
      {!!apiKey && <Pressable disabled={busy} onPress={async () => { try { await logout(); setInput(''); showToast('Key removed'); } catch (e) { showToast(errorMessage(e)); } }}><Text style={{ color: C.error }}>Delete key from device</Text></Pressable>}
    </ScrollView>
  </SafeAreaView>;
}
