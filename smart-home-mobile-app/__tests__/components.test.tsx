import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import ComingSoonCard from '../src/components/ComingSoonCard';
import CountryCodeSelect from '../src/components/CountryCodeSelect';
import ErrorBanner from '../src/components/ErrorBanner';
import PrimaryButton from '../src/components/PrimaryButton';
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
