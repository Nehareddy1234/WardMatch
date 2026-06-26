import { useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, KeyboardAvoidingView, Platform, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '@/src/auth';
import { C, SP, F } from '@/src/theme';

export default function Login() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setErr('');
    setBusy(true);
    try {
      await login(email.trim(), password);
      router.replace('/(tabs)/home');
    } catch (e: any) {
      setErr('Invalid email or password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.root} testID="login-screen">
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={s.header}>
          <Pressable onPress={() => router.back()} hitSlop={12} testID="login-back-btn">
            <Feather name="arrow-left" size={22} color={C.onSurface} />
          </Pressable>
        </View>
        <View style={s.body}>
          <Text style={s.title}>Welcome back.</Text>
          <Text style={s.sub}>Sign in to access your wardrobe and AI stylist.</Text>

          <Text style={s.label}>EMAIL</Text>
          <TextInput
            testID="login-email-input"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            style={s.input}
            placeholderTextColor={C.muted}
            placeholder="you@email.com"
          />
          <Text style={s.label}>PASSWORD</Text>
          <TextInput
            testID="login-password-input"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            style={s.input}
            placeholderTextColor={C.muted}
            placeholder="••••••••"
          />
          {!!err && <Text style={s.err}>{err}</Text>}
          <Pressable testID="login-submit-btn" style={s.cta} onPress={submit} disabled={busy}>
            {busy ? <ActivityIndicator color={C.onBrand} /> : <Text style={s.ctaText}>Sign in</Text>}
          </Pressable>
          <Pressable onPress={() => router.replace('/(auth)/signup')}>
            <Text style={s.alt}>New here? <Text style={{ color: C.brand }}>Create an account</Text></Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { paddingHorizontal: SP.xl, paddingVertical: SP.md },
  body: { flex: 1, paddingHorizontal: SP.xl, paddingTop: SP.lg },
  title: { fontFamily: F.display, fontSize: 36, color: C.onSurface, marginBottom: SP.sm },
  sub: { color: C.muted, fontSize: 14, marginBottom: SP.xxl },
  label: { fontSize: 11, letterSpacing: 1.5, color: C.muted, marginBottom: SP.sm, marginTop: SP.md },
  input: { borderBottomWidth: 1, borderBottomColor: C.borderStrong, paddingVertical: SP.md, fontSize: 16, color: C.onSurface },
  cta: { backgroundColor: C.onSurface, paddingVertical: 16, alignItems: 'center', marginTop: SP.xl },
  ctaText: { color: C.onSurfaceInverse, letterSpacing: 2, fontWeight: '600' },
  alt: { textAlign: 'center', color: C.onSurface, marginTop: SP.lg, fontSize: 13 },
  err: { color: C.error, marginTop: SP.md, fontSize: 13 },
});
