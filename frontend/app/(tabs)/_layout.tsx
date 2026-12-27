import { Tabs } from 'expo-router';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useWide } from '@/src/ui';
import { C, F } from '@/src/theme';

export default function TabsLayout() {
  const wide = useWide();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: C.surface },
        tabBarPosition: wide ? 'left' : 'bottom',
        tabBarLabelPosition: wide ? 'beside-icon' : 'below-icon',
        tabBarActiveTintColor: wide ? C.onSurface : C.brand,
        tabBarInactiveTintColor: C.muted,
        tabBarActiveBackgroundColor: wide ? C.highlight : undefined,
        tabBarStyle: wide
          ? { backgroundColor: C.surface, borderRightColor: C.divider, minWidth: 210, paddingTop: 20 }
          : { backgroundColor: C.surface, borderTopColor: C.divider, height: 62 + insets.bottom, paddingTop: 4 },
        tabBarLabelStyle: { fontFamily: F.medium, fontSize: wide ? 16 : 12, lineHeight: wide ? 22 : 16 },
      }}
    >
      <Tabs.Screen name="home" options={{ title: 'Today', tabBarIcon: ({ color, size }) => <Feather name="sun" size={size - 2} color={color} /> }} />
      <Tabs.Screen name="wardrobe" options={{ title: 'Closet', tabBarIcon: ({ color, size }) => <MaterialCommunityIcons name="hanger" size={size + 2} color={color} /> }} />
      <Tabs.Screen name="outfits" options={{ title: 'Outfits', tabBarIcon: ({ color, size }) => <Feather name="layers" size={size - 2} color={color} /> }} />
      <Tabs.Screen name="stylist" options={{ title: 'Stylist', tabBarIcon: ({ color, size }) => <Feather name="message-circle" size={size - 2} color={color} /> }} />
      <Tabs.Screen name="profile" options={{ title: 'You', tabBarIcon: ({ color, size }) => <Feather name="user" size={size - 2} color={color} /> }} />
      {/* Opened from Today, so the bar stays at five. */}
      <Tabs.Screen name="trends" options={{ href: null }} />
    </Tabs>
  );
}
