import * as Sentry from '@sentry/nextjs';

// Report a fixed operation name instead of upstream errors that may contain data.
export function reportServiceFailure(operation: string) {
  Sentry.logger.error('Service failure', { operation });
  Sentry.captureMessage(`Service failure: ${operation}`, {
    level: 'error',
    tags: { operation },
  });
}
