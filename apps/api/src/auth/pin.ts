export function isFourDigitPin(value: string | undefined): value is string {
  return typeof value === 'string' && /^\d{4}$/.test(value);
}
