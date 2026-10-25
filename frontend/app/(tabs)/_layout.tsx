import { Tabs } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { C } from '@/src/theme';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: C.onSurface,
        tabBarInactiveTintColor: C.muted,
        tabBarStyle: {
          backgroundColor: C.surface,
          borderTopColor: C.border,
          borderTopWidth: 1,
          height: 70,
          paddingTop: 6,
          paddingBottom: 12,
        },
        tabBarLabelStyle: { fontSize: 10, letterSpacing: 1.2, textTransform: 'uppercase' },
      }}
    >
      <Tabs.Screen
        name="home"
        options={{ title: 'Home', tabBarIcon: ({ color, size }) => <Feather name="home" size={size - 2} color={color} /> }}
      />
      <Tabs.Screen
        name="wardrobe"
        options={{ title: 'Closet', tabBarIcon: ({ color, size }) => <Feather name="grid" size={size - 2} color={color} /> }}
      />
      <Tabs.Screen
        name="outfits"
        options={{ title: 'Outfits', tabBarIcon: ({ color, size }) => <Feather name="layers" size={size - 2} color={color} /> }}
      />
      <Tabs.Screen
        name="trends"
        options={{ title: 'Trends', tabBarIcon: ({ color, size }) => <Feather name="trending-up" size={size - 2} color={color} /> }}
      />
      <Tabs.Screen
        name="stylist"
        options={{ title: 'Stylist', tabBarIcon: ({ color, size }) => <Feather name="message-circle" size={size - 2} color={color} /> }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: 'Profile', tabBarIcon: ({ color, size }) => <Feather name="user" size={size - 2} color={color} /> }}
      />
    </Tabs>
  );
}
