import { zodResolver } from '@hookform/resolvers/zod';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation } from '@tanstack/react-query';
import { type ComponentRef, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { login } from '../api/auth';
import { ApiError } from '../api/errors';
import { commonErrorMessage, GENERIC_MESSAGE } from '../api/errorMessages';
import { loginSchema, type LoginFormValues, toLoginRequest } from '../auth/validation';
import ErrorBanner from '../components/ErrorBanner';
import FormScrollView from '../components/FormScrollView';
import PrimaryButton from '../components/PrimaryButton';
import TextField from '../components/TextField';
import type { AuthStackParamList } from '../navigation/types';
import { useAuthStore } from '../store/authStore';

export const INVALID_CREDENTIALS_MESSAGE = 'Email or password is incorrect';

type Props = NativeStackScreenProps<AuthStackParamList, 'Login'>;

export default function LoginScreen({ navigation }: Props) {
  const signIn = useAuthStore((state) => state.signIn);
  const [banner, setBanner] = useState<string | null>(null);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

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
    mutationFn: (values: LoginFormValues) => login(toLoginRequest(values)),
    onSuccess: (auth) => signIn(auth),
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
    mutation.mutate(values);
  });

  return (
    <FormScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title} accessibilityRole="header">
        Welcome back
      </Text>
      {banner ? <ErrorBanner message={banner} /> : null}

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
        <PrimaryButton
          title="Create an account"
          variant="link"
          disabled={submitting}
          onPress={() => navigation.navigate('Register')}
        />
      </View>
    </FormScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 24, flexGrow: 1, justifyContent: 'center' },
  title: { fontSize: 28, fontWeight: '700', marginBottom: 24 },
  actions: { gap: 8, marginTop: 8 },
});
