import { NextRequest, NextResponse } from 'next/server';
import {
  getCampaignLeadsFromDatabase,
  getCampaignSyncStatus,
  recordNewCampaignLead,
  syncMissingCampaignAccounts,
} from '@/lib/campaigns/campaign-store';
import { requireAdmin } from '@/lib/auth/guards';

export async function GET() {
  const auth = await requireAdmin('campaigns.view');
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const [leads, syncStatus] = await Promise.all([
      getCampaignLeadsFromDatabase(),
      getCampaignSyncStatus(),
    ]);

    // Prepare lists
    const emailsList = leads
      .map((l) => l.email)
      .filter(Boolean);

    const whatsAppList = leads
      .map((l) => l.whatsapp)
      .filter((w) => Boolean(w) && w.length >= 7);

    const goldCount = leads.filter((l) => l.membership_tier?.toLowerCase() === 'gold').length;
    const silverCount = leads.filter((l) => l.membership_tier?.toLowerCase() === 'silver').length;
    const bronzeCount = leads.filter((l) => l.membership_tier?.toLowerCase() === 'bronze').length;

    return NextResponse.json({
      success: true,
      stats: {
        totalLeads: leads.length,
        totalEmails: emailsList.length,
        totalWhatsApp: whatsAppList.length,
        goldCount,
        silverCount,
        bronzeCount,
      },
      syncStatus,
      emailsText: emailsList.join(', '),
      whatsAppText: whatsAppList.join(', '),
      leads,
    });
  } catch (err) {
    console.error('Error in /api/admin/campaigns:', err);
    return NextResponse.json(
      { error: 'Failed to retrieve campaign leads' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin('campaigns.send');
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();

    if (body?.action === 'sync') {
      const { syncedCount, syncStatus } = await syncMissingCampaignAccounts();
      const leads = await getCampaignLeadsFromDatabase();
      return NextResponse.json({
        success: true,
        syncedCount,
        syncStatus,
        leads,
      });
    }

    const { email, whatsapp, contactName, companyName, role, tier, country } = body;

    if (!email || !contactName) {
      return NextResponse.json(
        { error: 'Email and contact name are required' },
        { status: 400 }
      );
    }

    const lead = await recordNewCampaignLead({
      email,
      whatsapp,
      contactName,
      companyName: companyName || contactName,
      role: role === 'buyer' ? 'buyer' : 'seller',
      tier,
      country,
    });

    return NextResponse.json({
      success: true,
      lead,
    });
  } catch (err) {
    console.error('Error in /api/admin/campaigns POST:', err);
    return NextResponse.json(
      { error: 'Failed to save lead' },
      { status: 500 }
    );
  }
}
