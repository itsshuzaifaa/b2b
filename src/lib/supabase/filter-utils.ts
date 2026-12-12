const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Validates that a string is a well-formed RFC 4122 UUID.
 */
export function isValidUuid(value?: string | null): value is string {
  return Boolean(value && UUID_REGEX.test(value.trim()));
}

/**
 * Escapes and double-quotes a string value for safe use inside PostgREST `.or()` filters,
 * preventing commas, parentheses, or dots from breaking out of the filter expression.
 */
export function quotePostgrestValue(value: string): string {
  const clean = value.replace(/[\r\n\0]/g, '').trim();
  const escaped = clean.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${escaped}"`;
}
