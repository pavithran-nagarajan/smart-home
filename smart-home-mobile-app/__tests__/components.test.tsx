import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import ComingSoonCard from '../src/components/ComingSoonCard';
import CountryCodeSelect from '../src/components/CountryCodeSelect';
import BottomSheet from '../src/components/BottomSheet';
import ErrorBanner from '../src/components/ErrorBanner';
import NavCard from '../src/components/NavCard';
import PrimaryButton from '../src/components/PrimaryButton';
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

describe('ComingSoonCard', () => {
  it('shows the title and caption with an accessibility label', async () => {
    await render(<ComingSoonCard title="Cameras" />);
    expect(screen.getByText('Cameras')).toBeOnTheScreen();
    expect(screen.getByText('Coming soon')).toBeOnTheScreen();
    expect(screen.getByLabelText('Cameras, coming soon')).toBeOnTheScreen();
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
    expect(screen.getByRole('button')).toHaveStyle({ backgroundColor: '#B3261E' });
    expect(screen.getByText('Delete')).toHaveStyle({ color: '#fff' });
  });

  it('dangerLink is red text on no fill', async () => {
    await render(<PrimaryButton title="Delete" variant="dangerLink" onPress={() => undefined} />);
    expect(screen.getByRole('button')).toHaveStyle({ backgroundColor: 'transparent' });
    expect(screen.getByText('Delete')).toHaveStyle({ color: '#B3261E' });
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

  it('info tone is polite and uses the calm colours', async () => {
    await render(<ErrorBanner message="You've been signed out." tone="info" />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent("You've been signed out.");
    expect(alert.props.accessibilityLiveRegion).toBe('polite');
    expect(alert).toHaveStyle({ color: '#1B3A63' });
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

  it('owner is blue on light blue and member is grey', async () => {
    await render(
      <>
        <RoleBadge kind="owner" />
        <RoleBadge kind="member" />
      </>,
    );
    expect(screen.getByText('Owner')).toHaveStyle({ color: '#1A5FD0' });
    expect(screen.getByText('Member')).toHaveStyle({ color: '#5F6B7A' });
  });
});

describe('NavCard', () => {
  it('is a button with a label and hint, and shows the caption', async () => {
    const onPress = jest.fn();
    await render(
      <NavCard
        title="Members"
        caption="Manage people and registration"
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

  it('is at least 44 dp tall', async () => {
    await render(<NavCard title="Account" caption="x" onPress={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Account' })).toHaveStyle({ minHeight: 64 });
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
