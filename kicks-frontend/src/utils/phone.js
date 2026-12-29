export function normalizeIndianMobile(value) {
  const input = String(value || '').trim();
  if (!/^\+?[\d\s()-]+$/.test(input)) throw new Error('Enter a valid Indian mobile number.');

  let digits = input.replace(/\D/g, '');
  if (digits.startsWith('0091')) digits = digits.slice(4);
  else if (digits.startsWith('91') && digits.length === 12) digits = digits.slice(2);
  if (!/^[6-9]\d{9}$/.test(digits)) throw new Error('Enter a valid Indian mobile number.');

  return `+91${digits}`;
}

export function isValidIndianMobile(value) {
  try {
    normalizeIndianMobile(value);
    return true;
  } catch {
    return false;
  }
}
