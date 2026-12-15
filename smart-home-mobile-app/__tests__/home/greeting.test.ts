import { firstName, greetingFor } from '../../src/home/greeting';

const at = (hour: number, minute: number) => new Date(2026, 11, 15, hour, minute, 0);

describe('greetingFor (design 003, Q6)', () => {
  it.each([
    [4, 59, 'Good evening'],
    [5, 0, 'Good morning'],
    [11, 59, 'Good morning'],
    [12, 0, 'Good afternoon'],
    [16, 59, 'Good afternoon'],
    [17, 0, 'Good evening'],
    [23, 59, 'Good evening'],
    [0, 0, 'Good evening'],
  ])('%i:%i gives %s', (hour, minute, expected) => {
    expect(greetingFor(at(hour, minute))).toBe(expected);
  });
});

describe('firstName', () => {
  it('takes the first word', () => {
    expect(firstName('Asha Rao')).toBe('Asha');
    expect(firstName('  Asha   Rao  ')).toBe('Asha');
    expect(firstName('Madonna')).toBe('Madonna');
  });

  it('gives an empty string for an empty name', () => {
    expect(firstName('   ')).toBe('');
  });
});
