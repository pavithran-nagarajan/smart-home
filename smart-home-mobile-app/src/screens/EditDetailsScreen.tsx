import { zodResolver } from '@hookform/resolvers/zod';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { AccessibilityInfo, View } from 'react-native';

import {
  CURRENT_PASSWORD_LABEL,
  DETAILS_SAVED,
  EDIT_DETAILS_TITLE,
  EMAIL_CHANGE_PASSWORD_HINT,
  SAVE_CHANGES,
  phoneHint,
  unrecognisedPhoneNotice,
} from '../account/messages';
import { updateMe } from '../api/account';
import { commonErrorMessage, GENERIC_MESSAGE } from '../api/errorMessages';
import { ApiError } from '../api/errors';
import { MEMBERS_QUERY_KEY } from '../api/members';
import { ME_QUERY_KEY, useMe } from '../api/me';
import type { MeOut } from '../api/types';
import { DEFAULT_PHONE_COUNTRY, getPhoneCountry, splitPhone } from '../auth/phoneCountries';
import {
  makeEditDetailsSchema,
  toUpdateMeRequest,
  type EditDetailsFormValues,
} from '../auth/validation';
import AppText from '../components/AppText';
import CountryCodeSelect from '../components/CountryCodeSelect';
import ErrorBanner from '../components/ErrorBanner';
import FormScrollView from '../components/FormScrollView';
import PrimaryButton from '../components/PrimaryButton';
import TextField, { type TextFieldRef } from '../components/TextField';
import type { AppStackParamList } from '../navigation/types';
import { currentSession, isCurrentSession } from '../store/sessionGuard';
import { makeStyles } from '../theme/makeStyles';

type Props = NativeStackScreenProps<AppStackParamList, 'EditDetails'>;

const SERVER_FIELD_TO_FORM_FIELD: Record<string, keyof EditDetailsFormValues> = {
  name: 'name',
  email: 'email',
  phone: 'phoneNumber',
  current_password: 'currentPassword',
};

/** Edit my own name, email and phone. The password is asked for only when the email changes. */
export default function EditDetailsScreen({ navigation }: Props) {
  const me = useMe();
  // The Account page only offers Edit once `me` is loaded, so data is normally there.
  if (!me.data) return <View testID="screen-edit-details" />;
  return <EditDetailsForm me={me.data} goBack={() => navigation.goBack()} />;
}

