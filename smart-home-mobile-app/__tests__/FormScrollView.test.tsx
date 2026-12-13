import { HeaderHeightContext } from '@react-navigation/elements';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import FormScrollView from '../src/components/FormScrollView';
import TextField from '../src/components/TextField';

async function renderForm(onFocus = jest.fn()) {
  await render(
    <HeaderHeightContext.Provider value={64}>
      <FormScrollView>
        <TextField label="Email" onFocus={onFocus} />
      </FormScrollView>
    </HeaderHeightContext.Provider>,
  );
  return onFocus;
}

describe('FormScrollView', () => {
  afterEach(() => jest.useRealTimers());

  it("keeps a field's own onFocus handler when it is inside the form", async () => {
    jest.useFakeTimers();
    const onFocus = await renderForm();
    await fireEvent(screen.getByLabelText('Email'), 'focus');
    expect(onFocus).toHaveBeenCalledTimes(1);
    // The deferred scroll must not throw when nothing is measurable (as in tests).
    await act(async () => {
      jest.runOnlyPendingTimers();
    });
  });

  it('lets TextField work outside a form', async () => {
    const onFocus = jest.fn();
    await render(<TextField label="Name" onFocus={onFocus} />);
    await fireEvent(screen.getByLabelText('Name'), 'focus');
    expect(onFocus).toHaveBeenCalledTimes(1);
  });
});
