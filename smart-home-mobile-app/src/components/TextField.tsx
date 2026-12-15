import { type ComponentRef, type ReactNode, type Ref, useState } from 'react';
import { TextInput, type TextInputProps, View } from 'react-native';

import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import { textStyle } from '../theme/theme';
import AppText from './AppText';
import { useEnsureFocusedFieldVisible } from './FormScrollView';
import IconButton from './IconButton';
import { kebab } from './kebab';

/** The instance type of the input, for `inputRef` (focus the next field). */
export type TextFieldRef = ComponentRef<typeof TextInput>;

interface Props extends Omit<TextInputProps, 'style'> {
  label: string;
  error?: string;
  /** Helper text under the input, for example a phone format hint. */
  hint?: string;
  inputRef?: Ref<TextFieldRef>;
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
  onBlur,
  editable = true,
  ...inputProps
}: Props) {
  const theme = useTheme();
  const styles = useStyles();
  const [revealed, setRevealed] = useState(false);
  const [focused, setFocused] = useState(false);
  const isSecret = secureTextEntry === true;
  const ensureVisible = useEnsureFocusedFieldVisible();

  return (
    <View style={styles.container}>
      <AppText variant="label" style={styles.label}>
        {label}
      </AppText>
      <View style={[styles.inputRow, error ? styles.rowError : focused && styles.rowFocused]}>
        {leading}
        <TextInput
          testID={`input-${kebab(label)}`}
          placeholderTextColor={theme.colors.textSecondary}
          selectionColor={theme.colors.primary}
          cursorColor={theme.colors.primary}
          maxFontSizeMultiplier={1.5}
          {...inputProps}
          ref={inputRef}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
            ensureVisible?.();
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          editable={editable}
          secureTextEntry={isSecret && !revealed}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          accessibilityState={{ disabled: !editable }}
          style={styles.input}
        />
        {isSecret ? (
          <IconButton
            icon={revealed ? 'visibility_off' : 'visibility'}
            onPress={() => setRevealed((v) => !v)}
            accessibilityLabel={revealed ? `Hide ${label}` : `Show ${label}`}
          />
        ) : null}
      </View>
      {error ? (
        <AppText
          variant="label"
          color="alertText"
          style={styles.note}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="label" color="textSecondary" style={styles.note}>
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  container: { marginBottom: t.space.md },
  label: { marginBottom: t.space.xs },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: t.size.input,
    borderWidth: t.border.hairline,
    borderColor: t.colors.outlineStrong,
    borderRadius: t.radius.input,
    backgroundColor: t.colors.surface,
  },
  rowFocused: { borderWidth: t.border.focus, borderColor: t.colors.primary },
  rowError: { borderWidth: t.border.focus, borderColor: t.colors.alertText },
  input: {
    ...textStyle(t, 'body'),
    flex: 1,
    minHeight: t.size.touch,
    paddingHorizontal: t.space.md,
    color: t.colors.textPrimary,
  },
  note: { marginTop: t.space.xs },
}));
