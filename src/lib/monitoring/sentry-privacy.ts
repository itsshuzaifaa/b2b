import type { Event } from '@sentry/nextjs';

function scrubText(value: string): string {
  return value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token]')
    .replace(/https?:\/\/[^\s]+/gi, '[url]')
    .slice(0, 500);
}

// Keep timing and status information without sending request data in spans.
export function scrubSentrySpan<T extends { name: string; attributes: Record<string, unknown> }>(span: T): T {
  span.name = scrubText(span.name.split('?')[0])
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]');
  const allowed = new Set(['sentry.op', 'sentry.origin', 'sentry.sample_rate', 'http.request.method', 'http.response.status_code', 'http.status_code', 'db.system']);
  for (const key of Object.keys(span.attributes)) {
    if (!allowed.has(key)) delete span.attributes[key];
  }
  return span;
}

// Keep diagnostic stacks, while excluding request bodies, credentials and user data.
export function scrubSentryEvent<T extends Event>(event: T): T {
  delete event.user;
  delete event.request;
  delete event.extra;
  delete event.breadcrumbs;
  if (event.message) event.message = scrubText(event.message);
  if (event.transaction) event.transaction = scrubText(event.transaction.split('?')[0]);
  if (event.exception?.values) {
    event.exception.values = event.exception.values.map((exception) => ({
      ...exception,
      value: exception.value ? scrubText(exception.value) : exception.value,
      stacktrace: exception.stacktrace && {
        ...exception.stacktrace,
        frames: exception.stacktrace.frames?.map((frame) => {
          const clean = { ...frame };
          delete clean.vars;
          return clean;
        }),
      },
    }));
  }
  return event;
}
