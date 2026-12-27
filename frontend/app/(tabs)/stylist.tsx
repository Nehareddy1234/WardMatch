import { useState, useRef, useEffect } from 'react';
import { View, StyleSheet, FlatList, TextInput, Pressable, Image, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import { useSettings } from '@/src/settings';
import { api, ChatMessage } from '@/src/api';
import { showToast, errorMessage } from '@/src/toast';
import { Txt, Chip, IconButton, TextButton } from '@/src/ui';
import { C, SP, F } from '@/src/theme';

const STARTERS = ['What should I wear to the office?', 'What goes with pink?', 'Something for a party'];

const MODELS: { key: 'claude' | 'gpt' | 'gemini'; label: string }[] = [
  { key: 'claude', label: 'Claude' },
  { key: 'gpt', label: 'GPT-5.2' },
  { key: 'gemini', label: 'Gemini' },
];

async function assetToB64(asset: ImagePicker.ImagePickerAsset): Promise<string | null> {
  if (asset.base64 && asset.base64.length > 0) return asset.base64;
  try {
    const res = await fetch(asset.uri);
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(((reader.result as string) || '').split(',')[1] || '');
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export default function Stylist() {
  const { hasKey } = useSettings();
  const inFlight = useRef(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [imgB64, setImgB64] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingUser, setPendingUser] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [model, setModel] = useState<'claude' | 'gpt' | 'gemini'>('claude');
  const listRef = useRef<FlatList>(null);

  useEffect(() => {
    (async () => {
      try {
        const sid = await api.currentSessionId();
        if (sid) {
          const history = await api.chatHistory(sid);
          if (history.length > 0) {
            setSessionId(sid);
            setMessages(history);
          }
        }
      } catch {
        // Fresh start if history cannot be read.
      }
    })();
  }, []);

  useEffect(() => {
    setTimeout(() => listRef.current?.scrollToEnd({ animated: false }), 60);
  }, [messages.length, pendingUser]);

  const pickImage = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.7 });
    if (r.canceled) return;
    const b64 = await assetToB64(r.assets[0]);
    if (b64) setImgB64(b64);
    else showToast('Could not read that image. Try another one.');
  };

  const newChat = async () => {
    if (inFlight.current) return;
    await api.newChatSession();
    setSessionId(undefined);
    setMessages([]);
    setImgB64(null);
  };

  const send = async () => {
    if ((!input.trim() && !imgB64) || inFlight.current) return;
    inFlight.current = true;
    const txt = input.trim() || 'What do you think of this?';
    setInput('');
    const tmpImg = imgB64;
    setImgB64(null);
    setBusy(true);
    setPendingUser(txt);
    try {
      const res = await api.chat(txt, tmpImg || undefined, sessionId, model);
      setSessionId(res.session_id);
      setMessages(m => [...m, res.message]);
    } catch (e) {
      setInput(txt);
      setImgB64(tmpImg);
      showToast(errorMessage(e));
    }
    inFlight.current = false;
    setPendingUser(null);
    setBusy(false);
  };

  return (
    <SafeAreaView style={s.root} edges={['top']} testID="stylist-screen">
      <View style={s.header}>
        <Txt kind="title">Stylist</Txt>
        {messages.length > 0 && <TextButton label="New chat" onPress={newChat} disabled={busy} testID="stylist-new-chat-btn" />}
      </View>
      {hasKey && <View style={s.models}>{MODELS.map(m => <Chip key={m.key} label={m.label} active={model === m.key} onPress={() => setModel(m.key)} testID={`stylist-model-${m.key}`} />)}</View>}

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={80}>
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ paddingHorizontal: SP.xl, paddingVertical: SP.lg, gap: SP.lg, maxWidth: 760, width: '100%' }}
          ListEmptyComponent={pendingUser ? null : (
            <View style={{ gap: SP.md }}>
              <Txt>{hasKey ? 'Ask anything about your clothes. Messages and photos you attach go to your AI provider.' : 'Ask what to wear or which colours go together. Answers come from the labels on your clothes.'}</Txt>
              <View style={{ alignItems: 'flex-start', gap: SP.sm }}>{STARTERS.map(q => <Chip key={q} label={q} active={false} onPress={() => setInput(q)} />)}</View>
            </View>
          )}
          ListFooterComponent={pendingUser ? <View style={s.user}><Txt>{pendingUser}</Txt></View> : null}
          renderItem={({ item }) => (
            <View style={{ gap: SP.md }}>
              <View style={s.user}>
                {!!item.user_image_path && <Image source={{ uri: item.user_image_path }} style={s.attached} />}
                <Txt>{item.user_text}</Txt>
              </View>
              <Txt style={{ maxWidth: 600 }}>{item.ai_text}</Txt>
            </View>
          )}
        />
        {busy && <ActivityIndicator color={C.brand} style={{ alignSelf: 'flex-start', marginHorizontal: SP.xl, marginBottom: SP.md }} />}

        {imgB64 && (
          <View style={s.preview}>
            <Image source={{ uri: `data:image/jpeg;base64,${imgB64}` }} style={{ width: 56, height: 56, borderRadius: 4 }} />
            <IconButton icon="x" label="Remove photo" onPress={() => setImgB64(null)} />
          </View>
        )}
        <View style={s.inputRow}>
          {hasKey && <IconButton icon="image" label="Attach a photo" disabled={busy} onPress={pickImage} testID="stylist-attach-btn" />}
          <TextInput testID="stylist-input" accessibilityLabel="Message the stylist" editable={!busy} value={input} onChangeText={setInput} placeholder="What goes with my pink top?" placeholderTextColor={C.muted} style={s.input} multiline numberOfLines={1} />
          <Pressable accessibilityRole="button" accessibilityLabel="Send" onPress={send} disabled={busy} testID="stylist-send-btn" style={s.send}>
            <Feather name="arrow-up" size={20} color={C.onSurfaceInverse} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { paddingHorizontal: SP.xl, paddingTop: SP.xl, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  models: { flexDirection: 'row', gap: SP.sm, paddingHorizontal: SP.xl, paddingTop: SP.md },
  user: { backgroundColor: C.highlight, alignSelf: 'flex-end', maxWidth: '85%', paddingHorizontal: SP.lg, paddingVertical: SP.md, borderRadius: 18, borderBottomRightRadius: 4 },
  attached: { width: 200, aspectRatio: 1, marginBottom: SP.sm, borderRadius: 4 },
  preview: { flexDirection: 'row', alignItems: 'center', gap: SP.sm, paddingHorizontal: SP.xl, paddingBottom: SP.sm },
  inputRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SP.xl, paddingVertical: SP.md, borderTopWidth: 1, borderTopColor: C.divider, gap: SP.sm },
  input: { flex: 1, minHeight: 48, maxHeight: 110, borderRadius: 24, borderWidth: 1.5, borderColor: C.borderStrong, paddingHorizontal: 18, paddingVertical: 12, fontFamily: F.regular, fontSize: 16, color: C.onSurface },
  send: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' },
});
