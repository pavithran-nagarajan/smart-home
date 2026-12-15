import { useState } from 'react';
import { Modal, Pressable, View } from 'react-native';

import { PHONE_COUNTRIES, type PhoneCountryIso, getPhoneCountry } from '../auth/phoneCountries';
import { makeStyles } from '../theme/makeStyles';
import AppText from './AppText';
import Icon from './Icon';

interface Props {
  value: PhoneCountryIso;
  onChange: (iso: PhoneCountryIso) => void;
  disabled?: boolean;
}

/**
 * JS-only country-code dropdown: a button that opens a core Modal with one radio row per
 * country. No native module, so it ships through Metro to an existing dev client.
 */
export default function CountryCodeSelect({ value, onChange, disabled = false }: Props) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const selected = getPhoneCountry(value);
  const text = `${selected.name} (${selected.dialCode})`;

  return (
    <>
      <Pressable
        onPress={() => {
          if (!disabled) setOpen(true);
        }}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`Country code, ${selected.name} ${selected.dialCode}`}
        accessibilityHint="Opens the list of country codes"
        accessibilityState={{ disabled, expanded: open }}
        style={[styles.button, disabled ? styles.disabled : null]}
      >
        <AppText variant="body">{text}</AppText>
        <Icon name="expand_more" color="textSecondary" />
      </Pressable>
      <Modal
        testID="country-code-modal"
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <Pressable
          style={styles.backdrop}
          onPress={() => setOpen(false)}
          accessibilityLabel="Close country code list"
          testID="country-code-backdrop"
        >
          <View style={styles.panel} accessibilityRole="radiogroup">
            {PHONE_COUNTRIES.map((country) => {
              const checked = country.iso === value;
              return (
                <Pressable
                  key={country.iso}
                  onPress={() => {
                    onChange(country.iso);
                    setOpen(false);
                  }}
                  accessibilityRole="radio"
                  accessibilityLabel={`${country.name} ${country.dialCode}`}
                  accessibilityState={{ checked }}
                  style={({ pressed }) => [
                    styles.row,
                    pressed && styles.rowPressed,
                    checked && styles.rowSelected,
                  ]}
                >
                  <AppText variant="body">{`${country.name} (${country.dialCode})`}</AppText>
                  {checked ? <Icon name="check" color="primaryText" /> : null}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const useStyles = makeStyles((t) => ({
  button: {
    minHeight: t.size.touch,
    minWidth: t.size.touch,
    paddingHorizontal: t.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.space.xs,
    borderRightWidth: t.border.hairline,
    borderRightColor: t.colors.outlineStrong,
  },
  disabled: { opacity: t.opacity.disabled },
  backdrop: {
    flex: 1,
    backgroundColor: t.colors.scrim,
    justifyContent: 'center',
    padding: t.space.lg,
  },
  panel: {
    backgroundColor: t.colors.surface,
    borderRadius: t.radius.card,
    overflow: 'hidden',
  },
  row: {
    alignSelf: 'stretch',
    minHeight: t.size.touch,
    paddingHorizontal: t.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowPressed: { backgroundColor: t.colors.surfaceRaised },
  rowSelected: { backgroundColor: t.colors.primaryContainer },
}));
