import { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '@/src/auth';
import { api } from '@/src/api';
import { C, SP, F } from '@/src/theme';

export default function Profile() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [stats, setStats] = useState({ items: 0, outfits: 0 });
  const [color, setColor] = useState<{ season?: string; best_colors?: string[] } | null>(null);

  useFocusEffect(useCallback(() => {
    Promise.all([api.listWardrobe(), api.listOutfits(), api.latestColor()]).then(([i, o, c]) => {
      setStats({ items: i.length, outfits: o.length });
      if (c && c.season) setColor(c);
    }).catch(() => {});
  }, []));

  return (
    <SafeAreaView style={s.root} edges={['top']} testID="profile-screen">
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }}>
        <View style={s.header}>
          <Text style={s.eyebrow}>PROFILE</Text>
          <Text style={s.name}>{user?.name}</Text>
          <Text style={s.email}>{user?.email}</Text>
        </View>

        <View style={s.statsRow}>
          <View style={s.statCard}>
            <Text style={s.statNum}>{stats.items}</Text>
            <Text style={s.statLabel}>ITEMS</Text>
          </View>
          <View style={s.statCard}>
            <Text style={s.statNum}>{stats.outfits}</Text>
            <Text style={s.statLabel}>OUTFITS</Text>
          </View>
        </View>

        {color?.season && (
          <View style={s.colorCard}>
            <Text style={s.eyebrow}>YOUR PALETTE</Text>
            <Text style={s.season}>{color.season}</Text>
            <View style={s.swatchRow}>
              {(color.best_colors || []).slice(0, 6).map((c, i) => (
                <View key={i} style={[s.swatch, { backgroundColor: c }]} />
              ))}
            </View>
          </View>
        )}

        <View style={s.section}>
          <Pressable style={s.row} onPress={() => router.push('/color')} testID="profile-color-row">
            <Feather name="droplet" size={18} color={C.onSurface} />
            <Text style={s.rowTitle}>Color analysis</Text>
            <Feather name="chevron-right" size={18} color={C.muted} />
          </Pressable>
          <Pressable style={s.row} onPress={() => router.push('/shop')} testID="profile-shop-row">
            <Feather name="shopping-bag" size={18} color={C.onSurface} />
            <Text style={s.rowTitle}>Shop the edit</Text>
            <Feather name="chevron-right" size={18} color={C.muted} />
          </Pressable>
          <Pressable style={s.row} onPress={logout} testID="profile-logout-btn">
            <Feather name="log-out" size={18} color={C.error} />
            <Text style={[s.rowTitle, { color: C.error }]}>Sign out</Text>
            <View style={{ width: 18 }} />
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { paddingHorizontal: SP.xl, paddingTop: SP.lg, paddingBottom: SP.xl },
  eyebrow: { fontSize: 10, letterSpacing: 2, color: C.muted, marginBottom: SP.sm },
  name: { fontFamily: F.display, fontSize: 36, color: C.onSurface },
  email: { color: C.muted, fontSize: 13, marginTop: 4 },
  statsRow: { flexDirection: 'row', marginHorizontal: SP.xl, gap: SP.md, marginBottom: SP.xl },
  statCard: { flex: 1, backgroundColor: C.surfaceSecondary, padding: SP.xl, alignItems: 'center' },
  statNum: { fontFamily: F.display, fontSize: 44, color: C.onSurface },
  statLabel: { fontSize: 10, letterSpacing: 2, color: C.muted, marginTop: 4 },
  colorCard: { marginHorizontal: SP.xl, backgroundColor: C.surfaceSecondary, padding: SP.xl, marginBottom: SP.xl },
  season: { fontFamily: F.display, fontSize: 24, color: C.onSurface, marginTop: SP.sm, marginBottom: SP.md },
  swatchRow: { flexDirection: 'row', gap: 0 },
  swatch: { flex: 1, height: 40 },
  section: { paddingHorizontal: SP.xl },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: SP.lg, borderBottomWidth: 1, borderBottomColor: C.divider, gap: SP.md },
  rowTitle: { color: C.onSurface, fontSize: 15, flex: 1 },
});
