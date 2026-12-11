export type PasswordRuleCheck = {
  id: 'length' | 'upper' | 'lower' | 'digit' | 'special';
  label: string;
  passed: boolean;
};

export type PasswordStrengthResult = {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Très faible' | 'Faible' | 'Moyen' | 'Fort' | 'Excellent';
  valid: boolean;
  checks: PasswordRuleCheck[];
  errorMessage: string | null;
};

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;

export function evaluatePasswordStrength(
  password: string,
  email?: string | null,
): PasswordStrengthResult {
  const checks: PasswordRuleCheck[] = [
    {
      id: 'length',
      label: `Au moins ${MIN_PASSWORD_LENGTH} caractères`,
      passed: password.length >= MIN_PASSWORD_LENGTH,
    },
    {
      id: 'upper',
      label: 'Au moins une lettre majuscule (A-Z)',
      passed: /[A-Z]/.test(password),
    },
    {
      id: 'lower',
      label: 'Au moins une lettre minuscule (a-z)',
      passed: /[a-z]/.test(password),
    },
    {
      id: 'digit',
      label: 'Au moins un chiffre (0-9)',
      passed: /[0-9]/.test(password),
    },
    {
      id: 'special',
      label: 'Au moins un caractère spécial (!@#$%…)',
      passed: /[^A-Za-z0-9\s]/.test(password),
    },
  ];

  const passedCount = checks.filter((c) => c.passed).length;

  let containsEmailPrefix = false;
  if (email) {
    const prefix = email.split('@')[0]?.trim().toLowerCase() ?? '';
    if (prefix.length >= 3 && password.toLowerCase().includes(prefix)) {
      containsEmailPrefix = true;
    }
  }

  let errorMessage: string | null = null;
  if (password.length > MAX_PASSWORD_LENGTH) {
    errorMessage = `Le mot de passe ne doit pas dépasser ${MAX_PASSWORD_LENGTH} caractères.`;
  } else if (containsEmailPrefix) {
    errorMessage = 'Le mot de passe ne doit pas contenir votre identifiant e-mail.';
  } else {
    const failed = checks.find((c) => !c.passed);
    if (failed) {
      errorMessage = `Critère manquant : ${failed.label.toLowerCase()}.`;
    }
  }

  const valid = passedCount === checks.length && !containsEmailPrefix && password.length <= MAX_PASSWORD_LENGTH;

  let score: 0 | 1 | 2 | 3 | 4 = 0;
  if (password.length === 0) {
    score = 0;
  } else if (passedCount <= 2) {
    score = 1;
  } else if (passedCount <= 4 || containsEmailPrefix) {
    score = 2;
  } else if (password.length >= 14) {
    score = 4;
  } else {
    score = 3;
  }

  const labelMap: Record<0 | 1 | 2 | 3 | 4, PasswordStrengthResult['label']> = {
    0: 'Très faible',
    1: 'Faible',
    2: 'Moyen',
    3: 'Fort',
    4: 'Excellent',
  };

  return {
    score,
    label: labelMap[score],
    valid,
    checks,
    errorMessage,
  };
}

const UPPER_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER_CHARS = 'abcdefghijkmnopqrstuvwxyz';
const DIGIT_CHARS = '23456789';
const SPECIAL_CHARS = '!@#$%&*-_=+?';
const ALL_CHARS = UPPER_CHARS + LOWER_CHARS + DIGIT_CHARS + SPECIAL_CHARS;

function randomIndex(max: number): number {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / max) * max;
  let val: number;
  do {
    globalThis.crypto.getRandomValues(buf);
    val = buf[0];
  } while (val >= limit);
  return val % max;
}

export function generateStrongPassword(length: number = 16): string {
  const safeLen = Math.max(12, Math.min(32, length));
  const chars: string[] = [
    UPPER_CHARS[randomIndex(UPPER_CHARS.length)],
    LOWER_CHARS[randomIndex(LOWER_CHARS.length)],
    DIGIT_CHARS[randomIndex(DIGIT_CHARS.length)],
    SPECIAL_CHARS[randomIndex(SPECIAL_CHARS.length)],
  ];

  while (chars.length < safeLen) {
    chars.push(ALL_CHARS[randomIndex(ALL_CHARS.length)]);
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}
