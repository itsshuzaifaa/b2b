import type { User } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/server';
import { sendKycVerificationRequestEmail } from '@/lib/email/dispatcher';

export interface KycDispatchResult {
  status: number;
  success: boolean;
  alreadyDispatched?: boolean;
  message?: string;
  messageId?: string;
  error?: string;
}

/**
 * Dispatches the initial KYC verification email and marks `kyc_dispatched` on the authenticated user.
 * Used directly by both `/api/auth/dispatch-kyc` and `/auth/callback` server-side.
 */
export async function dispatchKycForAuthenticatedUser(params: {
  authUser: User;
  isAdmin: boolean;
  targetCompanyId?: string;
  targetEmail?: string;
}): Promise<KycDispatchResult> {
  const { authUser, isAdmin, targetCompanyId, targetEmail } = params;
  const admin = createAdminClient();

  let companyQuery = admin.from('companies').select('*');
  if (isAdmin && targetCompanyId) {
    companyQuery = companyQuery.eq('id', targetCompanyId);
  } else {
    companyQuery = companyQuery.eq('user_id', authUser.id);
  }

  const { data: company } = await companyQuery.maybeSingle();

  if (company?.approval_status === 'approved' && !(isAdmin && targetCompanyId && targetEmail)) {
    return { status: 200, success: true, message: 'Company verification is complete.' };
  }

  const effectiveEmail = (
    isAdmin && targetEmail
      ? String(targetEmail).trim().toLowerCase()
      : (authUser.email || company?.contact_email || '').trim().toLowerCase()
  );

  if (!effectiveEmail || !effectiveEmail.includes('@')) {
    return { status: 400, success: false, error: 'Valid corporate email required.' };
  }

  let user: User = authUser;
  if (isAdmin && targetEmail && company?.user_id && company.user_id !== authUser.id) {
    try {
      const { data: uData } = await admin.auth.admin.getUserById(company.user_id);
      if (uData?.user) user = uData.user;
    } catch {}
  }

  const meta = (user.user_metadata || {}) as Record<string, any>;

  if (meta.kyc_dispatched) {
    return {
      status: 200,
      success: true,
      alreadyDispatched: true,
      message: 'KYC documents email already dispatched.',
    };
  }

  const effectiveCompanyName =
    company?.company_name ||
    company?.name ||
    meta.company_name ||
    meta.contact_name ||
    'Wholesale Trading Partner';

  const effectiveContactName =
    company?.contact_name ||
    meta.contact_name ||
    `${meta.first_name || ''} ${meta.last_name || ''}`.trim() ||
    'Valued Partner';

  const effectivePhone = company?.phone || meta.phone || null;
  const effectiveAddress = company?.address || meta.address || null;

  const emailResult = await sendKycVerificationRequestEmail(effectiveEmail, {
    companyName: effectiveCompanyName,
    contactName: effectiveContactName,
    email: effectiveEmail,
    phone: effectivePhone,
    address: effectiveAddress,
  });

  if (!emailResult.success) {
    return { status: 200, success: false, error: emailResult.error };
  }

  const currentApprovalStatus = company?.approval_status || 'pending';

  if (user.id) {
    await admin.auth.admin.updateUserById(user.id, {
      user_metadata: {
        ...meta,
        kyc_dispatched: true,
        email_verified_at: new Date().toISOString(),
        approval_status: currentApprovalStatus,
      },
    });
  }

  if (company?.id && !company.approval_status) {
    await admin
      .from('companies')
      .update({ approval_status: 'pending' })
      .eq('id', company.id);
  }

  return {
    status: 200,
    success: emailResult.success,
    messageId: emailResult.messageId,
    error: emailResult.error,
  };
}