function EditDetailsForm({ me, goBack }: { me: MeOut; goBack: () => void }) {
  const styles = useStyles();
  const queryClient = useQueryClient();
  const [banner, setBanner] = useState<string | null>(null);
  const emailRef = useRef<TextFieldRef>(null);
  const phoneRef = useRef<TextFieldRef>(null);
  const passwordRef = useRef<TextFieldRef>(null);
  const inFlight = useRef(false);

  const stored = me.user;
  const split = splitPhone(stored.phone);
  const unrecognisedPhone = stored.phone !== null && split === null;
  const schema = useMemo(() => makeEditDetailsSchema(stored.email), [stored.email]);

  const {
    control,
    handleSubmit,
    setError,
    setValue,
    trigger,
    formState: { errors, touchedFields, isSubmitted },
  } = useForm<EditDetailsFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: stored.name,
      email: stored.email,
      phoneCountry: split?.country ?? DEFAULT_PHONE_COUNTRY,
      phoneNumber: split?.digits ?? '',
      currentPassword: '',
    },
  });

  const typedEmail = useWatch({ control, name: 'email' });
  const emailChanged = typedEmail.trim().toLowerCase() !== stored.email.toLowerCase();
  useEffect(() => {
    if (!emailChanged) setValue('currentPassword', '');
  }, [emailChanged, setValue]);
  // The password never outlives the screen.
  useEffect(() => () => setValue('currentPassword', ''), [setValue]);

  const mutation = useMutation({
    mutationFn: (body: ReturnType<typeof toUpdateMeRequest>) => updateMe(body),
    onMutate: () => currentSession(),
    onSuccess: (response, _body, sentFrom) => {
      // A late answer from a server the user has since left is ignored.
      if (!isCurrentSession(sentFrom)) return;
      queryClient.setQueryData(ME_QUERY_KEY, response);
      void queryClient.invalidateQueries({ queryKey: MEMBERS_QUERY_KEY });
      setValue('currentPassword', '');
      AccessibilityInfo.announceForAccessibility(DETAILS_SAVED);
      goBack();
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        if (error.status === 401) return; // the global sign-out takes over
        if (error.status === 409 && error.code === 'email_taken') {
          setError('email', { message: error.message });
          return;
        }
        if (error.status === 403 && error.code === 'wrong_password') {
          setError('currentPassword', { message: error.message });
          return;
        }
        if (error.status === 422 && error.fields) {
          const unmapped: string[] = [];
          for (const [key, message] of Object.entries(error.fields)) {
            const field = SERVER_FIELD_TO_FORM_FIELD[key];
            if (field) setError(field, { message });
            else unmapped.push(message);
          }
          if (unmapped.length > 0 || Object.keys(error.fields).length === 0) {
            setBanner(unmapped[0] ?? error.message);
          }
          return;
        }
      }
      setBanner(commonErrorMessage(error) ?? GENERIC_MESSAGE);
    },
  });

  const phoneCountry = getPhoneCountry(useWatch({ control, name: 'phoneCountry' }));
  const submitting = mutation.isPending;

  const submit = async (values: EditDetailsFormValues) => {
    if (inFlight.current) return;
    setBanner(null);
    const body = toUpdateMeRequest(values, stored);
    if (Object.keys(body).length === 0) {
      goBack();
      return;
    }
    inFlight.current = true;
    try {
      await mutation.mutateAsync(body);
    } catch {
      // Shown by onError.
    } finally {
      inFlight.current = false;
    }
  };
  const onSubmit = () => handleSubmit(submit)();

  return (
    <FormScrollView testID="screen-edit-details" contentContainerStyle={styles.content}>
      <AppText variant="display" accessibilityRole="header" style={styles.title}>
        {EDIT_DETAILS_TITLE}
      </AppText>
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
      {unrecognisedPhone && stored.phone ? (
        <AppText
          variant="label"
          color="textSecondary"
          style={styles.notice}
          testID="unrecognised-phone-notice"
        >
          {unrecognisedPhoneNotice(stored.phone)}
        </AppText>
      ) : null}
      <Controller
        control={control}
        name="phoneNumber"
        render={({ field: { value, onChange, onBlur } }) => (
          <TextField
            label="Phone (optional)"
            hint={phoneHint(`${phoneCountry.digits} digits, without ${phoneCountry.dialCode}`)}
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
            returnKeyType={emailChanged ? 'next' : 'done'}
            submitBehavior={emailChanged ? 'submit' : undefined}
            onSubmitEditing={() => (emailChanged ? passwordRef.current?.focus() : void onSubmit())}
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
                      if (touchedFields.phoneNumber || isSubmitted) void trigger('phoneNumber');
                    }}
                  />
                )}
              />
            }
          />
        )}
      />
      {emailChanged ? (
        <Controller
          control={control}
          name="currentPassword"
          render={({ field: { value, onChange, onBlur } }) => (
            <TextField
              label={CURRENT_PASSWORD_LABEL}
              hint={EMAIL_CHANGE_PASSWORD_HINT}
              inputRef={passwordRef}
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              error={errors.currentPassword?.message}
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
      ) : null}

      <View style={styles.actions}>
        <PrimaryButton
          title={SAVE_CHANGES}
          testID="button-save-changes"
          onPress={() => void onSubmit()}
          loading={submitting}
        />
      </View>
    </FormScrollView>
  );
}

const useStyles = makeStyles((t) => ({
  content: { padding: t.space.screen, flexGrow: 1 },
  title: { marginBottom: t.space.lg },
  notice: { marginBottom: t.space.sm },
  actions: { gap: t.space.sm, marginTop: t.space.sm },
}));
