import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import CountryCodeSelect from '../src/components/CountryCodeSelect';
import BottomSheet from '../src/components/BottomSheet';
import ErrorBanner from '../src/components/ErrorBanner';
import ListRow from '../src/components/ListRow';
import NavCard from '../src/components/NavCard';
import PrimaryButton from '../src/components/PrimaryButton';
import SecondaryButton from '../src/components/SecondaryButton';
import { ICON_GLYPHS } from '../src/theme/iconGlyphs';
import { DARK_THEME, LIGHT_THEME } from '../src/theme/theme';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import RoleBadge from '../src/components/RoleBadge';
import TextField from '../src/components/TextField';

describe('TextField', () => {
  it('has a visible label and an accessibility label', async () => {
    await render(<TextField label="Email" value="" onChangeText={() => undefined} />);
    expect(screen.getByText('Email')).toBeOnTheScreen();
    expect(screen.getByLabelText('Email')).toBeOnTheScreen();
  });

  it('shows the error as an alert and exposes it as the hint', async () => {
    await render(<TextField label="Email" error="Enter a valid email address." />);
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid email address.');
    expect(screen.getByLabelText('Email').props.accessibilityHint).toBe(
      'Enter a valid email address.',
    );
  });

  it('shows the hint when there is no error', async () => {
    await render(<TextField label="Phone" hint="+91..." />);
    expect(screen.getByText('+91...')).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('toggles password visibility', async () => {
    await render(<TextField label="Password" secureTextEntry />);
    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(true);
    await fireEvent.press(screen.getByLabelText('Show Password'));
    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(false);
    expect(screen.getByLabelText('Hide Password')).toBeOnTheScreen();
  });

  it('has no toggle for a normal field', async () => {
    await render(<TextField label="Name" />);
    expect(screen.queryByLabelText('Show Name')).toBeNull();
  });

  it('can be disabled', async () => {
    await render(<TextField label="Name" editable={false} />);
    expect(screen.getByLabelText('Name').props.editable).toBe(false);
  });

  it('renders the leading node inside the row, before the input', async () => {
    await render(<TextField label="Phone" leading={<Text>LEAD</Text>} />);
    expect(screen.getByText('LEAD')).toBeOnTheScreen();
    expect(screen.getByLabelText('Phone')).toBeOnTheScreen();
    const row = screen.getByLabelText('Phone').parent;
    const kids = row?.children ?? [];
    const leadIndex = kids.findIndex((c) => typeof c !== 'string' && c.props?.children === 'LEAD');
    const inputIndex = kids.findIndex(
      (c) => typeof c !== 'string' && c === screen.getByLabelText('Phone'),
    );
    expect(leadIndex).toBeGreaterThanOrEqual(0);
    expect(leadIndex).toBeLessThan(inputIndex);
  });
});

describe('CountryCodeSelect', () => {
  const button = () => screen.getByRole('button', { name: 'Country code, India +91' });

  it('shows the selected country when closed, with button accessibility props', async () => {
    await render(<CountryCodeSelect value="IN" onChange={() => undefined} />);
    expect(screen.getByText('India (+91)')).toBeOnTheScreen();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(button().props.accessibilityHint).toBe('Opens the list of country codes');
    expect(button().props.accessibilityState).toMatchObject({ disabled: false, expanded: false });
  });

  it('opens a modal with India then Singapore and the selected row checked', async () => {
    await render(<CountryCodeSelect value="IN" onChange={() => undefined} />);
    await fireEvent.press(button());
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(radios[0].props.accessibilityLabel).toBe('India +91');
    expect(radios[1].props.accessibilityLabel).toBe('Singapore +65');
    expect(radios[0].props.accessibilityState).toMatchObject({ checked: true });
    expect(radios[1].props.accessibilityState).toMatchObject({ checked: false });
    expect(button().props.accessibilityState).toMatchObject({ expanded: true });
  });

  it('calls onChange with the chosen country and closes', async () => {
    const onChange = jest.fn();
    await render(<CountryCodeSelect value="IN" onChange={onChange} />);
    await fireEvent.press(button());
    await fireEvent.press(screen.getByRole('radio', { name: 'Singapore +65' }));
    expect(onChange).toHaveBeenCalledWith('SG');
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('closes from the backdrop without changing the value', async () => {
    const onChange = jest.fn();
    await render(<CountryCodeSelect value="IN" onChange={onChange} />);
    await fireEvent.press(button());
    await fireEvent.press(screen.getByTestId('country-code-backdrop'));
    expect(screen.queryByRole('radio')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('closes on the Android back button without changing the value', async () => {
    const onChange = jest.fn();
    await render(<CountryCodeSelect value="IN" onChange={onChange} />);
    await fireEvent.press(button());
    await fireEvent(screen.getByTestId('country-code-modal'), 'requestClose');
    expect(screen.queryByRole('radio')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not open when disabled', async () => {
    await render(<CountryCodeSelect value="IN" onChange={() => undefined} disabled />);
    await fireEvent.press(button());
    expect(screen.queryByRole('radio')).toBeNull();
    expect(button().props.accessibilityState).toMatchObject({ disabled: true, expanded: false });
  });

  it('reflects another selected value in the label and text', async () => {
    await render(<CountryCodeSelect value="SG" onChange={() => undefined} />);
    expect(screen.getByText('Singapore (+65)')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Country code, Singapore +65' })).toBeOnTheScreen();
  });
});

describe('PrimaryButton', () => {
  it('calls onPress', async () => {
    const onPress = jest.fn();
    await render(<PrimaryButton title="Sign in" onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('ignores presses while loading and reports busy', async () => {
    const onPress = jest.fn();
    await render(<PrimaryButton title="Sign in" onPress={onPress} loading />);
    const button = screen.getByRole('button', { name: 'Sign in' });
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
    expect(button.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
  });

  it('ignores presses when disabled', async () => {
    const onPress = jest.fn();
    await render(<PrimaryButton title="Go" onPress={onPress} disabled />);
    await fireEvent.press(screen.getByRole('button', { name: 'Go' }));
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('ErrorBanner', () => {
  it('announces the message as an alert', async () => {
    await render(<ErrorBanner message="Email or password is incorrect" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Email or password is incorrect');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('renders a Retry action', async () => {
    const onAction = jest.fn();
    await render(<ErrorBanner message="Offline" actionLabel="Retry" onAction={onAction} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });
});

describe('ListRow (replaces ComingSoonCard)', () => {
  it('shows the title and a Soon pill with an accessibility label', async () => {
    await render(
      <ListRow
        title="Cameras"
        subtitle="Live view and recordings"
        trailing="soon"
        icon="videocam"
      />,
    );
    expect(screen.getByText('Cameras')).toBeOnTheScreen();
    expect(screen.getByText('Soon')).toBeOnTheScreen();
    expect(
      screen.getByLabelText('Cameras, Live view and recordings, coming soon'),
    ).toBeOnTheScreen();
  });
});

describe('PrimaryButton danger variants', () => {
  it.each(['danger', 'dangerLink'] as const)(
    '%s is a button with its label and derived testID',
    async (variant) => {
      const onPress = jest.fn();
      await render(<PrimaryButton title="Delete my account" variant={variant} onPress={onPress} />);
      const button = screen.getByRole('button', { name: 'Delete my account' });
      expect(button.props.testID).toBe('button-delete-my-account');
      await fireEvent.press(button);
      expect(onPress).toHaveBeenCalledTimes(1);
    },
  );

  it('danger is a red filled button with white text', async () => {
    await render(<PrimaryButton title="Delete" variant="danger" onPress={() => undefined} />);
    expect(screen.getByRole('button')).toHaveStyle({
      backgroundColor: DARK_THEME.colors.alertFill,
    });
    expect(screen.getByText('Delete')).toHaveStyle({ color: DARK_THEME.colors.onAlertFill });
  });

  it('dangerLink is red text on no fill', async () => {
    await render(<PrimaryButton title="Delete" variant="dangerLink" onPress={() => undefined} />);
    expect(screen.getByRole('button')).toHaveStyle({ backgroundColor: 'transparent' });
    expect(screen.getByText('Delete')).toHaveStyle({ color: DARK_THEME.colors.alertText });
  });

  it('keeps a 48 dp touch target and honours a custom testID and label', async () => {
    await render(
      <PrimaryButton
        title="Delete account"
        variant="dangerLink"
        onPress={() => undefined}
        testID="button-delete-account-u1"
        accessibilityLabel="Delete Ravi's account"
      />,
    );
    const button = screen.getByLabelText("Delete Ravi's account");
    expect(button.props.testID).toBe('button-delete-account-u1');
    expect(button).toHaveStyle({ minHeight: 48 });
  });

  it('danger ignores presses while loading', async () => {
    const onPress = jest.fn();
    await render(<PrimaryButton title="Delete" variant="danger" onPress={onPress} loading />);
    await fireEvent.press(screen.getByRole('button'));
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('ErrorBanner tone', () => {
  it('defaults to the assertive error tone', async () => {
    await render(<ErrorBanner message="Oops" />);
    expect(screen.getByRole('alert').props.accessibilityLiveRegion).toBe('assertive');
  });

  it('info tone is polite and uses the primary container', async () => {
    await render(<ErrorBanner message="You've been signed out." tone="info" />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent("You've been signed out.");
    expect(alert.props.accessibilityLiveRegion).toBe('polite');
    expect(alert.parent?.parent).toHaveStyle({
      backgroundColor: DARK_THEME.colors.primaryContainer,
    });
  });
});

describe('RoleBadge', () => {
  it.each([
    ['owner', 'Owner'],
    ['member', 'Member'],
    ['you', 'You'],
  ] as const)('%s shows %s', async (kind, text) => {
    await render(<RoleBadge kind={kind} testID={`badge-${kind}`} />);
    expect(screen.getByText(text)).toBeOnTheScreen();
    expect(screen.getByTestId(`badge-${kind}`)).toBeOnTheScreen();
  });

  it('owner uses primaryText on primaryContainer and member uses textSecondary', async () => {
    await render(
      <>
        <RoleBadge kind="owner" />
        <RoleBadge kind="member" />
      </>,
    );
    expect(screen.getByText('Owner')).toHaveStyle({ color: DARK_THEME.colors.primaryText });
    expect(screen.getByText('Member')).toHaveStyle({ color: DARK_THEME.colors.textSecondary });
    expect(screen.getByText('Owner').parent).toHaveStyle({
      backgroundColor: DARK_THEME.colors.primaryContainer,
    });
  });
});

describe('NavCard', () => {
  it('is a button with a label and hint, and shows the caption', async () => {
    const onPress = jest.fn();
    await render(
      <NavCard
        title="Members"
        caption="Manage people and registration"
        icon="group"
        accessibilityHint="Opens the list of people in this home"
        onPress={onPress}
        testID="card-members"
      />,
    );
    const card = screen.getByRole('button', { name: 'Members' });
    expect(card.props.testID).toBe('card-members');
    expect(card.props.accessibilityHint).toBe('Opens the list of people in this home');
    expect(screen.getByText('Manage people and registration')).toBeOnTheScreen();
    await fireEvent.press(card);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is at least 132 dp tall and shares the row (flex 1)', async () => {
    await render(<NavCard title="Account" caption="x" icon="person" onPress={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Account' })).toHaveStyle({
      minHeight: 132,
      flex: 1,
    });
  });

  it('renders its icon and a chevron', async () => {
    await render(<NavCard title="Account" caption="x" icon="person" onPress={() => undefined} />);
    expect(screen.getByText(String.fromCodePoint(ICON_GLYPHS.person))).toBeOnTheScreen();
    expect(screen.getByText(String.fromCodePoint(ICON_GLYPHS.chevron_right))).toBeOnTheScreen();
  });
});

describe('BottomSheet', () => {
  it('shows the title and children when visible and nothing when hidden', async () => {
    const { rerender } = await render(
      <BottomSheet visible title="Delete your account?" onClose={() => undefined}>
        <Text>Body</Text>
      </BottomSheet>,
    );
    expect(screen.getByText('Delete your account?')).toBeOnTheScreen();
    expect(screen.getByText('Body')).toBeOnTheScreen();
    await rerender(
      <BottomSheet visible={false} title="Delete your account?" onClose={() => undefined}>
        <Text>Body</Text>
      </BottomSheet>,
    );
    expect(screen.queryByText('Body')).toBeNull();
  });

  it('closes on the backdrop and on Back', async () => {
    const onClose = jest.fn();
    await render(
      <BottomSheet visible title="T" onClose={onClose}>
        <Text>Body</Text>
      </BottomSheet>,
    );
    await fireEvent.press(screen.getByTestId('sheet-backdrop', { includeHiddenElements: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
    // Android Back reaches the Modal as onRequestClose.
    await act(async () => screen.root?.props.onRequestClose());
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('does not close while busy', async () => {
    const onClose = jest.fn();
    await render(
      <BottomSheet visible busy title="T" onClose={onClose}>
        <Text>Body</Text>
      </BottomSheet>,
    );
    await act(async () => screen.root?.props.onRequestClose());
    await fireEvent.press(screen.getByTestId('sheet-backdrop', { includeHiddenElements: true }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('is modal for accessibility', async () => {
    await render(
      <BottomSheet visible title="T" onClose={() => undefined}>
        <Text>Body</Text>
      </BottomSheet>,
    );
    expect(screen.getByText('T').parent?.parent?.parent?.props.accessibilityViewIsModal).toBe(true);
  });
});

describe('SecondaryButton', () => {
  it('derives its testID from the title and calls onPress', async () => {
    const onPress = jest.fn();
    await render(<SecondaryButton title="Create an account" onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Create an account' });
    expect(button.props.testID).toBe('button-create-an-account');
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is outlined with outlineStrong and has primaryText', async () => {
    await render(<SecondaryButton title="Back" onPress={() => undefined} />);
    expect(screen.getByRole('button')).toHaveStyle({
      backgroundColor: 'transparent',
      borderColor: DARK_THEME.colors.outlineStrong,
      borderWidth: 1,
      minHeight: 48,
    });
    expect(screen.getByText('Back')).toHaveStyle({ color: DARK_THEME.colors.primaryText });
  });

  it('ignores presses while loading or disabled and honours a custom testID and label', async () => {
    const onPress = jest.fn();
    await render(
      <SecondaryButton
        title="Back"
        onPress={onPress}
        loading
        testID="custom"
        accessibilityLabel="Go back"
      />,
    );
    await fireEvent.press(screen.getByLabelText('Go back'));
    expect(onPress).not.toHaveBeenCalled();
    expect(screen.getByTestId('custom').props.accessibilityState).toMatchObject({ busy: true });
  });
});

describe('PrimaryButton design', () => {
  it.each([
    ['dark', DARK_THEME],
    ['light', LIGHT_THEME],
  ] as const)('primary uses primaryFill and onPrimaryFill (%s)', async (scheme, theme) => {
    await render(
      <ThemeProvider scheme={scheme}>
        <PrimaryButton title="Sign in" onPress={() => undefined} />
      </ThemeProvider>,
    );
    expect(screen.getByRole('button')).toHaveStyle({
      backgroundColor: theme.colors.primaryFill,
      minHeight: 48,
      alignSelf: 'stretch',
    });
    expect(screen.getByText('Sign in')).toHaveStyle({ color: theme.colors.onPrimaryFill });
  });

  it('link is a text-only primaryText button that does not stretch', async () => {
    await render(<PrimaryButton title="Retry" variant="link" onPress={() => undefined} />);
    expect(screen.getByRole('button')).toHaveStyle({
      backgroundColor: 'transparent',
      alignSelf: 'flex-start',
      minHeight: 48,
      minWidth: 48,
    });
    expect(screen.getByText('Retry')).toHaveStyle({ color: DARK_THEME.colors.primaryText });
  });

  it('dims when disabled', async () => {
    await render(<PrimaryButton title="Go" onPress={() => undefined} disabled />);
    expect(screen.getByRole('button')).toHaveStyle({ opacity: 0.5 });
  });
});

describe('TextField design', () => {
  const row = () => screen.getByLabelText('Email').parent;

  it('has the outlineStrong border at rest, the primary focus border on focus, and back on blur', async () => {
    const onBlur = jest.fn();
    await render(<TextField label="Email" onBlur={onBlur} />);
    expect(row()).toHaveStyle({ borderColor: DARK_THEME.colors.outlineStrong, borderWidth: 1 });
    await fireEvent(screen.getByLabelText('Email'), 'focus');
    expect(row()).toHaveStyle({ borderColor: DARK_THEME.colors.primary, borderWidth: 2 });
    await fireEvent(screen.getByLabelText('Email'), 'blur');
    expect(row()).toHaveStyle({ borderColor: DARK_THEME.colors.outlineStrong });
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it('shows the error border in alertText even when focused', async () => {
    await render(<TextField label="Email" error="Bad" />);
    await fireEvent(screen.getByLabelText('Email'), 'focus');
    expect(row()).toHaveStyle({ borderColor: DARK_THEME.colors.alertText, borderWidth: 2 });
    expect(screen.getByText('Bad')).toHaveStyle({ color: DARK_THEME.colors.alertText });
  });

  it('draws the hint in textSecondary and the placeholder in textSecondary', async () => {
    await render(<TextField label="Phone" hint="+91..." placeholder="Number" />);
    expect(screen.getByText('+91...')).toHaveStyle({ color: DARK_THEME.colors.textSecondary });
    expect(screen.getByLabelText('Phone').props.placeholderTextColor).toBe(
      DARK_THEME.colors.textSecondary,
    );
    expect(screen.getByLabelText('Phone').props.maxFontSizeMultiplier).toBe(1.5);
  });

  it('keeps the show/hide button 48 x 48 with the same labels', async () => {
    await render(<TextField label="Password" secureTextEntry />);
    expect(screen.getByLabelText('Show Password')).toHaveStyle({ width: 48, height: 48 });
    await fireEvent.press(screen.getByLabelText('Show Password'));
    expect(screen.getByLabelText('Hide Password')).toHaveStyle({ width: 48, height: 48 });
  });
});

describe('ErrorBanner design', () => {
  it('error tone sits on alertContainer', async () => {
    await render(<ErrorBanner message="Oops" />);
    expect(screen.getByRole('alert').parent?.parent).toHaveStyle({
      backgroundColor: DARK_THEME.colors.alertContainer,
    });
    expect(screen.getByRole('alert')).toHaveStyle({ color: DARK_THEME.colors.textPrimary });
  });

  it('draws the action as a link button with a derived testID', async () => {
    await render(<ErrorBanner message="Offline" actionLabel="Retry" onAction={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Retry' }).props.testID).toBe('button-retry');
  });
});

describe('CountryCodeSelect design', () => {
  it('marks the selected row with primaryContainer and a check', async () => {
    await render(<CountryCodeSelect value="IN" onChange={() => undefined} />);
    await fireEvent.press(screen.getByRole('button', { name: /Country code/ }));
    const selected = screen.getByRole('radio', { checked: true });
    expect(selected).toHaveStyle({ backgroundColor: DARK_THEME.colors.primaryContainer });
    expect(selected).toHaveStyle({ minHeight: 48 });
  });
});
