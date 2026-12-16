import 'server-only';
import { createAdminClient } from '@/lib/supabase/server';

export interface CampaignLead {
  id: string;
  email: string;
  whatsapp: string;
  contact_name: string;
  company_name: string;
  role: 'buyer' | 'seller';
  membership_tier: string;
  listings_count?: number;
  country?: string;
  status: 'active' | 'subscribed' | 'unsubscribed';
  source: 'registration' | 'manual' | 'wtb_request';
  tags: string[];
  created_at: string;
}

export interface CampaignSyncStatus {
  isSynced: boolean;
  pendingCount: number;
}

// Clean phone number for WhatsApp international standard
export function formatWhatsAppNumber(phone?: string | null): string {
  if (!phone) return '';
  // Remove all non-digit and non-+ characters
  const cleaned = phone.trim().replace(/[^\d+]/g, '');
  if (!cleaned) return '';
  // If starts with +, keep it
  if (cleaned.startsWith('+')) return cleaned;
  // If starts with 00, replace with +
  if (cleaned.startsWith('00')) return '+' + cleaned.substring(2);
  // Default to + if numeric
  return '+' + cleaned;
}

// In-memory / persisted leads fallback cache (starts empty for clean testing)
const CAMPAIGN_LEADS_FALLBACK: CampaignLead[] = [];


// Fetch all campaign leads (merging Supabase live companies table + fallback)
export async function getCampaignLeadsFromDatabase(): Promise<CampaignLead[]> {
  try {
    const supabase = createAdminClient();
    const [
      { data: companies, error },
      { data: products },
      { data: wtbRequests },
    ] = await Promise.all([
      supabase
        .from('companies')
        .select('id, company_name, contact_name, contact_email, phone, role, tier, created_at')
        .order('created_at', { ascending: false }),
      supabase.from('products').select('company_id'),
      supabase.from('wtb_requests').select('buyer_user_id, buyer_email'),
    ]);

    if (error || !companies) {
      return CAMPAIGN_LEADS_FALLBACK;
    }

    const listingsByCompany = new Map<string, number>();
    const listingsByEmail = new Map<string, number>();

    (products || []).forEach((p: { company_id?: string | null }) => {
      if (p.company_id) {
        listingsByCompany.set(p.company_id, (listingsByCompany.get(p.company_id) || 0) + 1);
      }
    });

    (wtbRequests || []).forEach((w: { buyer_user_id?: string | null; buyer_email?: string | null }) => {
      if (w.buyer_email) {
        const em = w.buyer_email.toLowerCase().trim();
        listingsByEmail.set(em, (listingsByEmail.get(em) || 0) + 1);
      }
    });

    const leadsMap = new Map<string, CampaignLead>();

    // Add fallback accounts first
    CAMPAIGN_LEADS_FALLBACK.forEach((lead) => {
      leadsMap.set(lead.email.toLowerCase(), lead);
    });

    // Merge Supabase companies
    companies.forEach((comp) => {
      const email = (comp.contact_email || '').toLowerCase().trim();
      if (!email || comp.role === 'admin' || email === 'admin@b2blink.eu') return;

      const formattedPhone = formatWhatsAppNumber(comp.phone);
      const count =
        (comp.id ? listingsByCompany.get(comp.id) || 0 : 0) +
        (listingsByEmail.get(email) || 0);

      const existing = leadsMap.get(email);
      leadsMap.set(email, {
        id: comp.id || existing?.id || `lead-${Date.now()}`,
        email,
        whatsapp: formattedPhone || existing?.whatsapp || '',
        contact_name: comp.contact_name || existing?.contact_name || 'Commercial Contact',
        company_name: comp.company_name || existing?.company_name || 'B2B Enterprise',
        role: comp.role === 'buyer' ? 'buyer' : 'seller',
        membership_tier: comp.tier || existing?.membership_tier || 'bronze',
        listings_count: count,
        country: existing?.country || 'Global',
        status: 'active',
        source: 'registration',
        tags: [comp.tier || 'bronze', 'verified-account'],
        created_at: comp.created_at || existing?.created_at || new Date().toISOString(),
      });
    });

    return Array.from(leadsMap.values());
  } catch (err) {
    console.error('Error fetching campaign leads:', err);
    return CAMPAIGN_LEADS_FALLBACK;
  }
}

