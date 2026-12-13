import { zodResolver } from '@hookform/resolvers/zod';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation } from '@tanstack/react-query';
import { type ComponentRef, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { register } from '../api/auth';
import { ApiError } from '../api/errors';
import { commonErrorMessage, GENERIC_MESSAGE } from '../api/errorMessages';
import { DEFAULT_PHONE_COUNTRY, getPhoneCountry } from '../auth/phoneCountries';
import { registerSchema, type RegisterFormValues, toRegisterRequest } from '../auth/validation';
import CountryCodeSelect from '../components/CountryCodeSelect';
import ErrorBanner from '../components/ErrorBanner';
import PrimaryButton from '../components/PrimaryButton';
import TextField from '../components/TextField';
import type { AuthStackParamList } from '../navigation/types';
import { useAuthStore } from '../store/authStore';

export const EMAIL_TAKEN_MESSAGE = 'An account with this email already exists.';

type Props = NativeStackScreenProps<AuthStackParamList, 'Register'>;
type Input = ComponentRef<typeof TextInput>;
const FORM_FIELDS = ['name', 'email', 'phoneNumber', 'password'] as const;
// The API calls the phone field `phone`; on this form it is the `phoneNumber` input.
const SERVER_FIELD_TO_FORM_FIELD: Record<string, string> = { phone: 'phoneNumber' };

function isFormField(name: string): name is (typeof FORM_FIELDS)[number] {
  return (FORM_FIELDS as readonly string[]).includes(name);
}

export default function RegisterScreen({ navigation }: Props) {
  const signIn = useAuthStore((state) => state.signIn);
  const [banner, setBanner] = useState<string | null>(null);
  const emailRef = useRef<Input>(null);
  const phoneRef = useRef<Input>(null);
  const passwordRef = useRef<Input>(null);
  const confirmRef = useRef<Input>(null);

  const {
    control,
    handleSubmit,
    setError,
    trigger,
    formState: { errors, touchedFields, isSubmitted },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      name: '',
      email: '',
      phoneCountry: DEFAULT_PHONE_COUNTRY,
      phoneNumber: '',
      password: '',
      confirmPassword: '',
    },
  });

  const mutation = useMutation({
    mutationFn: (values: RegisterFormValues) => register(toRegisterRequest(values)),
    onSuccess: (auth) => signIn(auth),
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409 && error.code === 'email_taken') {
        setError('email', { message: EMAIL_TAKEN_MESSAGE });
      } else if (error instanceof ApiError && error.status === 403) {
        setBanner(error.message);
      } else if (error instanceof ApiError && error.status === 422 && error.fields) {
        // Map server field errors onto inputs; anything unmapped goes to the banner.
        const unmapped: string[] = [];
        for (const [serverName, message] of Object.entries(error.fields)) {
          const name = SERVER_FIELD_TO_FORM_FIELD[serverName] ?? serverName;
          if (isFormField(name)) setError(name, { message });
          else unmapped.push(message);
        }
        if (unmapped.length > 0 || Object.keys(error.fields).length === 0) {
          setBanner(unmapped[0] ?? error.message);
        }
      } else {
        setBanner(commonErrorMessage(error) ?? GENERIC_MESSAGE);
      }
    },
  });

  const phoneCountry = getPhoneCountry(useWatch({ control, name: 'phoneCountry' }));
  const submitting = mutation.isPending;
  const onSubmit = handleSubmit((values) => {
    setBanner(null);
    mutation.mutate(values);
  });

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title} accessibilityRole="header">
          Create your account
        </Text>
        {banner ? <ErrorBanner message={banner} /> : null}

        <Controller
          control={control}
          name="name"
          render={({ field: { value, onChange, onBlur } }) => (
            <TextField
              label="Name"
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              error={errors.name?.message}
              editable={!submitting}
              autoCapitalize="words"
              autoComplete="name"
              textContentType="name"
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => emailRef.current?.focus()}
            />
          )}
        />
        <Controller
          control={control}
          name="email"
          render={({ field: { value, onChange, onBlur } }) => (
            <TextField
              label="Email"
              inputRef={emailRef}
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
              onSubmitEditing={() => phoneRef.current?.focus()}
            />
          )}
        />
        <Controller
          control={control}
          name="phoneNumber"
          render={({ field: { value, onChange, onBlur } }) => (
            <TextField
              label="Phone (optional)"
              hint={`${phoneCountry.digits} digits, without ${phoneCountry.dialCode}`}
              inputRef={phoneRef}
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              error={errors.phoneNumber?.message}
              editable={!submitting}
              keyboardType="number-pad"
              autoComplete="tel-national"
              textContentType="telephoneNumber"
              maxLength={15}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => passwordRef.current?.focus()}
              leading={
                <Controller
                  control={control}
                  name="phoneCountry"
                  render={({ field: { value: country, onChange: setCountry } }) => (
                    <CountryCodeSelect
                      value={country}
                      disabled={submitting}
                      onChange={(iso) => {
                        setCountry(iso);
                        // Re-check the length straight away, but only for a field the user has
                        // already touched or submitted.
                        if (touchedFields.phoneNumber || isSubmitted) void trigger('phoneNumber');
                      }}
                    />
                  )}
                />
              }
            />
          )}
        />
        <Controller
          control={control}
          name="password"
          render={({ field: { value, onChange, onBlur } }) => (
            <TextField
              label="Password"
              hint="At least 8 characters."
              inputRef={passwordRef}
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              error={errors.password?.message}
              editable={!submitting}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="new-password"
              textContentType="newPassword"
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => confirmRef.current?.focus()}
            />
          )}
        />
        <Controller
          control={control}
          name="confirmPassword"
          render={({ field: { value, onChange, onBlur } }) => (
            <TextField
              label="Confirm password"
              inputRef={confirmRef}
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              error={errors.confirmPassword?.message}
              editable={!submitting}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="new-password"
              textContentType="newPassword"
              returnKeyType="done"
              onSubmitEditing={() => void onSubmit()}
            />
          )}
        />

        <View style={styles.actions}>
          <PrimaryButton
            title="Create account"
            onPress={() => void onSubmit()}
            loading={submitting}
          />
          <PrimaryButton
            title="I already have an account"
            variant="link"
            disabled={submitting}
            onPress={() => navigation.navigate('Login')}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 24, flexGrow: 1 },
  title: { fontSize: 28, fontWeight: '700', marginBottom: 24 },
  actions: { gap: 8, marginTop: 8 },
});
