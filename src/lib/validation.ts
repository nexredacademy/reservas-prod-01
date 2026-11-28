const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;
const SAFE_LOCAL_ASSET_RE = /^\/src\/assets\/images\/[a-zA-Z0-9._-]+$/;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value.trim());
}

export function isValidDateString(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

export function isValidTimeString(value: unknown): value is string {
  return typeof value === 'string' && TIME_RE.test(value);
}

export function isValidEmail(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length <= 180 && EMAIL_RE.test(value.trim());
}

export function isValidImageInput(value: unknown, allowEmpty = false): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (allowEmpty && trimmed === '') return true;
  if (trimmed.length > 3_200_000) return false;
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) return true;
  if (SAFE_LOCAL_ASSET_RE.test(trimmed)) return true;
  return false;
}

export function sanitizeText(value: unknown, maxLength = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

export function stripHeaderNewlines(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Teléfono boliviano: celular (6/7) o fijo (2/3/4), 8 dígitos, con o sin +591. */
export function isValidBoPhone(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  let digits = value.replace(/[\s().-]/g, '');
  if (digits.startsWith('+591')) digits = digits.slice(4);
  else if (digits.startsWith('00591')) digits = digits.slice(5);
  return /^[2-467]\d{7}$/.test(digits);
}
