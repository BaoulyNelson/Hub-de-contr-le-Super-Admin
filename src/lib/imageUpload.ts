const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_FILE_BYTES = 500 * 1024; // 500 Ko

export function readSafeImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      reject(new Error('Format non pris en charge. Utilisez PNG, JPEG ou WebP.'));
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      reject(new Error('Le fichier dépasse la limite de 500 Ko.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
        resolve(reader.result);
      } else {
        reject(new Error('Impossible de lire le fichier image.'));
      }
    };
    reader.onerror = () => reject(new Error('Erreur lors de la lecture de l’image.'));
    reader.readAsDataURL(file);
  });
}
