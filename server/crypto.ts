import crypto from 'node:crypto';

export type EncryptedSecret = {
  iv: string;
  authTag: string;
  ciphertext: string;
};

function parseKeyMaterial(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const b64 = Buffer.from(trimmed, 'base64');
  if (b64.length === 32) {
    return b64;
  }
  throw new Error(
    'HUB_ENCRYPTION_KEY invalide : fournissez exactement 64 caractères hexadécimaux (32 octets) ou une chaîne base64 de 32 octets.',
  );
}

export function isEncryptionKeyConfigured(): boolean {
  const raw = process.env.HUB_ENCRYPTION_KEY;
  if (!raw || !raw.trim()) return false;
  try {
    parseKeyMaterial(raw);
    return true;
  } catch {
    return false;
  }
}

export function assertEncryptionKey(): Buffer {
  const raw = process.env.HUB_ENCRYPTION_KEY;
  if (!raw || !raw.trim()) {
    throw new Error(
      'HUB_ENCRYPTION_KEY est manquante dans les variables d’environnement. Aucune valeur par défaut n’est autorisée.',
    );
  }
  return parseKeyMaterial(raw);
}

export function encryptToken(plaintext: string): EncryptedSecret {
  const key = assertEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

export function decryptToken(secret: EncryptedSecret): string {
  const key = assertEncryptionKey();
  const iv = Buffer.from(secret.iv, 'base64');
  const authTag = Buffer.from(secret.authTag, 'base64');
  const ciphertext = Buffer.from(secret.ciphertext, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function extractTokenLast4(token: string): string {
  const trimmed = token.trim();
  if (trimmed.length <= 4) {
    return '••••';
  }
  return trimmed.slice(-4);
}
