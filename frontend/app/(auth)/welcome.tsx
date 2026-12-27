import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Rail } from '@/src/Rail';
import { Txt, Button } from '@/src/ui';
import { C, SP } from '@/src/theme';

export default function Welcome() {
  const router = useRouter();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.surface, justifyContent: 'space-between' }} testID="welcome-screen">
      <View style={{ paddingTop: SP.xxxl }}><Rail items={[]} width={0} onPressItem={() => {}} /></View>
      <View style={{ padding: SP.xl, gap: SP.md, maxWidth: 560 }}>
        <Txt kind="title">Wear more of what you own</Txt>
        <Txt>Photograph your clothes and get outfits made from them. No account needed.</Txt>
        <Button label="Open my closet" onPress={() => router.replace('/(tabs)/home')} testID="welcome-signup-btn" style={{ marginTop: SP.md }} />
      </View>
    </SafeAreaView>
  );
}
