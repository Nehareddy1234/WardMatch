import { useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, KeyboardAvoidingView, Platform, ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '@/src/auth';
import { C, SP, F } from '@/src/theme';

export default function Signup() {
  const { register } = useAuth();
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setErr('');
    if (!name.trim() || !email.trim() || password.length < 6) {
      setErr('Please complete all fields (min 6 char password).');
      return;
    }
    setBusy(true);
    try {
      await register(email.trim(), password, name.trim());
      router.replace('/(tabs)/home');
    } catch (e: any) {
      setErr('Could not create account. Email may be in use.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.root} testID="signup-screen">
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
          <View style={s.header}>
            <Pressable onPress={() => router.back()} hitSlop={12} testID="signup-back-btn">
              <Feather name="arrow-left" size={22} color={C.onSurface} />
            </Pressable>
          </View>
          <View style={s.body}>
            <Text style={s.title}>Create your{'\n'}atelier.</Text>
            <Text style={s.sub}>Build a digital wardrobe and start receiving personalized outfits.</Text>

            <Text style={s.label}>NAME</Text>
            <TextInput testID="signup-name-input" value={name} onChangeText={setName} style={s.input} placeholderTextColor={C.muted} placeholder="Your name" />
            <Text style={s.label}>EMAIL</Text>
            <TextInput testID="signup-email-input" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" style={s.input} placeholderTextColor={C.muted} placeholder="you@email.com" />
            <Text style={s.label}>PASSWORD</Text>
            <TextInput testID="signup-password-input" value={password} onChangeText={setPassword} secureTextEntry style={s.input} placeholderTextColor={C.muted} placeholder="••••••••" />
            {!!err && <Text style={s.err}>{err}</Text>}
            <Pressable testID="signup-submit-btn" style={s.cta} onPress={submit} disabled={busy}>
              {busy ? <ActivityIndicator color={C.onSurfaceInverse} /> : <Text style={s.ctaText}>Create account</Text>}
            </Pressable>
            <Pressable onPress={() => router.replace('/(auth)/login')}>
              <Text style={s.alt}>Already have an account? <Text style={{ color: C.brand }}>Sign in</Text></Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { paddingHorizontal: SP.xl, paddingVertical: SP.md },
  body: { flex: 1, paddingHorizontal: SP.xl, paddingTop: SP.lg, paddingBottom: SP.xl },
  title: { fontFamily: F.display, fontSize: 40, lineHeight: 44, color: C.onSurface, marginBottom: SP.sm },
  sub: { color: C.muted, fontSize: 14, marginBottom: SP.xl },
  label: { fontSize: 11, letterSpacing: 1.5, color: C.muted, marginBottom: SP.sm, marginTop: SP.md },
  input: { borderBottomWidth: 1, borderBottomColor: C.borderStrong, paddingVertical: SP.md, fontSize: 16, color: C.onSurface },
  cta: { backgroundColor: C.onSurface, paddingVertical: 16, alignItems: 'center', marginTop: SP.xl },
  ctaText: { color: C.onSurfaceInverse, letterSpacing: 2, fontWeight: '600' },
  alt: { textAlign: 'center', color: C.onSurface, marginTop: SP.lg, fontSize: 13 },
  err: { color: C.error, marginTop: SP.md, fontSize: 13 },
});
