import { zodResolver } from '@hookform/resolvers/zod';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';

import { login } from '../api/auth';
import { ApiError } from '../api/errors';
import { requestOfferAfterSignIn } from '../applock/useAppLockOffer';
import { commonErrorMessage, GENERIC_MESSAGE } from '../api/errorMessages';
import { loginSchema, type LoginFormValues, toLoginRequest } from '../auth/validation';
import AppText from '../components/AppText';
import ErrorBanner from '../components/ErrorBanner';
import FormScrollView from '../components/FormScrollView';
import PrimaryButton from '../components/PrimaryButton';
import SecondaryButton from '../components/SecondaryButton';
import TextField, { type TextFieldRef } from '../components/TextField';
import type { AuthStackParamList } from '../navigation/types';
import { displayAddress } from '../server/address';
import { useAuthStore } from '../store/authStore';
import { useServerStore } from '../store/serverStore';
import { makeStyles } from '../theme/makeStyles';

export const INVALID_CREDENTIALS_MESSAGE = 'Email or password is incorrect';

type Props = NativeStackScreenProps<AuthStackParamList, 'Login'>;

export default function LoginScreen({ navigation }: Props) {
  const styles = useStyles();
  const signIn = useAuthStore((state) => state.signIn);
  const notice = useAuthStore((state) => state.notice);
  const activeServer = useServerStore((state) =>
    state.servers.find((s) => s.id === state.activeServerId),
  );
  const serverAddress = activeServer ? displayAddress(activeServer.baseUrl) : '';
  const [banner, setBanner] = useState<string | null>(null);
  const passwordRef = useRef<TextFieldRef>(null);

  const {
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const mutation = useMutation({
    mutationFn: async (values: LoginFormValues) => {
      // Capture the server this request goes to; signIn drops the token if it changed.
      const serverId = useServerStore.getState().activeServerId;
      const auth = await login(toLoginRequest(values));
      return { auth, serverId };
    },
    onSuccess: async ({ auth, serverId }) => {
      await signIn(auth, serverId);
      requestOfferAfterSignIn();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 401) {
        setBanner(INVALID_CREDENTIALS_MESSAGE);
      } else if (error instanceof ApiError && error.status === 422 && error.fields) {
        const { email, password } = error.fields;
        if (email) setError('email', { message: email });
        if (password) setError('password', { message: password });
        if (!email && !password) setBanner(error.message);
      } else {
        setBanner(commonErrorMessage(error) ?? GENERIC_MESSAGE);
      }
    },
  });

  const submitting = mutation.isPending;
  const onSubmit = handleSubmit((values) => {
    setBanner(null);
    useAuthStore.setState({ notice: null });
    mutation.mutate(values);
  });

  return (
    <FormScrollView contentContainerStyle={styles.content}>
      <AppText variant="display" accessibilityRole="header" style={styles.title}>
        Welcome back
      </AppText>
      {activeServer ? (
        <View style={styles.server}>
          <AppText
            variant="label"
            color="textSecondary"
            accessibilityLabel={`Server ${serverAddress}`}
          >
            Server: {serverAddress}
          </AppText>
          <PrimaryButton
            title="Change server"
            variant="link"
            disabled={submitting}
            onPress={() => navigation.navigate('ChangeServer')}
            testID="button-change-server"
          />
        </View>
      ) : null}
      {banner ? (
        <ErrorBanner message={banner} />
      ) : notice ? (
        <ErrorBanner message={notice.message} tone={notice.tone} />
      ) : null}

      <Controller
        control={control}
        name="email"
        render={({ field: { value, onChange, onBlur } }) => (
          <TextField
            label="Email"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            error={errors.email?.message}
            editable={!submitting}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
        )}
      />
      <Controller
        control={control}
        name="password"
        render={({ field: { value, onChange, onBlur } }) => (
          <TextField
            label="Password"
            inputRef={passwordRef}
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            error={errors.password?.message}
            editable={!submitting}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="password"
            textContentType="password"
            returnKeyType="done"
            onSubmitEditing={() => void onSubmit()}
          />
        )}
      />

      <View style={styles.actions}>
        <PrimaryButton title="Sign in" onPress={() => void onSubmit()} loading={submitting} />
        <SecondaryButton
          title="Create an account"
          disabled={submitting}
          onPress={() => navigation.navigate('Register')}
        />
      </View>
    </FormScrollView>
  );
}

const useStyles = makeStyles((t) => ({
  content: { padding: t.space.screen, flexGrow: 1, justifyContent: 'center' },
  title: { marginBottom: t.space.sm },
  server: { marginBottom: t.space.md, alignItems: 'flex-start' },
  actions: { gap: t.space.sm, marginTop: t.space.sm },
}));
