import { ReactNode } from 'react';
import { View, Text, TextProps, TextInput, TextInputProps, Pressable, ActivityIndicator, ScrollView, Switch, SwitchProps, StyleSheet, ViewStyle, StyleProp, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { C, SP, F, WIDE } from './theme';

type Icon = keyof typeof Feather.glyphMap;

const type = StyleSheet.create({
  title: { fontFamily: F.bold, fontSize: 38, lineHeight: 42, letterSpacing: -1 },
  heading: { fontFamily: F.bold, fontSize: 21, lineHeight: 27, letterSpacing: -0.3 },
  body: { fontFamily: F.regular, fontSize: 16, lineHeight: 23 },
  strong: { fontFamily: F.medium, fontSize: 16, lineHeight: 22 },
  small: { fontFamily: F.regular, fontSize: 14, lineHeight: 20 },
});

export function Txt({ kind = 'body', color = C.onSurface, style, ...rest }: TextProps & { kind?: keyof typeof type; color?: string }) {
  const heading = kind === 'title' || kind === 'heading';
  return <Text accessibilityRole={heading ? 'header' : undefined} {...rest} style={[type[kind], { color }, style]} />;
}

export function useWide() { return useWindowDimensions().width >= WIDE; }

/** Go back, or to Today when the screen was opened directly. */
export function useLeave() {
  const router = useRouter();
  return () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/home'));
}

/** Page shell for screens opened above the tabs. */
export function Page({ title, barTitle, right, footer, children, testID, onBack, backDisabled, backIcon = 'arrow-left', backTestID, wide }: {
  title?: string; /** A short title kept in the bar, leaving the screen to the content. */ barTitle?: string; right?: ReactNode; footer?: ReactNode; children: ReactNode; testID?: string; onBack?: () => void;
  backDisabled?: boolean; backIcon?: Icon; backTestID?: string; wide?: boolean;
}) {
  const leave = useLeave();
  const goBack = onBack || leave;
  const column = { width: '100%' as const, maxWidth: wide ? 1040 : 680, alignSelf: 'center' as const };
  return (
    <SafeAreaView style={s.root} testID={testID}>
      <View style={[s.bar, column]}>
        <IconButton icon={backIcon} label={backIcon === 'x' ? 'Close' : 'Back'} onPress={goBack} disabled={backDisabled} testID={backTestID} />
        {!!barTitle && <Txt kind="heading" numberOfLines={1} style={{ flex: 1, marginLeft: SP.xs }}>{barTitle}</Txt>}
        <View style={s.barRight}>{right}</View>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[{ paddingHorizontal: SP.xl, paddingBottom: SP.xxxl }, column]}>
        {!!title && <Txt kind="title" style={{ marginTop: SP.sm, marginBottom: SP.md }}>{title}</Txt>}
        {children}
      </ScrollView>
      {!!footer && <View style={s.footer}><View style={[{ paddingHorizontal: SP.xl }, column]}>{footer}</View></View>}
    </SafeAreaView>
  );
}

export function Button({ label, onPress, icon, kind = 'primary', busy, disabled, testID, style }: {
  label: string; onPress: () => void; icon?: Icon; kind?: 'primary' | 'secondary' | 'highlight'; busy?: boolean; disabled?: boolean; testID?: string; style?: StyleProp<ViewStyle>;
}) {
  const ink = kind === 'primary' ? C.onSurfaceInverse : kind === 'highlight' ? C.onSurface : C.brand;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }} onPress={onPress} disabled={disabled || busy} testID={testID}
      style={({ pressed }) => [s.button, kind === 'primary' && { backgroundColor: C.brand }, kind === 'highlight' && { backgroundColor: C.highlight },
        kind === 'secondary' && { borderWidth: 1.5, borderColor: C.brand }, disabled && !busy && { opacity: 0.4 }, pressed && { opacity: 0.8 }, style]}>
      {busy ? <ActivityIndicator color={ink} /> : <>
        {!!icon && <Feather name={icon} size={18} color={ink} />}
        <Txt kind="strong" color={ink}>{label}</Txt>
      </>}
    </Pressable>
  );
}

export function TextButton({ label, onPress, disabled, testID, color = C.brand }: { label: string; onPress: () => void; disabled?: boolean; testID?: string; color?: string }) {
  return <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} testID={testID} style={s.textButton}>
    <Txt kind="strong" color={disabled ? C.muted : color} style={{ textDecorationLine: 'underline' }}>{label}</Txt>
  </Pressable>;
}

export function IconButton({ icon, label, onPress, disabled, color = C.onSurface, testID }: { icon: Icon; label: string; onPress: () => void; disabled?: boolean; color?: string; testID?: string }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled} testID={testID} style={[s.iconButton, disabled && { opacity: 0.4 }]}>
    <Feather name={icon} size={22} color={color} />
  </Pressable>;
}

export function Chip({ label, active, onPress, disabled, testID }: { label: string; active: boolean; onPress: () => void; disabled?: boolean; testID?: string }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: active, disabled: !!disabled }} onPress={onPress} disabled={disabled} testID={testID}
    style={[s.chip, active && { backgroundColor: C.highlight, borderColor: C.highlight }]}>
    <Txt kind="small" style={active && { fontFamily: F.medium }}>{label}</Txt>
  </Pressable>;
}

