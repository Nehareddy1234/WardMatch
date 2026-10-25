import { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Image, Pressable, ScrollView, TextInput, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { api, WardrobeItem } from '@/src/api';
import { showToast, errorMessage } from '@/src/toast';
import { C, SP, F, CATEGORIES } from '@/src/theme';

export default function Item() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [it, setIt] = useState<WardrobeItem | null>(null);
  const [category, setCategory] = useState('');
  const [color, setColor] = useState('');
  const [tags, setTags] = useState('');
  const [needsBottom, setNeedsBottom] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.getItem(id).then(i => {
      if (!i) { router.back(); return; }
      setIt(i); setCategory(i.category); setColor(i.color); setTags((i.tags || []).join(', '));
      setNeedsBottom(!!i.needs_bottom);
    }).catch(e => showToast(errorMessage(e)));
  }, [id]);

  const save = async () => {
    setBusy(true);
    try {
      await api.updateWardrobe(id, {
        category,
        color,
        tags: tags.split(',').map(t => t.trim()).filter(Boolean),
        needs_bottom: needsBottom,
      });
      showToast('Item updated', 'success');
      router.back();
    } catch (e) { showToast(errorMessage(e)); }
    setBusy(false);
  };

  const del = async () => {
    setBusy(true);
    try { await api.deleteWardrobe(id); router.back(); } catch (e) { showToast(errorMessage(e)); }
    setBusy(false);
  };

  if (!it) return <SafeAreaView style={s.root}><ActivityIndicator color={C.brand} style={{ marginTop: 80 }} /></SafeAreaView>;

  return (
    <SafeAreaView style={s.root} testID="item-screen">
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}><Feather name="arrow-left" size={22} color={C.onSurface} /></Pressable>
        <Pressable onPress={del} hitSlop={12} testID="item-delete-btn"><Feather name="trash-2" size={20} color={C.error} /></Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }}>
        <View style={s.imgWrap}>
          <Image source={{ uri: it.image_path }} style={s.img} resizeMode="contain" />
        </View>
        <View style={s.form}>
          <Text style={s.label}>CATEGORY</Text>
          <View style={s.chipRow}>
            {CATEGORIES.filter(c => c !== 'all').map(c => (
              <Pressable key={c} onPress={() => setCategory(c)} style={[s.chip, category === c && s.chipActive]}>
                <Text style={[s.chipText, category === c && s.chipTextActive]}>{c}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={s.label}>COLOR</Text>
          <TextInput value={color} onChangeText={setColor} style={s.input} placeholderTextColor={C.muted} />
          <Text style={s.label}>TAGS</Text>
          <TextInput value={tags} onChangeText={setTags} style={s.input} placeholder="casual, cotton" placeholderTextColor={C.muted} />

          {category === 'dresses' && (
            <>
              <Text style={s.label}>STYLING</Text>
              <Pressable
                style={s.toggleRow}
                onPress={() => setNeedsBottom(v => !v)}
                testID="item-needs-bottom-toggle"
              >
                <View style={{ flex: 1 }}>
                  <Text style={s.toggleTitle}>Pair with a bottom</Text>
                  <Text style={s.toggleSub}>
                    On for kurtis, long tunics, long shirts. Off for frocks, gowns, full dresses.
                  </Text>
                </View>
                <View style={[s.toggleSwitch, needsBottom && s.toggleSwitchOn]}>
                  <View style={[s.toggleKnob, needsBottom && s.toggleKnobOn]} />
                </View>
              </Pressable>
            </>
          )}
        </View>
      </ScrollView>
      <Pressable style={s.cta} onPress={save} disabled={busy} testID="item-save-btn">
        {busy ? <ActivityIndicator color={C.onSurfaceInverse} /> : <Text style={s.ctaText}>Save</Text>}
      </Pressable>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  header: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: SP.xl, paddingVertical: SP.md },
  imgWrap: { aspectRatio: 1, backgroundColor: C.surfaceSecondary, alignItems: 'center', justifyContent: 'center', marginHorizontal: SP.xl },
  img: { width: '85%', height: '85%' },
  form: { padding: SP.xl },
  label: { fontSize: 11, letterSpacing: 1.5, color: C.muted, marginTop: SP.md, marginBottom: SP.sm },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SP.sm },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1, borderColor: C.borderStrong },
  chipActive: { backgroundColor: C.onSurface, borderColor: C.onSurface },
  chipText: { color: C.onSurface, fontSize: 12, textTransform: 'capitalize' },
  chipTextActive: { color: C.onSurfaceInverse },
  input: { borderBottomWidth: 1, borderBottomColor: C.borderStrong, paddingVertical: SP.md, fontSize: 16, color: C.onSurface },
  toggleRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: SP.md, gap: SP.md, borderBottomWidth: 1, borderBottomColor: C.divider },
  toggleTitle: { fontSize: 15, color: C.onSurface, marginBottom: 2 },
  toggleSub: { fontSize: 12, color: C.muted, lineHeight: 16 },
  toggleSwitch: { width: 44, height: 26, borderRadius: 13, backgroundColor: C.surfaceTertiary, padding: 3, justifyContent: 'center' },
  toggleSwitchOn: { backgroundColor: C.onSurface },
  toggleKnob: { width: 20, height: 20, borderRadius: 10, backgroundColor: C.surface },
  toggleKnobOn: { alignSelf: 'flex-end' },
  cta: { position: 'absolute', bottom: SP.xl, left: SP.xl, right: SP.xl, backgroundColor: C.onSurface, paddingVertical: 16, alignItems: 'center' },
  ctaText: { color: C.onSurfaceInverse, letterSpacing: 2, fontWeight: '600' },
});
