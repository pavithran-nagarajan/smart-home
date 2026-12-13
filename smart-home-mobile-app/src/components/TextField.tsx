import { type ComponentRef, type ReactNode, type Ref, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';
import { useEnsureFocusedFieldVisible } from './FormScrollView';

interface Props extends Omit<TextInputProps, 'style'> {
  label: string;
  error?: string;
  /** Helper text under the input, for example a phone format hint. */
  hint?: string;
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
  /** Rendered inside the bordered row, before the input (for example a country-code select). */
  leading?: ReactNode;
}

/**
 * Labelled input. A `secureTextEntry` field gets a show/hide toggle.
 * The error is announced to screen readers and exposed as the input's accessibility hint.
 */
export default function TextField({
  label,
  error,
  hint,
  inputRef,
  leading,
  secureTextEntry,
  onFocus,
  editable = true,
  ...inputProps
}: Props) {
  const [revealed, setRevealed] = useState(false);
  const isSecret = secureTextEntry === true;
  const ensureVisible = useEnsureFocusedFieldVisible();

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.inputRow, error ? styles.inputError : null]}>
        {leading}
        <TextInput
          testID={`input-${label
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '')}`}
          {...inputProps}
          ref={inputRef}
          onFocus={(event) => {
            onFocus?.(event);
            ensureVisible?.();
          }}
          editable={editable}
          secureTextEntry={isSecret && !revealed}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          accessibilityState={{ disabled: !editable }}
          style={styles.input}
        />
        {isSecret ? (
          <Pressable
            onPress={() => setRevealed((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel={revealed ? `Hide ${label}` : `Show ${label}`}
            style={styles.toggle}
            hitSlop={8}
          >
            <Text style={styles.toggleText}>{revealed ? 'Hide' : 'Show'}</Text>
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginBottom: 16 },
  label: { fontSize: 14, fontWeight: '600', marginBottom: 6 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#B6BEC9',
    borderRadius: 8,
    backgroundColor: '#fff',
  },
  inputError: { borderColor: '#D93025' },
  input: { flex: 1, minHeight: 48, paddingHorizontal: 12, fontSize: 16 },
  toggle: { minHeight: 48, paddingHorizontal: 12, justifyContent: 'center' },
  toggleText: { color: '#1A5FD0', fontWeight: '600' },
  error: { color: '#B3261E', fontSize: 13, marginTop: 4 },
  hint: { color: '#5F6B7A', fontSize: 13, marginTop: 4 },
});