/** One choice out of a few views of the same thing. */
export function Segmented<T extends string>({ options, value, onChange }: { options: { id: T; label: string; testID?: string }[]; value: T; onChange: (id: T) => void }) {
  return <View style={s.segments}>{options.map(o => {
    const active = o.id === value;
    return <Pressable key={o.id} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => onChange(o.id)} testID={o.testID} style={[s.segment, active && s.segmentOn]}>
      <Txt kind="small" numberOfLines={1} color={active ? C.onSurface : C.muted} style={active && { fontFamily: F.medium }}>{o.label}</Txt>
    </Pressable>;
  })}</View>;
}

/** A line that opens to show more. `summary` says what is inside while it is closed. */
export function Disclosure({ title, summary, open, onToggle, children, testID }: { title: string; summary?: string; open: boolean; onToggle: () => void; children: ReactNode; testID?: string }) {
  return <View style={s.disclosure}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open} onPress={onToggle} testID={testID} style={({ pressed }) => [s.disclosureHead, pressed && { opacity: 0.6 }]}>
      <View style={{ flex: 1 }}><Txt kind="strong">{title}</Txt>{!open && !!summary && <Txt kind="small" color={C.muted}>{summary}</Txt>}</View>
      <Feather name={open ? 'chevron-up' : 'chevron-down'} size={20} color={C.muted} />
    </Pressable>
    {open && <View style={{ paddingBottom: SP.lg }}>{children}</View>}
  </View>;
}

export const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Horizontally scrolling category filter. */
export function CategoryFilter({ categories, value, onChange, prefix, counts }: { counts?: Record<string, number>; categories: string[]; value: string; onChange: (c: string) => void; prefix: string }) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: SP.sm, paddingHorizontal: SP.xl, paddingVertical: SP.sm }}>
    {categories.map(c => <Chip key={c} label={`${sentence(c)}${counts?.[c] ? ` ${counts[c]}` : ''}`} active={value === c} onPress={() => onChange(c)} testID={`${prefix}-${c}`} />)}
  </ScrollView>;
}

export function Field({ label, hint, ...input }: TextInputProps & { label: string; hint?: string }) {
  return <View style={{ gap: 6 }}>
    <Txt kind="strong">{label}</Txt>
    <TextInput accessibilityLabel={label} placeholderTextColor={C.muted} {...input} style={[s.input, input.style]} />
    {!!hint && <Txt kind="small" color={C.muted}>{hint}</Txt>}
  </View>;
}

export function Toggle(props: SwitchProps) {
  const web = { activeThumbColor: C.surface }; // react-native-web only; ignored on native
  return <Switch trackColor={{ true: C.brand, false: C.borderStrong }} thumbColor={C.surface} {...web} {...props} />;
}

export function LinkRow({ icon, title, sub, onPress, testID }: { icon: Icon; title: string; sub?: string; onPress: () => void; testID?: string }) {
  return <Pressable accessibilityRole="button" onPress={onPress} testID={testID} style={({ pressed }) => [s.linkRow, pressed && { backgroundColor: C.surfaceSecondary }]}>
    <Feather name={icon} size={20} color={C.brand} />
    <View style={{ flex: 1 }}><Txt kind="strong">{title}</Txt>{!!sub && <Txt kind="small" color={C.muted}>{sub}</Txt>}</View>
    <Feather name="chevron-right" size={20} color={C.muted} />
  </Pressable>;
}

export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return <View style={s.empty}>
    <MaterialCommunityIcons name="hanger" size={88} color={C.surfaceTertiary} />
    <Txt kind="heading" style={{ textAlign: 'center' }}>{title}</Txt>
    <Txt color={C.muted} style={{ textAlign: 'center', maxWidth: 340 }}>{body}</Txt>
    {!!action && <View style={{ marginTop: SP.md }}>{action}</View>}
  </View>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.surface },
  bar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: SP.md, minHeight: 56 },
  barRight: { flexDirection: 'row', alignItems: 'center' },
  footer: { borderTopWidth: 1, borderTopColor: C.divider, paddingVertical: SP.md, backgroundColor: C.surface },
  button: { minHeight: 50, borderRadius: 25, paddingHorizontal: SP.xl, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SP.sm },
  textButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  chip: { minHeight: 38, borderRadius: 19, paddingHorizontal: 15, borderWidth: 1.5, borderColor: C.surfaceTertiary, justifyContent: 'center' },
  input: { minHeight: 50, borderRadius: 8, borderWidth: 1.5, borderColor: C.borderStrong, paddingHorizontal: 14, paddingVertical: 12, fontFamily: F.regular, fontSize: 16, color: C.onSurface, backgroundColor: C.surface },
  segments: { flexDirection: 'row', alignSelf: 'center', padding: 3, borderRadius: 22, backgroundColor: C.surfaceSecondary },
  segment: { minHeight: 38, paddingHorizontal: SP.lg, borderRadius: 19, justifyContent: 'center' },
  segmentOn: { backgroundColor: C.highlight },
  disclosure: { borderBottomWidth: 1, borderBottomColor: C.divider },
  disclosureHead: { flexDirection: 'row', alignItems: 'center', gap: SP.md, minHeight: 56, paddingVertical: SP.sm },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: SP.lg, paddingVertical: SP.lg, borderBottomWidth: 1, borderBottomColor: C.divider },
  empty: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: SP.xl, paddingVertical: SP.xxl, gap: SP.sm },
});
