import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, View } from 'react-native';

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
import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import AppText from './AppText';
import Card from './Card';
import ErrorBanner from './ErrorBanner';
import PrimaryButton from './PrimaryButton';
import Toggle from './Toggle';

/**
 * The owners' Registration switch (design 002, 8.7). No confirmation: it is not destructive and
 * can be undone at once. While saving the switch shows the requested value, disabled, with a
 * spinner; if the server refuses it moves back and the reason shows in the card.
 */
export default function RegistrationCard() {
  const styles = useStyles();
  const theme = useTheme();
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
    <Card testID="registration-card">
      <AppText variant="cardTitle" accessibilityRole="header">
        {REGISTRATION_HEADING}
      </AppText>
      <View style={styles.row}>
        <AppText style={styles.label}>{REGISTRATION_LABEL}</AppText>
        {saving ? (
          <ActivityIndicator style={styles.spinner} color={theme.colors.primaryText} />
        ) : null}
        <Toggle
          testID="switch-registration"
          value={checked}
          disabled={disabled}
          onValueChange={(value) => void toggle(value)}
          accessibilityLabel={REGISTRATION_LABEL}
        />
      </View>

      {loadFailed ? (
        <>
          <AppText variant="label" color="textSecondary">
            {REGISTRATION_ERROR}
          </AppText>
          <PrimaryButton
            title={RETRY}
            variant="link"
            onPress={() => void registration.refetch()}
            testID="button-retry-registration"
            accessibilityLabel="Retry loading the registration setting"
          />
        </>
      ) : (
        <AppText variant="label" color="textSecondary">
          {description}
        </AppText>
      )}
      {error ? (
        <View style={styles.error}>
          <ErrorBanner message={error} />
        </View>
      ) : null}
    </Card>
  );
}

const useStyles = makeStyles((t) => ({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch },
  label: { flex: 1 },
  spinner: { marginRight: t.space.sm },
  error: { marginTop: t.space.md },
}));
