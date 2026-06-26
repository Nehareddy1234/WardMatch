import { useState, useRef, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, TextInput, Pressable, Image, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Feather } from '@expo/vector-icons';
import { api, ChatMessage } from '@/src/api';
import { C, SP, F } from '@/src/theme';

const MODELS: { key: 'claude' | 'gpt' | 'gemini'; label: string }[] = [
  { key: 'claude', label: 'Claude' },
  { key: 'gpt', label: 'GPT-5.2' },
  { key: 'gemini', label: 'Gemini' },
];

export default function Stylist() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [imgB64, setImgB64] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [model, setModel] = useState<'claude' | 'gpt' | 'gemini'>('claude');
  const listRef = useRef<FlatList>(null);

  const pickImage = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, base64: true, quality: 0.7 });
    if (!r.canceled && r.assets[0].base64) setImgB64(r.assets[0].base64);
  };

  const send = async () => {
    if (!input.trim() && !imgB64) return;
    const txt = input.trim() || 'What do you think of this?';
    setInput('');
    const tmpImg = imgB64;
    setImgB64(null);
    setBusy(true);
    try {
      const res = await api.chat(txt, tmpImg || undefined, sessionId, model);
      setSessionId(res.session_id);
      setMessages(m => [...m, res.message]);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (e) {}
    setBusy(false);
  };

  return (
    <SafeAreaView style={s.root} edges={['top']} testID="stylist-screen">
      <View style={s.header}>
        <View>
          <Text style={s.eyebrow}>AI STYLIST</Text>
          <Text style={s.title}>Ask me anything.</Text>
        </View>
      </View>
      <View style={s.modelRow}>
        {MODELS.map(m => (
          <Pressable key={m.key} testID={`stylist-model-${m.key}`} onPress={() => setModel(m.key)} style={[s.modelPill, model === m.key && s.modelPillActive]}>
            <Text style={[s.modelPillText, model === m.key && s.modelPillTextActive]}>{m.label}</Text>
          </Pressable>
        ))}
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={80}>
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: SP.lg, paddingBottom: SP.md, gap: SP.md }}
          ListEmptyComponent={
            <View style={s.empty}>
              <Text style={s.emptyT}>Hello.</Text>
              <Text style={s.emptyS}>Ask what to wear, paste an inspo photo, or get help building an outfit.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={{ gap: SP.sm }}>
              <View style={[s.bubble, s.userBubble]}>
                {!!item.user_image_b64 && (
                  <Image source={{ uri: `data:image/jpeg;base64,${item.user_image_b64}` }} style={s.attachImg} />
                )}
                <Text style={s.userText}>{item.user_text}</Text>
              </View>
              <View style={[s.bubble, s.aiBubble]}>
                <Text style={s.aiText}>{item.ai_text}</Text>
              </View>
            </View>
          )}
        />
        {busy && <View style={s.typing}><ActivityIndicator color={C.brand} /></View>}

        {imgB64 && (
          <View style={s.preview}>
            <Image source={{ uri: `data:image/jpeg;base64,${imgB64}` }} style={s.previewImg} />
            <Pressable onPress={() => setImgB64(null)}><Feather name="x" size={16} color={C.muted} /></Pressable>
          </View>
        )}

        <View style={s.inputRow}>
          <Pressable onPress={pickImage} hitSlop={10} testID="stylist-attach-btn"><Feather name="paperclip" size={20} color={C.muted} /></Pressable>
          <TextInput
            testID="stylist-input"
            value={input}
            onChangeText={setInput}
            placeholder="Message stylist..."
            placeholderTextColor={C.muted}
            style={s.input}
            multiline
          />
          <Pressable onPress={send} disabled={busy} testID="stylist-send-btn" style={s.sendBtn}>
            <Feather name="arrow-up" size={18} color={C.onSurfaceInverse} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { paddingHorizontal: SP.xl, paddingTop: SP.lg, paddingBottom: SP.md },
  eyebrow: { fontSize: 10, letterSpacing: 2, color: C.muted, marginBottom: 4 },
  title: { fontFamily: F.display, fontSize: 30, color: C.onSurface },
  modelRow: { flexDirection: 'row', gap: SP.sm, paddingHorizontal: SP.xl, paddingBottom: SP.md, borderBottomWidth: 1, borderBottomColor: C.divider },
  modelPill: { paddingHorizontal: 14, paddingVertical: 6, borderWidth: 1, borderColor: C.borderStrong, borderRadius: 999 },
  modelPillActive: { backgroundColor: C.onSurface, borderColor: C.onSurface },
  modelPillText: { fontSize: 11, letterSpacing: 1, color: C.onSurface },
  modelPillTextActive: { color: C.onSurfaceInverse },
  empty: { padding: SP.xl, alignItems: 'center' },
  emptyT: { fontFamily: F.display, fontSize: 22, color: C.onSurface, marginBottom: SP.sm },
  emptyS: { color: C.muted, textAlign: 'center' },
  bubble: { padding: SP.md, maxWidth: '85%' },
  userBubble: { backgroundColor: C.surfaceSecondary, alignSelf: 'flex-end' },
  aiBubble: { borderWidth: 1, borderColor: C.borderStrong, alignSelf: 'flex-start' },
  userText: { color: C.onSurface, fontSize: 14, lineHeight: 20 },
  aiText: { color: C.onSurface, fontSize: 14, lineHeight: 20 },
  attachImg: { width: '100%', aspectRatio: 1, marginBottom: SP.sm },
  typing: { padding: SP.md, alignItems: 'flex-start', paddingHorizontal: SP.xl },
  preview: { flexDirection: 'row', alignItems: 'center', gap: SP.sm, paddingHorizontal: SP.lg, paddingBottom: SP.sm },
  previewImg: { width: 48, height: 48 },
  inputRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SP.lg, paddingVertical: SP.md, borderTopWidth: 1, borderTopColor: C.divider, gap: SP.md, backgroundColor: C.surface },
  input: { flex: 1, fontSize: 15, color: C.onSurface, maxHeight: 100 },
  sendBtn: { width: 36, height: 36, borderRadius: 999, backgroundColor: C.onSurface, alignItems: 'center', justifyContent: 'center' },
});