export async function getCampaignSyncStatus(): Promise<CampaignSyncStatus> {
  try {
    const supabase = createAdminClient();
    const [{ data: usersData, error: usersError }, { data: companies }, { data: admins }] =
      await Promise.all([
        supabase.auth.admin.listUsers({ page: 1, perPage: 1000 }),
        supabase.from('companies').select('user_id, contact_email'),
        supabase.from('admins').select('email'),
      ]);

    if (usersError || !usersData?.users) {
      return { isSynced: true, pendingCount: 0 };
    }

    const syncedUserIds = new Set(
      (companies || []).map((c: { user_id?: string | null }) => c.user_id).filter(Boolean)
    );
    const syncedEmails = new Set(
      (companies || [])
        .map((c: { contact_email?: string | null }) => (c.contact_email || '').toLowerCase().trim())
        .filter(Boolean)
    );
    const adminEmails = new Set(
      (admins || [])
        .map((a: { email?: string | null }) => (a.email || '').toLowerCase().trim())
        .filter(Boolean)
    );
    adminEmails.add('admin@b2blink.eu');

    let pendingCount = 0;
    for (const u of usersData.users) {
      const email = (u.email || '').toLowerCase().trim();
      if (!email || adminEmails.has(email)) continue;
      if (u.user_metadata?.role === 'admin') continue;
      if (!syncedUserIds.has(u.id) && !syncedEmails.has(email)) {
        pendingCount += 1;
      }
    }

    return {
      isSynced: pendingCount === 0,
      pendingCount,
    };
  } catch (err) {
    console.error('Error checking campaign sync status:', err);
    return { isSynced: true, pendingCount: 0 };
  }
}

export async function syncMissingCampaignAccounts(): Promise<{
  syncedCount: number;
  syncStatus: CampaignSyncStatus;
}> {
  try {
    const supabase = createAdminClient();
    const [{ data: usersData, error: usersError }, { data: companies }, { data: admins }] =
      await Promise.all([
        supabase.auth.admin.listUsers({ page: 1, perPage: 1000 }),
        supabase.from('companies').select('user_id, contact_email'),
        supabase.from('admins').select('email'),
      ]);

    if (usersError || !usersData?.users) {
      return { syncedCount: 0, syncStatus: { isSynced: true, pendingCount: 0 } };
    }

    const syncedUserIds = new Set(
      (companies || []).map((c: { user_id?: string | null }) => c.user_id).filter(Boolean)
    );
    const syncedEmails = new Set(
      (companies || [])
        .map((c: { contact_email?: string | null }) => (c.contact_email || '').toLowerCase().trim())
        .filter(Boolean)
    );
    const adminEmails = new Set(
      (admins || [])
        .map((a: { email?: string | null }) => (a.email || '').toLowerCase().trim())
        .filter(Boolean)
    );
    adminEmails.add('admin@b2blink.eu');

    const toInsert: Array<Record<string, unknown>> = [];
    for (const u of usersData.users) {
      const email = (u.email || '').toLowerCase().trim();
      if (!email || adminEmails.has(email)) continue;
      if (u.user_metadata?.role === 'admin') continue;
      if (!syncedUserIds.has(u.id) && !syncedEmails.has(email)) {
        const meta = u.user_metadata || {};
        const rawTier = String(meta.tier || 'bronze').toLowerCase();
        const normalizedTier = rawTier === 'gold' ? 'gold' : rawTier === 'silver' ? 'silver' : 'bronze';
        toInsert.push({
          user_id: u.id,
          contact_email: email,
          contact_name: meta.contact_name || meta.full_name || email.split('@')[0] || 'Member',
          company_name: meta.company_name || 'B2B Enterprise',
          phone: meta.phone || meta.whatsapp || '',
          role: 'seller',
          tier: normalizedTier,
          approval_status: 'pending',
        });
      }
    }

    let syncedCount = 0;
    if (toInsert.length > 0) {
      const { error: insertError } = await supabase.from('companies').insert(toInsert);
      if (!insertError) {
        syncedCount = toInsert.length;
      } else {
        console.error('Error syncing missing campaign accounts:', insertError);
      }
    }

    const syncStatus = await getCampaignSyncStatus();
    return { syncedCount, syncStatus };
  } catch (err) {
    console.error('Error in syncMissingCampaignAccounts:', err);
    return { syncedCount: 0, syncStatus: { isSynced: true, pendingCount: 0 } };
  }
}

// Record a new campaign lead upon account registration
export async function recordNewCampaignLead(lead: {
  email: string;
  whatsapp?: string | null;
  contactName: string;
  companyName: string;
  role: 'buyer' | 'seller';
  tier?: string;
  country?: string;
}): Promise<CampaignLead> {
  const formattedPhone = formatWhatsAppNumber(lead.whatsapp);
  const newLead: CampaignLead = {
    id: `lead-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    email: lead.email.toLowerCase().trim(),
    whatsapp: formattedPhone,
    contact_name: lead.contactName.trim(),
    company_name: lead.companyName.trim(),
    role: lead.role,
    membership_tier: lead.tier || (lead.role === 'seller' ? 'silver' : 'bronze'),
    country: lead.country || 'Global',
    status: 'active',
    source: 'registration',
    tags: [lead.role, lead.tier || 'member', 'campaign-ready'],
    created_at: new Date().toISOString(),
  };

  // Add to fallback cache in memory
  const idx = CAMPAIGN_LEADS_FALLBACK.findIndex(
    (l) => l.email.toLowerCase() === newLead.email.toLowerCase()
  );
  if (idx >= 0) {
    CAMPAIGN_LEADS_FALLBACK[idx] = newLead;
  } else {
    CAMPAIGN_LEADS_FALLBACK.unshift(newLead);
  }

  return newLead;
}
