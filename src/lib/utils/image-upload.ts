export interface ValidatedAvatarImage {
  buffer: Buffer;
  ext: 'jpg' | 'png' | 'webp' | 'gif';
  contentType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
}

const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5MB

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function detectImageTypeFromMagicBytes(
  buf: Buffer
): { ext: ValidatedAvatarImage['ext']; contentType: ValidatedAvatarImage['contentType'] } | null {
  if (buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', contentType: 'image/jpeg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', contentType: 'image/png' };
  }

  // GIF: GIF87a or GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return { ext: 'gif', contentType: 'image/gif' };
  }

  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { ext: 'webp', contentType: 'image/webp' };
  }

  return null;
}

/**
 * Validates an uploaded avatar File by size, declared MIME type, and magic bytes.
 * Never trusts client-supplied filename extensions.
 */
export async function validateAvatarUpload(
  file: File
): Promise<{ ok: true; data: ValidatedAvatarImage } | { ok: false; error: string }> {
  if (file.size <= 0) {
    return { ok: false, error: 'Avatar file cannot be empty.' };
  }
  if (file.size > MAX_AVATAR_BYTES) {
    return { ok: false, error: 'Avatar image must be under 5MB.' };
  }
  if (file.type && !ALLOWED_MIME_TYPES.has(file.type)) {
    return { ok: false, error: 'Invalid image format. Allowed: JPG, PNG, WebP, GIF.' };
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const detected = detectImageTypeFromMagicBytes(buffer);
  if (!detected) {
    return { ok: false, error: 'Unsupported or corrupted image file.' };
  }

  if (file.type && file.type !== detected.contentType) {
    return { ok: false, error: 'Image file content does not match its declared type.' };
  }

  return {
    ok: true,
    data: {
      buffer,
      ext: detected.ext,
      contentType: detected.contentType,
    },
  };
}
