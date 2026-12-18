import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';

/** 统一的基础控件，保证各屏风格一致（无第三方 UI 依赖） */

export function Screen(props: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[s.screen, props.style]}>{props.children}</View>;
}

export function Card(props: { children: React.ReactNode; title?: string }) {
  return (
    <View style={s.card}>
      {props.title ? <Text style={s.cardTitle}>{props.title}</Text> : null}
      {props.children}
    </View>
  );
}

export function Button(props: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'danger' | 'ghost';
  disabled?: boolean;
  loading?: boolean;
}) {
  const { variant = 'primary', disabled, loading } = props;
  return (
    <Pressable
      onPress={props.onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        s.btn,
        variant === 'primary' && s.btnPrimary,
        variant === 'danger' && s.btnDanger,
        variant === 'ghost' && s.btnGhost,
        (disabled || loading) && s.btnDisabled,
        pressed && s.btnPressed,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={variant === 'ghost' ? '#2563eb' : '#fff'} />
      ) : (
        <Text style={[s.btnText, variant === 'ghost' && s.btnTextGhost]}>{props.title}</Text>
      )}
    </Pressable>
  );
}

export function Field(props: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  placeholder?: string;
  secure?: boolean;
  autoCapitalize?: 'none' | 'sentences';
}) {
  return (
    <View style={s.field}>
      <Text style={s.label}>{props.label}</Text>
      <TextInput
        style={s.input}
        value={props.value}
        onChangeText={props.onChangeText}
        placeholder={props.placeholder}
        placeholderTextColor="#94a3b8"
        secureTextEntry={props.secure}
        autoCapitalize={props.autoCapitalize ?? 'none'}
        autoCorrect={false}
      />
    </View>
  );
}

export function Row(props: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[s.row, props.style]}>{props.children}</View>;
}

export function Hint(props: { text: string; tone?: 'info' | 'warn' | 'error' }) {
  const tone = props.tone ?? 'info';
  return (
    <Text
      style={[
        s.hint,
        tone === 'warn' && { color: '#b45309' },
        tone === 'error' && { color: '#dc2626' },
      ]}
    >
      {props.text}
    </Text>
  );
}

export function Empty(props: { text: string }) {
  return (
    <View style={s.empty}>
      <Text style={s.emptyText}>{props.text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0f172a', padding: 16 },
  card: {
    backgroundColor: '#1e293b',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#334155',
  },
  cardTitle: { color: '#e2e8f0', fontSize: 15, fontWeight: '700', marginBottom: 10 },
  btn: {
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 8,
  },
  btnPrimary: { backgroundColor: '#2563eb' },
  btnDanger: { backgroundColor: '#dc2626' },
  btnGhost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: '#3b82f6' },
  btnDisabled: { opacity: 0.5 },
  btnPressed: { opacity: 0.8 },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  btnTextGhost: { color: '#60a5fa' },
  field: { marginBottom: 10 },
  label: { color: '#94a3b8', fontSize: 13, marginBottom: 4 },
  input: {
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 10,
    color: '#e2e8f0',
    paddingHorizontal: 12,
    height: 44,
    fontSize: 15,
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  hint: { color: '#94a3b8', fontSize: 12, marginTop: 6, lineHeight: 17 },
  empty: { padding: 24, alignItems: 'center' },
  emptyText: { color: '#64748b', fontSize: 13, textAlign: 'center' },
});
