import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { sendVerificationEmail } from '@/lib/email/dispatcher';
import { getDynamicAppUrl, sanitizeActionUrl } from '@/lib/utils/app-url';
import { saveVerificationCode } from '@/lib/auth/verification-store';
import { enforceRateLimit } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  const rateLimitRes = await enforceRateLimit(request, 'register');
  if (rateLimitRes) return rateLimitRes;
  try {
    const body = await request.json();
    const email = (body.email || '').trim().toLowerCase();
    const password = body.password || '';
    const username = (body.username || '').trim().toLowerCase();
    const firstName = (body.firstName || '').trim();
    const lastName = (body.lastName || '').trim();
    const contactName = `${firstName} ${lastName}`.trim();
    const phone = (body.phone || '').trim();
    const address = (body.address || '').trim();
    const companyName = (body.companyName || '').trim();
    const regNumber = (body.regNumber || '').trim();
    const vatNumber = (body.vatNumber || '').trim();
    const role = 'seller'; // Unified trading role for both buying and selling
    const membershipTier = body.membershipTier || 'bronze';
    const selectedNiches: string[] = Array.isArray(body.selectedNiches) ? body.selectedNiches : [];

    if (!email || !email.includes('@')) {
      return NextResponse.json({ error: 'Please enter a valid corporate email.' }, { status: 400 });
    }

    if (!password || password.length < 6) {
      return NextResponse.json({ error: 'Password must be at least 6 characters long.' }, { status: 400 });
    }

    if (!username) {
      return NextResponse.json({ error: 'Please enter a username.' }, { status: 400 });
    }

    const admin = createAdminClient();
    const appUrl = await getDynamicAppUrl(request);
    const redirectUrl = `${appUrl}/auth/callback`;

    // 1. Create user in Supabase Auth via Admin API
    let userId: string | null = null;
    const { data: userData, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: false,
      user_metadata: {
        username,
        first_name: firstName,
        last_name: lastName,
        contact_name: contactName,
        phone,
        address,
        company_name: companyName || contactName || `${firstName} ${lastName}`.trim(),
        role: 'seller',
        membership_tier: membershipTier || 'bronze',
        approval_status: 'pending',
        agreed_to_terms: true,
        terms_agreed_at: new Date().toISOString(),
      },
    });

    if (createError) {
      const msg = createError.message.toLowerCase();
      if (msg.includes('already registered') || msg.includes('already been registered') || msg.includes('already exists')) {
        return NextResponse.json(
          { error: 'An account with this email address already exists. Please sign in.' },
          { status: 409 }
        );
      }
      console.error('[REGISTER USER ERROR]', createError);
      return NextResponse.json({ error: 'Unable to create account with the provided details.' }, { status: 400 });
    }

    userId = userData?.user?.id || null;

    // 2. Insert Company Record
    const categoryUuidMap: Record<string, string> = {
      'consumer-electronics': '0e07e810-fb76-4431-ba0f-6d98d6be357c',
      'beauty-cosmetics': '37a3df9d-be14-46bd-94eb-8a71e901d5d8',
      'home-kitchen': 'a01e05fd-cc4f-49a5-9acd-0cdf17b05cbc',
      'apparel-footwear': 'b287c6e6-5198-44d6-a101-033ee85d6e98',
      'toys-games': 'a35443f8-8ace-46fe-942f-4d272874e48e',
      'health-fmcg': '707bad1a-eeab-466d-970c-87403b22307e',
      'tools-hardware': 'b287c6e6-5198-44d6-a101-033ee85d6e98',
    };
    const validCategoryUuids = selectedNiches
      .map((n) => categoryUuidMap[n] || (n.length === 36 ? n : null))
      .filter((id): id is string => Boolean(id));

    // All newly registered accounts begin on bronze (free). Paid tiers (Silver/Gold)
    // are only activated after successful email verification AND successful card payment,
    // ensuring no user is charged without an active, verified account or granted paid access on cancel.
    const approvalStatus = 'pending';
    const effectiveCompanyName = companyName || contactName || `${firstName} ${lastName}`.trim() || 'Wholesale Member';
    const effectiveTier = 'bronze';

    const { data: compInsert, error: compInsertError } = await admin.from('companies').insert({
      user_id: userId,
      company_name: effectiveCompanyName,
      company_number: regNumber || null,
      vat_number: vatNumber || null,
      contact_name: contactName,
      contact_email: email,
      phone: phone || null,
      role: 'seller',
      approval_status: approvalStatus,
      rejection_reason: null,
      tier: effectiveTier,
      niches: validCategoryUuids.length > 0 ? validCategoryUuids : undefined,
    }).select('id').single();

    if (compInsertError) {
      if (userId) await admin.auth.admin.deleteUser(userId);
      return NextResponse.json({ error: 'Could not create the company profile. Please retry.' }, { status: 500 });
    }

    const companyId = compInsert?.id || userId;

    // 2.3 Onboarding is presented via the interactive App Walkthrough Modal upon login,
    // rather than an automated chat message from Jeff / Support.
    // (Per user requirement: replaced auto welcome chat with interactive onboarding tour)

    // 2.5 Save to Admin Campaign Leads (Email & WhatsApp list for future outreach campaigns)
    try {
      const { recordNewCampaignLead } = await import('@/lib/campaigns/campaign-store');
      await recordNewCampaignLead({
        email,
        whatsapp: phone,
        contactName: contactName || `${firstName} ${lastName}`.trim(),
        companyName: effectiveCompanyName,
        role,
        tier: role === 'seller' ? membershipTier : 'bronze',
        country: 'Global',
      });
    } catch (leadErr) {
      console.warn('[CAMPAIGN LEAD RECORDING NOTICE]', leadErr);
    }

    // 3. Generate verification OTP & Link
    const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email,
      options: {
        redirectTo: redirectUrl,
      },
    });

    if (linkError || !linkData?.properties) {
      return NextResponse.json({ error: 'Request a new verification code to continue.' }, { status: 503 });
    }

    const otpCode = linkData?.properties?.email_otp || '';
    const rawActionLink = linkData?.properties?.action_link;
    const actionUrl = rawActionLink
      ? sanitizeActionUrl(rawActionLink, appUrl)
      : `${appUrl}/verify-email?email=${encodeURIComponent(email)}`;

    // 4. Dispatch the ONE official branded B2B LINK verification email via Resend
    if (!otpCode) {
      return NextResponse.json({ error: 'Request a new verification code to continue.' }, { status: 503 });
    }
    if (otpCode) {
      saveVerificationCode(email, otpCode, userId);

      const emailResult = await sendVerificationEmail(email, {
        recipientEmail: email,
        contactName: firstName || contactName || undefined,
        otpCode,
        actionUrl,
      });

      if (!emailResult.success) {
        return NextResponse.json({ error: 'Email delivery failed. Request a new verification code.' }, { status: 503 });
      }
    }

    return NextResponse.json({
      success: true,
      email,
      role,
      companyId,
      userId,
    });
  } catch (err) {
    console.error('[REGISTER EXCEPTION]', err);
    return NextResponse.json(
      { error: 'Registration failed. Please try again.' },
      { status: 500 }
    );
  }
}
