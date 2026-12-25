import * as Sentry from '@sentry/nextjs';
import { scrubSentryEvent, scrubSentrySpan } from './lib/monitoring/sentry-privacy';

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  enabled: Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN),
  tracesSampleRate: process.env.NODE_ENV === 'development' ? 1 : 0.1,
  dataCollection: {
    userInfo: false, cookies: false, httpHeaders: false, httpBodies: [],
    urlQueryParams: false, databaseQueryData: false, stackFrameVariables: false,
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false }, mcp: { inputs: false, outputs: false },
    queues: false,
  },
  beforeSend: scrubSentryEvent,
  beforeSendSpan: scrubSentrySpan,
  beforeBreadcrumb: () => null,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
