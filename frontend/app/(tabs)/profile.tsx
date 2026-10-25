import { useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { api } from '@/src/api';
import { C, SP, F } from '@/src/theme';

export default function Profile() {
  const router = useRouter();
  const [stats, setStats] = useState({ items: 0, outfits: 0 });
  const [color, setColor] = useState<any>(null);

  useFocusEffect(useCallback(() => {
    Promise.all([api.listWardrobe(), api.listOutfits(), api.latestColor()]).then(([i, o, c]) => {
      setStats({ items: i.length, outfits: o.length });
      if (c) setColor(c);
    }).catch(() => {});
  }, []));

  return (
    <SafeAreaView style={s.root} edges={['top']} testID="profile-screen">
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }}>
        <View style={s.header}>
          <Text style={s.eyebrow}>WARDMATCH</Text>
          <Text style={s.name}>On-device wardrobe</Text>
          <Text style={s.email}>Your wardrobe is stored on this device. Optional AI sends requests and relevant photos to the backend and AI provider.</Text>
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

        <View style={s.section}>
          <Pressable style={s.row} onPress={() => router.push('/color')} testID="profile-color-row">
            <Feather name="droplet" size={18} color={C.onSurface} />
            <Text style={s.rowTitle}>Color analysis</Text>
            <Feather name="chevron-right" size={18} color={C.muted} />
          </Pressable>
          <Pressable style={s.row} onPress={() => router.navigate('/api-key')} testID="profile-key-row">
            <Feather name="key" size={18} color={C.onSurface} />
            <Text style={s.rowTitle}>Optional AI settings</Text>
            <Feather name="chevron-right" size={18} color={C.muted} />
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
  section: { paddingHorizontal: SP.xl },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: SP.lg, borderBottomWidth: 1, borderBottomColor: C.divider, gap: SP.md },
  rowTitle: { color: C.onSurface, fontSize: 15, flex: 1 },
});
