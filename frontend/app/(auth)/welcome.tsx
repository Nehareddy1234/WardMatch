import { View, Text, Pressable, StyleSheet, ImageBackground } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { C, SP, F } from '@/src/theme';

export default function Welcome() {
  const router = useRouter();
  return (
    <View style={{ flex: 1, backgroundColor: C.surfaceInverse }} testID="welcome-screen">
      <ImageBackground
        source={{ uri: 'https://images.unsplash.com/photo-1776273920142-f30bceff0cf3?w=900&q=80' }}
        style={{ flex: 1 }}
      >
        <LinearGradient
          colors={['transparent', 'rgba(28,27,26,0.2)', 'rgba(28,27,26,0.95)']}
          style={{ flex: 1, justifyContent: 'flex-end' }}
        >
          <SafeAreaView edges={['bottom']} style={{ paddingHorizontal: SP.xl, paddingBottom: SP.xl }}>
            <Text style={s.brand}>WARDMATCH</Text>
            <Text style={s.title}>Your personal{'\n'}wardrobe.</Text>
            <Text style={s.sub}>Organize your pieces and build outfits on your device. No account or API key required. AI features are optional.</Text>
            <Pressable
              testID="welcome-signup-btn"
              style={s.primary}
              onPress={() => router.replace('/(tabs)/home')}
            >
              <Text style={s.primaryText}>Get Started</Text>
            </Pressable>
          </SafeAreaView>
        </LinearGradient>
      </ImageBackground>
    </View>
  );
}

const s = StyleSheet.create({
  brand: { color: C.onSurfaceInverse, letterSpacing: 6, fontSize: 12, marginBottom: SP.md, opacity: 0.85 },
  title: { color: C.onSurfaceInverse, fontFamily: F.display, fontSize: 44, lineHeight: 48, fontWeight: '300', marginBottom: SP.md },
  sub: { color: C.onSurfaceInverse, opacity: 0.85, fontSize: 14, lineHeight: 20, marginBottom: SP.xl },
  primary: { backgroundColor: C.surface, paddingVertical: 16, alignItems: 'center', marginBottom: SP.md },
  primaryText: { color: C.onSurface, fontSize: 14, letterSpacing: 2, fontWeight: '600' },
});
