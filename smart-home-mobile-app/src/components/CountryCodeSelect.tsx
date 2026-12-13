import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { PHONE_COUNTRIES, type PhoneCountryIso, getPhoneCountry } from '../auth/phoneCountries';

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
        <Text style={styles.buttonText}>{text}</Text>
        <Text style={styles.caret} importantForAccessibility="no">
          {'▾'}
        </Text>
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
                  style={[styles.row, checked ? styles.rowSelected : null]}
                >
                  <Text style={[styles.rowText, checked ? styles.rowTextSelected : null]}>
                    {`${country.name} (${country.dialCode})`}
                  </Text>
                  {checked ? <Text style={styles.check}>{'✓'}</Text> : null}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRightWidth: 1,
    borderRightColor: '#B6BEC9',
  },
  disabled: { opacity: 0.5 },
  buttonText: { fontSize: 16 },
  caret: { fontSize: 14, color: '#5F6B7A' },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: 24,
  },
  panel: { backgroundColor: '#fff', borderRadius: 12, overflow: 'hidden' },
  row: {
    minHeight: 48,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowSelected: { backgroundColor: '#E8F0FD' },
  rowText: { fontSize: 16 },
  rowTextSelected: { fontWeight: '700', color: '#1A5FD0' },
  check: { fontSize: 16, color: '#1A5FD0', fontWeight: '700' },
});
