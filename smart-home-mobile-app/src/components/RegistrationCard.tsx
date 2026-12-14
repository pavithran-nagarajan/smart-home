import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, StyleSheet, Switch, Text, View } from 'react-native';

import { ApiError, NetworkError } from '../api/errors';
import { commonErrorMessage, NETWORK_MESSAGE } from '../api/errorMessages';
import { ME_QUERY_KEY } from '../api/me';
import { REGISTRATION_QUERY_KEY, setRegistration, useRegistration } from '../api/registration';
import {
  REGISTRATION_ANNOUNCE_OFF,
  REGISTRATION_ANNOUNCE_ON,
  REGISTRATION_ERROR,
  REGISTRATION_HEADING,
  REGISTRATION_LABEL,
  REGISTRATION_LOADING,
  REGISTRATION_LOCKED,
  REGISTRATION_OFF,
  REGISTRATION_ON,
  RETRY,
} from '../members/messages';
import ErrorBanner from './ErrorBanner';
import PrimaryButton from './PrimaryButton';

/**
 * The owners' Registration switch (design 002, 8.7). No confirmation: it is not destructive and
 * can be undone at once. While saving the switch shows the requested value, disabled, with a
 * spinner; if the server refuses it moves back and the reason shows in the card.
 */
export default function RegistrationCard() {
  const queryClient = useQueryClient();
  const registration = useRegistration();
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({ mutationFn: (open: boolean) => setRegistration(open) });
  const saving = mutation.isPending;

  const toggle = async (open: boolean) => {
    setError(null);
    try {
      const result = await mutation.mutateAsync(open);
      queryClient.setQueryData(REGISTRATION_QUERY_KEY, result);
      AccessibilityInfo.announceForAccessibility(
        result.open ? REGISTRATION_ANNOUNCE_ON : REGISTRATION_ANNOUNCE_OFF,
      );
    } catch (failure) {
      if (failure instanceof ApiError) {
        if (failure.status === 401) return; // the global sign-out takes over
        if (failure.code === 'registration_locked') {
          setError(failure.message);
          void queryClient.invalidateQueries({ queryKey: REGISTRATION_QUERY_KEY });
          return;
        }
        if (failure.code === 'forbidden') {
          void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
        }
      }
      setError(
        failure instanceof NetworkError
          ? NETWORK_MESSAGE
          : (commonErrorMessage(failure) ??
              (failure instanceof ApiError ? failure.message : NETWORK_MESSAGE)),
      );
    }
  };

  const data = registration.data;
  const loadFailed = !data && registration.isError;
  const loading = !data && !loadFailed;
  const checked = saving ? mutation.variables === true : (data?.open ?? false);
  const disabled = loading || loadFailed || saving || data?.locked === true;
  const description = loading
    ? REGISTRATION_LOADING
    : data?.locked
      ? REGISTRATION_LOCKED
      : data?.open
        ? REGISTRATION_ON
        : REGISTRATION_OFF;

  return (
    <View style={styles.card} testID="registration-card">
      <Text style={styles.heading} accessibilityRole="header">
        {REGISTRATION_HEADING}
      </Text>
      <View style={styles.row}>
        <Text style={styles.label}>{REGISTRATION_LABEL}</Text>
        {saving ? <ActivityIndicator style={styles.spinner} color="#1A5FD0" /> : null}
        <Switch
          testID="switch-registration"
          value={checked}
          disabled={disabled}
          onValueChange={(value) => void toggle(value)}
          accessibilityLabel={REGISTRATION_LABEL}
          accessibilityRole="switch"
          accessibilityState={{ checked, disabled }}
          trackColor={{ false: '#B6BEC9', true: '#1A5FD0' }}
        />
      </View>

      {loadFailed ? (
        <>
          <Text style={styles.description}>{REGISTRATION_ERROR}</Text>
          <PrimaryButton
            title={RETRY}
            variant="link"
            onPress={() => void registration.refetch()}
            testID="button-retry-registration"
            accessibilityLabel="Retry loading the registration setting"
          />
        </>
      ) : (
        <Text style={styles.description}>{description}</Text>
      )}
      {error ? (
        <View style={styles.error}>
          <ErrorBanner message={error} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#F3F5F8', borderRadius: 12, padding: 16, marginBottom: 20 },
  heading: { fontSize: 18, fontWeight: '600', marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
  label: { flex: 1, fontSize: 16 },
  spinner: { marginRight: 12 },
  description: { fontSize: 14, color: '#5F6B7A', marginTop: 4, lineHeight: 20 },
  error: { marginTop: 12 },
});
