export function normalizeIndianMobile(value) {
  const input = String(value || '').trim();
  if (!/^\+?[\d\s()-]+$/.test(input)) {
    const error = new Error('Enter a valid Indian mobile number.');
    error.statusCode = 400;
    throw error;
  }

  let digits = input.replace(/\D/g, '');
  if (digits.startsWith('0091')) digits = digits.slice(4);
  else if (digits.startsWith('91') && digits.length === 12) digits = digits.slice(2);

  if (!/^[6-9]\d{9}$/.test(digits)) {
    const error = new Error('Enter a valid 10-digit Indian mobile number.');
    error.statusCode = 400;
    throw error;
  }

  return `+91${digits}`;
}
