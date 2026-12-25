import assert from 'node:assert/strict';
import test from 'node:test';
import type { Event } from '@sentry/nextjs';
import { scrubSentryEvent, scrubSentrySpan } from '../src/lib/monitoring/sentry-privacy.ts';

test('monitoring removes user and request data and redacts common secrets', () => {
  const event: Event = {
    user: { email: 'buyer@example.com' },
    request: { data: 'private message', headers: { authorization: 'Bearer secret' } },
    extra: { message: 'private message' },
    breadcrumbs: [{ message: 'private message' }],
    message: 'Failure for buyer@example.com Bearer secret at https://example.com/?token=secret',
    transaction: '/login?token=secret',
    exception: { values: [{
      value: 'Invalid token eyJabc.def.ghi',
      stacktrace: { frames: [{ filename: 'app.js', vars: { password: 'secret' } }] },
    }] },
  };
  const cleaned = scrubSentryEvent(event);
  assert.equal(cleaned.user, undefined);
  assert.equal(cleaned.request, undefined);
  assert.equal(cleaned.extra, undefined);
  assert.equal(cleaned.breadcrumbs, undefined);
  assert.equal(cleaned.message, 'Failure for [email] Bearer [redacted] at [url]');
  assert.equal(cleaned.transaction, '/login');
  assert.equal(cleaned.exception?.values?.[0].value, 'Invalid token [token]');
  assert.equal(cleaned.exception?.values?.[0].stacktrace?.frames?.[0].vars, undefined);
});

test('monitoring spans retain only timing and status metadata', () => {
  const span = scrubSentrySpan({
    name: 'GET /api/items/123e4567-e89b-12d3-a456-426614174000?token=secret',
    attributes: {
      'http.request.method': 'GET',
      'http.response.status_code': 500,
      'url.full': 'https://example.com/?token=secret',
      'db.query.text': 'private query',
    },
  });
  assert.equal(span.name, 'GET /api/items/[id]');
  assert.deepEqual(span.attributes, { 'http.request.method': 'GET', 'http.response.status_code': 500 });
});
