import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { View, ActivityIndicator, Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useIconFonts } from '@/src/hooks/use-icon-fonts';
import { SettingsProvider, useSettings } from '@/src/settings';
import { ToastHost } from '@/src/toast';
import { C } from '@/src/theme';


SplashScreen.preventAutoHideAsync();

function RootGate() {
  const { loading } = useSettings();


  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={C.brand} />
      </View>
    );
  }
  return <View style={{ flex: 1, width: '100%', maxWidth: Platform.OS === 'web' ? 720 : undefined, alignSelf: 'center' }}><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.surface } }} /></View>;
}

export default function RootLayout() {
  const [loaded, error] = useIconFonts();

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync();
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <SettingsProvider>
          <RootGate />
          <ToastHost />
        </SettingsProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
