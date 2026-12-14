import test from 'node:test';
import assert from 'node:assert/strict';

import { isValidUuid, quotePostgrestValue } from '../src/lib/supabase/filter-utils.ts';
import { getDynamicAppUrl } from '../src/lib/utils/app-url.ts';
import { newInquiryEmail, passwordResetEmail, newInAppMessageEmail, verificationEmail, passwordResetOtpEmail } from '../src/lib/email/templates.ts';
import { ADMIN_PERMISSION_GROUPS } from '../src/lib/admin/permissions.ts';
import { TIER_LIMITS } from '../src/types/database.ts';

test('V10: isValidUuid accepts valid RFC 4122 UUIDs and rejects malformed/injection inputs', () => {
  assert.equal(isValidUuid('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isValidUuid(' 550e8400-e29b-41d4-a716-446655440000 '), true);
  assert.equal(isValidUuid(''), false);
  assert.equal(isValidUuid(null), false);
  assert.equal(isValidUuid('not-a-uuid'), false);
  assert.equal(isValidUuid('550e8400-e29b-41d4-a716-446655440000,id.eq.1'), false);
});

test('V10: quotePostgrestValue safely quotes and escapes commas, parens, quotes, and backslashes', () => {
  assert.equal(quotePostgrestValue('buyer@example.com'), '"buyer@example.com"');
  assert.equal(quotePostgrestValue('a,b).or(id.eq.1'), '"a,b).or(id.eq.1"');
  assert.equal(quotePostgrestValue('foo"bar\\baz\r\n'), '"foo\\"bar\\\\baz"');
});

test('V12: getDynamicAppUrl rejects untrusted/deceptive Host headers and falls back safely', async () => {
  const prevEnv = {
    NODE_ENV: process.env.NODE_ENV,
    VERCEL: process.env.VERCEL,
    VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
    VERCEL_URL: process.env.VERCEL_URL,
    NEXT_PUBLIC_VERCEL_URL: process.env.NEXT_PUBLIC_VERCEL_URL,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  };

  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    delete process.env.VERCEL;
    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    delete process.env.VERCEL_URL;
    delete process.env.NEXT_PUBLIC_VERCEL_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;

    const spoofedReq = new Request('https://b2blink.eu/api/test', {
      headers: {
        host: 'b2blink.eu.attacker.com',
        'x-forwarded-host': 'evil.example.com',
        'x-forwarded-proto': 'https',
      },
    });
    assert.equal(await getDynamicAppUrl(spoofedReq), 'https://b2blink.eu');

    const validSubdomainReq = new Request('https://app.b2blink.eu/api/test', {
      headers: {
        host: 'app.b2blink.eu',
        'x-forwarded-proto': 'https',
      },
    });
    assert.equal(await getDynamicAppUrl(validSubdomainReq), 'https://app.b2blink.eu');
  } finally {
    Object.assign(process.env, prevEnv);
  }
});

test('V14: email templates escape HTML payloads and block protocol-relative/javascript/data URLs', () => {
  const inquiry = newInquiryEmail({
    sellerName: 'Acme <script>alert(1)</script>',
    buyerName: '"Bob" & Co',
    buyerEmail: 'bob@example.com',
    productTitle: 'Phone <img src=x onerror=alert(1)>',
    targetQuantity: 10,
    message: 'Line 1\n<script>xss()</script>',
    actionUrl: '//evil.com/phish',
  });

  assert.equal(inquiry.html.includes('<script>'), false);
  assert.equal(inquiry.html.includes('onerror=alert(1)>'), false);
  assert.equal(inquiry.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
  assert.equal(inquiry.html.includes('href="//evil.com/phish"'), false);

  const jsReset = passwordResetEmail({
    recipientEmail: 'user@example.com',
    actionUrl: 'javascript:alert(1)',
  });
  assert.equal(jsReset.html.includes('javascript:alert(1)'), false);

  const dataReset = passwordResetEmail({
    recipientEmail: 'user@example.com',
    actionUrl: 'data:text/html,test',
  });
  assert.equal(dataReset.html.includes('data:text/html'), false);

  const validReset = passwordResetEmail({
    recipientEmail: 'user@example.com',
    actionUrl: 'https://b2blink.eu/reset-password?token=abc',
  });
  assert.equal(validReset.html.includes('https://b2blink.eu/reset-password?token=abc'), true);

  const msgEmail = newInAppMessageEmail({
    recipientName: 'Alice',
    senderName: 'Jeff',
    senderCompany: 'B2B LINK Desk',
    senderRole: 'admin',
    messageText: 'Can you confirm MOQ?\n<script>alert(1)</script>',
    subjectOrProduct: 'iPhone 15 Lot',
    actionUrl: 'https://b2blink.eu/dashboard/inquiries?id=123',
  });
  assert.equal(msgEmail.html.includes('Can you confirm MOQ?'), true);
  assert.equal(msgEmail.html.includes('<script>'), false);
  assert.equal(msgEmail.html.includes('Reply Now'), true);

  const bcastEmail = newInAppMessageEmail({
    recipientName: 'David',
    senderName: 'Jeff (B2B LINK Desk)',
    senderCompany: 'B2B LINK Platform Desk',
    senderRole: 'admin',
    messageText: 'New Q4 stock live.',
    subjectOrProduct: '[B2B LINK] Q4 Wholesale Stock Alert',
    actionUrl: 'https://b2blink.eu/dashboard/inquiries?id=bcast-1',
  });
  assert.equal(bcastEmail.subject, '[B2B LINK Announcement] Q4 Wholesale Stock Alert');

  const verifyOtp = verificationEmail({
    recipientEmail: 'buyer@example.com',
    contactName: 'Alex',
    otpCode: '191108',
    actionUrl: 'https://b2blink.eu/verify-email',
  });
  assert.equal(verifyOtp.subject, '191-108 is your B2B LINK verification code');
  assert.equal(verifyOtp.html.includes('191-108'), true);

  const resetOtp = passwordResetOtpEmail({
    recipientEmail: 'buyer@example.com',
    contactName: 'Alex',
    otpCode: '191108',
  });
  assert.equal(resetOtp.subject, '191-108 is your B2B LINK password reset code');
});

test('V04/V07: Admin permission registry keys are unique and TIER_LIMITS enforce Bronze=2, Silver=20, Gold=Infinity', () => {
  const keys = ADMIN_PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.key));
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(keys.includes('listings.bulk_upload'), true);
  assert.equal(keys.includes('users.suspend_delete'), true);

  assert.equal(TIER_LIMITS.bronze.contactUnlocks, 2);
  assert.equal(TIER_LIMITS.silver.contactUnlocks, 20);
  assert.equal(TIER_LIMITS.gold.contactUnlocks, Infinity);
});
