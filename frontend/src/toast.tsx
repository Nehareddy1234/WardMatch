import { useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Txt } from './ui';
import { C, SP } from './theme';

type Toast = { message: string; kind: 'error' | 'success' };
type Listener = (t: Toast) => void;

let listener: Listener | null = null;

export function showToast(message: string, kind: 'error' | 'success' = 'error') {
  listener?.({ message, kind });
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  return 'Something went wrong. Please try again.';
}

export function ToastHost() {
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    listener = (t) => {
      setToast(t);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setToast(null), 3500);
    };
    return () => {
      listener = null;
      if (timer) clearTimeout(timer);
    };
  }, []);

  if (!toast) return null;
  return (
    <View style={s.wrap} pointerEvents="none">
      <View style={[s.toast, toast.kind === 'success' ? s.success : s.errorBg]} testID="toast">
        <Txt kind="small" color={C.onSurfaceInverse} style={{ textAlign: 'center' }} numberOfLines={3}>{toast.message}</Txt>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 96, alignItems: 'center', zIndex: 999, elevation: 10 },
  toast: { maxWidth: '88%', paddingHorizontal: SP.lg, paddingVertical: SP.md, borderRadius: 8 },
  errorBg: { backgroundColor: C.error },
  success: { backgroundColor: C.success },
});
