/**
 * Shared validation & normalization for Standee QR Lead Popup.
 * Accepts 10-digit Indian mobile starting with 6-9, with optional +91 / 91 / 0 prefix.
 */

export function normalizeIndianMobileInput(raw: string): {
  valid: boolean;
  digits10: string | null;
  fullPlus91: string | null;
  error?: string;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { valid: false, digits10: null, fullPlus91: null, error: 'Mobile number dalna zaroori hai.' };
  }

  // Reject if letters are present
  if (/[a-zA-Z]/.test(trimmed)) {
    return { valid: false, digits10: null, fullPlus91: null, error: 'Sirf numbers daalein (letters allowed nahi hain).' };
  }

  let digits = trimmed.replace(/\D/g, '');
  if (digits.startsWith('91') && digits.length === 12) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }

  if (digits.length !== 10 || !/^[6-9]\d{9}$/.test(digits)) {
    return {
      valid: false,
      digits10: null,
      fullPlus91: null,
      error: 'Sahi 10-digit mobile number daalein (6, 7, 8 ya 9 se shuru).',
    };
  }

  return {
    valid: true,
    digits10: digits,
    fullPlus91: `+91${digits}`,
  };
}

export function validateLeadName(raw: string): { valid: boolean; name: string; error?: string } {
  const name = String(raw || '').trim();
  if (name.length < 2) {
    return { valid: false, name, error: 'Naam kam se kam 2 letters ka hona chahiye.' };
  }
  return { valid: true, name };
}
