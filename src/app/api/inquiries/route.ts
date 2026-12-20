import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { requireAdmin, requireApprovedUser } from '@/lib/auth/guards';
import { isValidUuid, quotePostgrestValue } from '@/lib/supabase/filter-utils';
import type { ChatMessage, InquiryConversation } from '@/lib/messaging/messaging-store';
import { sendNewInAppMessageEmail } from '@/lib/email/dispatcher';
import { enqueueMessageNotification } from '@/lib/presence/presence-tracker';
import { enforceRateLimit } from '@/lib/rate-limit';
import { CHAT_ATTACHMENT_BUCKET, MAX_CHAT_ATTACHMENT_BYTES, isSupportedChatAttachment } from '@/lib/messaging/attachments';

interface RawInquiryRow {
  id: string;
  product_id: string;
  seller_company_id: string;
  buyer_name: string;
  buyer_email: string;
  buyer_phone?: string | null;
  buyer_company?: string | null;
  requested_quantity: number;
  target_price: number;
  message: string;
  status: string;
  created_at: string;
  products?: {
    id: string;
    title: string;
    unit_price: number;
    moq: number;
    image_urls?: string[];
    category_id?: string;
  } | null;
  seller_company?: {
    id: string;
    company_name: string;
    contact_name: string;
    contact_email: string;
    phone?: string | null;
  } | null;
}

function parseMessagesFromRow(rawMessage: string, row: RawInquiryRow): ChatMessage[] {
  try {
    const parsed = JSON.parse(rawMessage);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map((m, idx) => ({
        id: m.id || `msg-${idx}`,
        senderId: m.senderId || 'unknown',
        senderName: m.senderName || 'Anonymous',
        senderRole: m.senderRole || 'buyer',
        text: m.text || '',
        attachment: m.attachment,
        timestamp: m.timestamp || row.created_at,
        isRead: m.isRead,
        isBroadcast: m.isBroadcast || row.status?.startsWith('broadcast'),
        targetAudience: m.targetAudience,
        broadcastKind: m.broadcastKind,
        broadcastDetails: m.broadcastDetails,
      }));
    }
  } catch {
    // If raw string, treat as single initial message
  }

  const isB = row.status?.startsWith('broadcast');
  const isA = row.status === 'admin_desk';

  return [
    {
      id: `msg-init-${row.id}`,
      senderId: isB || isA ? 'ae387ff9-9c5a-4cb5-a74c-cb7d68baebc6' : row.buyer_email || 'buyer',
      senderName: isB || isA ? 'Jeff Vetting Director (B2B LINK Desk)' : row.buyer_name || 'Buyer',
      senderRole: isB || isA ? 'admin' : 'buyer',
      text: rawMessage || 'Inquiry initiated',
      timestamp: row.created_at,
      isRead: false,
      isBroadcast: isB,
    },
  ];
}

function rowToConversation(
  row: RawInquiryRow,
  companyLookup?: { byEmail?: Map<string, any>; byId?: Map<string, any> }
): InquiryConversation {
  const messages = parseMessagesFromRow(row.message, row);
  const lastMsg = messages[messages.length - 1];

  let relativeTime = 'Just now';
  if (lastMsg?.timestamp) {
    const diffMin = Math.round((Date.now() - new Date(lastMsg.timestamp).getTime()) / 60000);
    if (diffMin < 1) relativeTime = 'Just now';
    else if (diffMin < 60) relativeTime = `${diffMin}m ago`;
    else if (diffMin < 1440) relativeTime = `${Math.round(diffMin / 60)}h ago`;
    else relativeTime = `${Math.round(diffMin / 1440)}d ago`;
  }

  const isSellerBroadcast = row.status === 'broadcast_seller';
  const isBuyerBroadcast = row.status === 'broadcast_buyer';
  const isFreeBroadcast = row.status === 'broadcast_free' || row.status === 'broadcast_bronze';
  const isSilverBroadcast = row.status === 'broadcast_silver';
  const isGoldBroadcast = row.status === 'broadcast_gold';
  const isAllBroadcast = row.status === 'broadcast_all' || row.status === 'broadcast';
  const isMemberWtbBroadcast = row.status === 'broadcast_wtb';
  const isMemberWtsBroadcast = row.status === 'broadcast_wts';
  const isBroadcast = isSellerBroadcast || isBuyerBroadcast || isFreeBroadcast || isSilverBroadcast || isGoldBroadcast || isAllBroadcast || isMemberWtbBroadcast || isMemberWtsBroadcast || row.status?.startsWith('broadcast');
  const isAdminDesk = row.status === 'admin_desk';

  const convType: 'buyer_seller' | 'seller_admin' | 'broadcast' = isBroadcast
    ? 'broadcast'
    : isAdminDesk
    ? 'seller_admin'
    : 'buyer_seller';

  let targetAudience: 'seller' | 'buyer' | 'all' | 'free' | 'silver' | 'gold' = 'all';
  if (isSellerBroadcast) targetAudience = 'seller';
  else if (isBuyerBroadcast) targetAudience = 'buyer';
  else if (isFreeBroadcast) targetAudience = 'free';
  else if (isSilverBroadcast) targetAudience = 'silver';
  else if (isGoldBroadcast) targetAudience = 'gold';
  else if (lastMsg?.targetAudience) targetAudience = lastMsg.targetAudience as any;

  const firstBroadcastMsg = messages.find((m) => m.broadcastDetails);
  const broadcastDetails = firstBroadcastMsg?.broadcastDetails;
  const broadcastKind = isMemberWtbBroadcast ? 'wtb' : isMemberWtsBroadcast ? 'wts' : (firstBroadcastMsg?.broadcastKind || (isBroadcast ? 'admin' : undefined));

  // Determine buyer and seller details with company lookup
  const cleanBuyerEmail = row.buyer_email?.toLowerCase().trim();
  const matchedBuyerComp = cleanBuyerEmail ? companyLookup?.byEmail?.get(cleanBuyerEmail) : undefined;
  const resolvedBuyerCompanyId = matchedBuyerComp?.id || (row as any).buyer_company_id || undefined;

  const sellerCompId = row.seller_company_id;
  let sellerCompName = row.seller_company?.company_name || 'Verified Supplier';
  let sellerContName = row.seller_company?.contact_name || 'Trade Desk';
  let sellerContEmail = row.seller_company?.contact_email || (row.seller_company as any)?.email;

  let buyerCompId = resolvedBuyerCompanyId;
  let buyerCompName = matchedBuyerComp?.company_name || row.buyer_company || `${row.buyer_name || 'Member'} Commercial`;
  let buyerContName = matchedBuyerComp?.contact_name || row.buyer_name || 'Commercial Representative';
  let buyerEmail = row.buyer_email;

  if (isAdminDesk) {
    const isSellerAdmin = sellerCompId === 'ae387ff9-9c5a-4cb5-a74c-cb7d68baebc6' || sellerContEmail === 'admin@b2blink.eu' || sellerCompName?.includes('B2B LINK');
    if (isSellerAdmin) {
      // Seller is Platform Admin, Buyer is the Member
      sellerCompName = 'B2B LINK OÜ (Platform Desk)';
      sellerContName = 'Jeff Vetting Director';
      sellerContEmail = 'admin@b2blink.eu';

      buyerCompName = matchedBuyerComp?.company_name || row.buyer_company || 'Member Organization';
      buyerContName = matchedBuyerComp?.contact_name || row.buyer_name || 'Valued Member';
    } else {
      // Seller is the Member, Buyer is Platform Admin
      buyerCompId = 'ae387ff9-9c5a-4cb5-a74c-cb7d68baebc6';
      buyerCompName = 'B2B LINK OÜ (Platform Desk)';
      buyerContName = 'Jeff Vetting Director';
      buyerEmail = 'admin@b2blink.eu';
    }
  } else if (isBroadcast) {
    if (isMemberWtbBroadcast || isMemberWtsBroadcast) {
      buyerCompName = broadcastDetails?.ownerCompanyName || row.buyer_company || 'Verified Commercial Member';
      buyerContName = broadcastDetails?.ownerContactName || row.buyer_name || 'Commercial Representative';
    } else {
      buyerCompName = 'B2B LINK OÜ (Platform Desk)';
      buyerContName = 'Jeff Vetting Director';
    }
  }

  let title = row.products?.title || 'Verified Global Stock Lot';
  if (broadcastDetails?.title) {
    title = `[${broadcastDetails.itemType.toUpperCase()} BROADCAST] ${broadcastDetails.title}`;
  } else if (isMemberWtbBroadcast) {
    title = row.buyer_company?.startsWith('[WTB') ? row.buyer_company : `[WTB BROADCAST] ${row.buyer_company || 'Wholesale Sourcing Request'}`;
  } else if (isMemberWtsBroadcast) {
    title = row.buyer_company?.startsWith('[WTS') ? row.buyer_company : `[WTS BROADCAST] ${row.buyer_company || 'Wholesale Inventory Offer'}`;
  } else if (isAdminDesk) {
    title = 'Jeff Vetting Director (B2B LINK Desk)';
  } else if (isBroadcast) {
    title = 'Jeff Vetting Director (B2B LINK Desk)';
  }

  const isSellerLast = lastMsg?.senderRole === 'seller';
  const isBuyerLast = lastMsg?.senderRole === 'buyer';
  const isAdminLast = lastMsg?.senderRole === 'admin';

  let unreadBySeller = false;
  let unreadByBuyer = false;
  let unreadByAdmin = false;

  if (isSellerBroadcast) {
    unreadBySeller = !lastMsg?.isRead;
    unreadByBuyer = false;
  } else if (isBuyerBroadcast) {
    unreadByBuyer = !lastMsg?.isRead;
    unreadBySeller = false;
  } else if (isMemberWtbBroadcast || isMemberWtsBroadcast) {
    unreadBySeller = true;
    unreadByBuyer = true;
  } else if (isAdminDesk) {
    unreadBySeller = isAdminLast;
    unreadByBuyer = isAdminLast;
    unreadByAdmin = isSellerLast || isBuyerLast;
  } else {
    // Buyer <-> Seller Trade
    unreadBySeller = isBuyerLast;
    unreadByBuyer = isSellerLast;
    unreadByAdmin = false;
  }

  return {
    id: row.id,
    type: convType,
    targetAudience,
    status: row.status,
    productId: row.product_id,
    productTitle: title,
    productImage:
      row.products?.image_urls?.[0] ||
      'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800',
    productPrice: row.products?.unit_price || row.target_price || 0,
    productMoq: row.products?.moq || row.requested_quantity || 1,
    productCategory: isBroadcast ? (broadcastDetails?.category || 'Member Broadcast') : isAdminDesk ? 'Compliance Desk' : 'Wholesale Trade',
    sellerCompanyId: sellerCompId,
    sellerCompanyName: sellerCompName,
    sellerContactName: sellerContName,
    sellerContactEmail: sellerContEmail,
    buyerCompanyId: buyerCompId,
    buyerCompanyName: buyerCompName,
    buyerContactName: buyerContName,
    buyerEmail: buyerEmail,
    buyerContactEmail: buyerEmail,
    buyerPhone: row.buyer_phone || undefined,
    buyerContactPhone: row.buyer_phone || undefined,
    lastMessageText: lastMsg?.text || 'No message content',
    lastMessageTime: relativeTime,
    unreadBySeller,
    unreadByBuyer,
    unreadByAdmin,
    messages,
    broadcastKind,
    broadcastDetails,
  };
}

function canAccessTradeAttachment(
  row: Pick<RawInquiryRow, 'seller_company_id' | 'buyer_email'> & { status?: string | null },
  companyId?: string,
  email?: string,
) {
  return !row.status?.startsWith('broadcast') && row.status !== 'admin_desk'
    && (Boolean(companyId && row.seller_company_id === companyId)
      || Boolean(email && row.buyer_email?.toLowerCase().trim() === email.toLowerCase().trim()));
}

async function downloadAttachment(conversationId: string, attachmentId: string) {
  const auth = await requireApprovedUser();
  if (auth.errorResponse) return auth.errorResponse;
  const notFound = () => NextResponse.json({ error: 'Attachment not found.' }, { status: 404 });
  if (!isValidUuid(conversationId) || !isValidUuid(attachmentId)) return notFound();

  const admin = createAdminClient();
  const { data: row } = await admin.from('product_inquiries')
    .select('id, status, seller_company_id, buyer_email, message')
    .eq('id', conversationId)
    .maybeSingle();
  if (!row || !canAccessTradeAttachment(row, auth.company?.id, auth.user.email)) return notFound();
  const messages = parseMessagesFromRow(row.message, row as unknown as RawInquiryRow);
  const attachment = messages.find((message) => message.attachment?.id === attachmentId)?.attachment;
  if (!attachment || typeof attachment.name !== 'string') return notFound();

  const { data: file, error } = await admin.storage.from(CHAT_ATTACHMENT_BUCKET)
    .download(`${conversationId}/${attachmentId}`);
  if (error || !file) return notFound();

  const filename = encodeURIComponent(attachment.name).replace(/['()*]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return new Response(file, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${filename}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function GET(req: NextRequest) {
  try {
    const searchParams = req.nextUrl.searchParams;
    const attachmentId = searchParams.get('attachment');
    if (attachmentId) return await downloadAttachment(searchParams.get('conversationId') || '', attachmentId);
    const role = searchParams.get('role');

    const supabase = createAdminClient();

    let authUser: any = null;
    let authCompany: any = null;
    let isAdmin = false;

    if (role === 'admin') {
      const auth = await requireAdmin('messages.view');
      if (auth.errorResponse) return auth.errorResponse;
      isAdmin = true;
    } else {
      const auth = await requireApprovedUser();
      if (auth.errorResponse) return auth.errorResponse;
      authUser = auth.user;
      authCompany = auth.company;
      isAdmin = auth.isAdmin;
    }

    let inqQuery = supabase
      .from('product_inquiries')
      .select(`
        id,
        product_id,
        seller_company_id,
        buyer_name,
        buyer_email,
        buyer_phone,
        buyer_company,
        requested_quantity,
        target_price,
        message,
        status,
        created_at,
        products:products(id, title, unit_price, moq, image_urls, category_id),
        seller_company:companies!seller_company_id(id, company_name, contact_name, contact_email, phone)
      `)
      .order('created_at', { ascending: false })
      .limit(100);

    // Optimized SQL-level filtering for member queries to protect database resources
    if (!isAdmin) {
      const sessionEmail = (authCompany?.contact_email || authUser?.email || '').toLowerCase().trim();
      const sessionCompanyId = isValidUuid(authCompany?.id) ? authCompany.id : null;

      if (sessionCompanyId && sessionEmail) {
        inqQuery = inqQuery.or(`seller_company_id.eq.${sessionCompanyId},buyer_email.ilike.${quotePostgrestValue(sessionEmail)},status.ilike.broadcast%`);
      } else if (sessionCompanyId) {
        inqQuery = inqQuery.or(`seller_company_id.eq.${sessionCompanyId},status.ilike.broadcast%`);
      } else if (sessionEmail) {
        inqQuery = inqQuery.or(`buyer_email.ilike.${quotePostgrestValue(sessionEmail)},status.ilike.broadcast%`);
      }
    }

    const { data: rows, error } = await inqQuery;

    if (error) {
      console.error('[GET INQUIRIES ERROR]', error);
      return NextResponse.json({ success: false, error: 'Failed to fetch inquiries' }, { status: 500 });
    }

    let scopedRows = (rows || []) as unknown as RawInquiryRow[];
    if (!isAdmin) {
      // Keep broadcast threads out of the direct-conversation pagination window.
      // A tier broadcast can have an old row created_at because announcements are
      // appended to the shared row; without this second query it disappears once
      // 100 newer direct inquiries push it out of the result set.
      const { data: broadcastRows, error: broadcastError } = await supabase
        .from('product_inquiries')
        .select(`
          id,
          product_id,
          seller_company_id,
          buyer_name,
          buyer_email,
          buyer_phone,
          buyer_company,
          requested_quantity,
          target_price,
          message,
          status,
          created_at,
          products:products(id, title, unit_price, moq, image_urls, category_id),
          seller_company:companies!seller_company_id(id, company_name, contact_name, contact_email, phone)
        `)
        .ilike('status', 'broadcast%')
        .order('created_at', { ascending: false })
        .limit(100);

      if (broadcastError) {
        console.error('[GET MEMBER BROADCASTS ERROR]', broadcastError);
        return NextResponse.json({ success: false, error: 'Failed to fetch conversations' }, { status: 500 });
      }

      const byId = new Map(scopedRows.map((row) => [row.id, row]));
      for (const row of (broadcastRows || []) as unknown as RawInquiryRow[]) byId.set(row.id, row);
      scopedRows = Array.from(byId.values());
    }

    // Build scoped company lookup only for companies/emails referenced by the fetched inquiries
    const inquiryRows = scopedRows;
    const referencedEmails = Array.from(
      new Set(inquiryRows.map((r) => r.buyer_email?.toLowerCase().trim()).filter(Boolean))
    );

    const byEmail = new Map<string, any>();
    const byId = new Map<string, any>();
    if (referencedEmails.length > 0) {
      const { data: scopedCompanies } = await supabase
        .from('companies')
        .select('id, user_id, contact_email, company_name, contact_name')
        .in('contact_email', referencedEmails);

      if (scopedCompanies) {
        for (const comp of scopedCompanies) {
          if (comp.contact_email) byEmail.set(comp.contact_email.toLowerCase().trim(), comp);
          if (comp.id) byId.set(comp.id, comp);
          if (comp.user_id) byId.set(comp.user_id, comp);
        }
      }
    }

    const companyLookup = { byEmail, byId };
    let conversations = inquiryRows.map((r) => rowToConversation(r, companyLookup));

    // Admin has full oversight: admin desk, broadcasts, and marketplace trade chats for mediation
    if (isAdmin) {
      return NextResponse.json({
        success: true,
        conversations,
      });
    }

    // Filter strictly for member security & confidentiality:
    const sessionEmail = (authCompany?.contact_email || authUser?.email || '').toLowerCase().trim();
    const sessionCompanyId = authCompany?.id;
    const sessionTier = ((authCompany?.tier || (authCompany as any)?.membership_tier || 'bronze') as string).toLowerCase();
    // Determine user account registration time to prevent showing past broadcasts
    const companyCreatedAt = authCompany?.created_at;
    const accountCreatedTime = companyCreatedAt ? new Date(companyCreatedAt).getTime() : 0;

      conversations = conversations.filter((c) => {
        // 1. Broadcasts - strictly respect member package tiers and account creation date
        if (c.type === 'broadcast') {
          // Broadcast rows are reused per audience, so only expose messages sent
          // after this member joined. Checking messages[0] hides newer broadcasts
          // appended to an older thread and leaks historical announcements if the
          // whole thread is shown based only on its latest timestamp.
          if (accountCreatedTime > 0) {
            const cutoff = accountCreatedTime - 60000;
            const visibleMessages = (c.messages || []).filter((message) => {
              const timestamp = Date.parse(message.timestamp || '');
              return Number.isFinite(timestamp) && timestamp >= cutoff;
            });
            if (visibleMessages.length === 0) {
              return false;
            }
            c.messages = visibleMessages;
            const lastVisibleMessage = visibleMessages[visibleMessages.length - 1];
            c.lastMessageText = lastVisibleMessage.text || 'No message content';
            const diffMin = Math.round((Date.now() - Date.parse(lastVisibleMessage.timestamp)) / 60000);
            c.lastMessageTime = diffMin < 1
              ? 'Just now'
              : diffMin < 60
                ? `${diffMin}m ago`
                : diffMin < 1440
                  ? `${Math.round(diffMin / 60)}h ago`
                  : `${Math.round(diffMin / 1440)}d ago`;
            c.unreadBySeller = !lastVisibleMessage.isRead && lastVisibleMessage.senderRole === 'admin';
            c.unreadByBuyer = !lastVisibleMessage.isRead && lastVisibleMessage.senderRole === 'admin';
          }

          const aud = c.targetAudience;
          if (!aud || aud === 'all') return true;
          if (aud === 'seller' && role === 'seller') return true;
          if (aud === 'buyer' && role === 'buyer') return true;
          if ((aud === 'free' || aud === 'bronze') && (sessionTier === 'free' || sessionTier === 'bronze')) return true;
          if (aud === 'silver' && sessionTier === 'silver') return true;
          if (aud === 'gold' && sessionTier === 'gold') return true;
          return aud === 'free' || aud === 'silver' || aud === 'gold';
        }

        // 2. Admin desk threads (e.g. personal direct messages or support from Jeff)
        if (c.type === 'seller_admin' || c.status === 'admin_desk') {
          const isMyDeskThread = Boolean(
            (sessionEmail && (
              c.buyerEmail?.toLowerCase().trim() === sessionEmail ||
              c.buyerContactEmail?.toLowerCase().trim() === sessionEmail ||
              c.sellerContactEmail?.toLowerCase().trim() === sessionEmail
            )) ||
            (sessionCompanyId && (
              c.buyerCompanyId === sessionCompanyId ||
              c.sellerCompanyId === sessionCompanyId
            ))
          );
          return isMyDeskThread;
        }

        // 3. Trade Inquiries (Buyer <-> Seller)
        // Must strictly involve this company as either the seller or the buyer
        const isMySellerInquiry = Boolean(sessionCompanyId && c.sellerCompanyId === sessionCompanyId);
        const isMyBuyerInquiry = Boolean(
          (sessionCompanyId && c.buyerCompanyId === sessionCompanyId) ||
          (sessionEmail && c.buyerEmail?.toLowerCase().trim() === sessionEmail)
        );

        return isMySellerInquiry || isMyBuyerInquiry;
      });

    return NextResponse.json({
      success: true,
      conversations,
    });
  } catch (err) {
    console.error('[GET INQUIRIES EXCEPTION]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch inquiries' },
      { status: 500 }
    );
  }
}

const DEFAULT_ADMIN_COMPANY_ID = 'ae387ff9-9c5a-4cb5-a74c-cb7d68baebc6';

async function getAdminCompanyId(supabase: any): Promise<string> {
  try {
    const { data: adminComp } = await supabase
      .from('companies')
      .select('id')
      .eq('contact_email', 'admin@b2blink.eu')
      .maybeSingle();

    if (adminComp?.id) return adminComp.id;

    const { data: anyComp } = await supabase.from('companies').select('id').limit(1).maybeSingle();
    if (anyComp?.id) return anyComp.id;
  } catch (err) {
    console.warn('[getAdminCompanyId error]', err);
  }
  return DEFAULT_ADMIN_COMPANY_ID;
}

async function getSystemProductId(supabase: any): Promise<string> {
  const SYSTEM_PROD_ID = '00000000-0000-4000-a000-000000000001';
  try {
    const { data: sysProd } = await supabase
      .from('products')
      .select('id')
      .eq('id', SYSTEM_PROD_ID)
      .maybeSingle();

    if (sysProd?.id) return sysProd.id;

    // Dynamically resolve real admin company ID to satisfy foreign key constraint
    const adminCompId = await getAdminCompanyId(supabase);
    const { data: cat } = await supabase.from('categories').select('id').limit(1).maybeSingle();

    await supabase.from('products').upsert({
      id: SYSTEM_PROD_ID,
      company_id: adminCompId,
      category_id: cat?.id || null,
      title: 'B2B LINK System Communication Desk',
      description: 'System anchor product for platform broadcasts, admin communications, and trade desk support.',
      barcode_or_sku: 'SYS-DESK-001',
      unit_price: 0,
      quantity_available: 1,
      moq: 1,
      status: 'draft',
      is_hot: false,
    });

    return SYSTEM_PROD_ID;
  } catch (err) {
    console.warn('[getSystemProductId error]', err);
    return SYSTEM_PROD_ID;
  }
}

/**
 * Helper to dispatch an email notification to the recipient of an in-app message.
 * Handles Admin -> User, User -> Admin Desk, and Buyer <-> Seller trade messaging.
 */
async function notifyInAppMessageRecipient({
  supabase,
  threadRow,
  message,
  conversationId,
}: {
  supabase: ReturnType<typeof createAdminClient>;
  threadRow: any;
  message: ChatMessage;
  conversationId: string;
}) {
  try {
    const isAdminDesk = threadRow.status === 'admin_desk';
    const isSenderAdmin =
      message.senderRole === 'admin' ||
      message.senderId === 'admin-desk' ||
      message.senderId === 'ae387ff9-9c5a-4cb5-a74c-cb7d68baebc6';

    // 1. Fetch seller company details
    let sellerEmail = threadRow.seller_company?.contact_email || threadRow.seller_company?.email;
    let sellerContactName = threadRow.seller_company?.contact_name;
    let sellerCompanyName = threadRow.seller_company?.company_name;

    if (!sellerEmail && threadRow.seller_company_id) {
      const { data: comp } = await supabase
        .from('companies')
        .select('contact_email, contact_name, company_name')
        .eq('id', threadRow.seller_company_id)
        .maybeSingle();
      if (comp) {
        sellerEmail = comp.contact_email;
        if (comp.contact_name) sellerContactName = comp.contact_name;
        if (comp.company_name) sellerCompanyName = comp.company_name;
      }
    }

    // 2. Fetch buyer details
    let buyerEmail = threadRow.buyer_email;
    let buyerContactName = threadRow.buyer_name;
    let buyerCompanyName = threadRow.buyer_company;

    if (!buyerEmail && threadRow.buyer_company_id) {
      const { data: bComp } = await supabase
        .from('companies')
        .select('contact_email, contact_name, company_name')
        .eq('id', threadRow.buyer_company_id)
        .maybeSingle();
      if (bComp) {
        buyerEmail = bComp.contact_email;
        if (bComp.contact_name) buyerContactName = bComp.contact_name;
        if (bComp.company_name) buyerCompanyName = bComp.company_name;
      }
    }

    // 3. Product or subject title
    let subjectOrProduct: string = 'Wholesale Trading & Inquiry Desk';
    if (threadRow.products?.title) {
      subjectOrProduct = threadRow.products.title;
    } else if (threadRow.buyer_company?.startsWith('[WTB') || threadRow.buyer_company?.startsWith('[WTS')) {
      subjectOrProduct = threadRow.buyer_company;
    } else if (isAdminDesk) {
      subjectOrProduct = 'B2B LINK Support & Compliance Desk';
    }

    // 4. Resolve recipient and sender details
    let targetEmail: string | null = null;
    let targetName: string = 'Valued Member';
    let targetIsAdmin = false;
    let senderName = message.senderName || 'Trade Partner';
    let senderCompany: string | undefined = undefined;

    if (isSenderAdmin) {
      // Admin is sending -> member receives (never email admin@b2blink.eu!)
      const adminAddrs = new Set(['admin@b2blink.eu', 'newcustomers@brandnova.info', 'newcustomers@b2blink.eu']);
      if (sellerEmail && !adminAddrs.has(sellerEmail.toLowerCase().trim())) {
        targetEmail = sellerEmail;
        targetName = sellerContactName || sellerCompanyName || 'Valued Member';
      } else if (buyerEmail && !adminAddrs.has(buyerEmail.toLowerCase().trim())) {
        targetEmail = buyerEmail;
        targetName = buyerContactName || buyerCompanyName || 'Valued Member';
      } else {
        targetEmail = sellerEmail || buyerEmail;
        targetName = sellerContactName || buyerContactName || 'Valued Member';
      }
      senderName = message.senderName || 'Jeff (B2B LINK Desk)';
      senderCompany = 'B2B LINK OÜ (Platform Desk)';
      targetIsAdmin = false;
    } else if (isAdminDesk) {
      // User is sending to Admin Desk -> Admin receives
      targetEmail = process.env.ADMIN_NOTIFICATION_EMAIL || 'admin@b2blink.eu';
      targetName = 'B2B LINK Admin Desk';
      senderName = message.senderName || sellerContactName || buyerContactName || 'Platform Member';
      senderCompany = sellerCompanyName || buyerCompanyName || 'Member Organization';
      targetIsAdmin = true;
    } else {
      // Trade chat between buyer & seller
      const isSenderSeller =
        message.senderRole === 'seller' ||
        message.senderId === threadRow.seller_company_id ||
        (sellerEmail && message.senderId?.toLowerCase() === sellerEmail.toLowerCase());

      if (isSenderSeller) {
        // Seller sent -> Buyer receives
        targetEmail = buyerEmail;
        targetName = buyerContactName || buyerCompanyName || 'Commercial Buyer';
        senderName = message.senderName || sellerContactName || 'Wholesale Supplier';
        senderCompany = sellerCompanyName || 'Verified Supplier';
        targetIsAdmin = false;
      } else {
        // Buyer sent -> Seller receives
        targetEmail = sellerEmail;
        targetName = sellerContactName || sellerCompanyName || 'Wholesale Supplier';
        senderName = message.senderName || buyerContactName || 'Commercial Buyer';
        senderCompany = buyerCompanyName || 'Verified Buyer';
        targetIsAdmin = false;
      }
    }

    // 5. Safety check: Never email the sender themselves, and ensure email is valid
    if (targetEmail && targetEmail.includes('@')) {
      const cleanTarget = targetEmail.trim().toLowerCase();
      const cleanSenderId = (message.senderId || '').trim().toLowerCase();

      // Ensure sender is not receiving their own email notification and don't email admin when admin is sender
      const isSendingToAdmin = cleanTarget === 'admin@b2blink.eu';
      if (cleanTarget !== cleanSenderId && !(isSenderAdmin && isSendingToAdmin)) {
        // Dispatch in-app message email alert directly to ensure guaranteed delivery across serverless environments
        void sendNewInAppMessageEmail({
          toEmail: cleanTarget,
          recipientName: targetName,
          senderName,
          senderCompany,
          senderRole: message.senderRole,
          messageText: message.text,
          subjectOrProduct,
          conversationId,
          isAdmin: targetIsAdmin,
        }).catch((sendErr) => {
          console.warn('[IN-APP MESSAGE EMAIL NOTICE]', cleanTarget, sendErr);
        });
      }
    }
  } catch (err) {
    console.error('[IN-APP MESSAGE NOTIFICATION WARNING]', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    let file: File | null = null;
    let body;
    if (req.headers.get('content-type')?.startsWith('multipart/form-data')) {
      const contentLength = Number(req.headers.get('content-length'));
      if (contentLength > MAX_CHAT_ATTACHMENT_BYTES + 32768) {
        return NextResponse.json({ error: 'Attachments must be 4 MB or smaller.' }, { status: 413 });
      }
      const form = await req.formData();
      const candidate = form.get('file');
      if (!(candidate instanceof File) || !candidate.size || !isSupportedChatAttachment(candidate.name)) {
        return NextResponse.json({ error: 'Choose a PDF, image, text file, spreadsheet, or Word document.' }, { status: 400 });
      }
      if (candidate.size > MAX_CHAT_ATTACHMENT_BYTES) {
        return NextResponse.json({ error: 'Attachments must be 4 MB or smaller.' }, { status: 413 });
      }
      file = candidate;
      body = { action: 'send_message', conversationId: form.get('conversationId'), message: { text: '' } };
    } else {
      body = await req.json();
    }
    const { action } = body;
    const supabase = createAdminClient();

    // 1. Return list of members for Admin direct messaging (all non-suspended members)
    if (action === 'get_sellers') {
      const auth = await requireAdmin('messages.view');
      if (auth.errorResponse) return auth.errorResponse;
      const rl = await enforceRateLimit(req, 'inquiries', auth.user.id);
      if (rl) return rl;

      const { data: sellers, error: sErr } = await supabase
        .from('companies')
        .select('id, user_id, company_name, contact_name, contact_email, phone, approval_status, role, tier')
        .neq('role', 'admin')
        .neq('approval_status', 'suspended')
        .neq('approval_status', 'rejected')
        .order('company_name');

      if (sErr) {
        console.error('[GET SELLERS ERROR]', sErr);
        return NextResponse.json({ success: false, error: 'Failed to load sellers' }, { status: 500 });
      }

      return NextResponse.json({ success: true, sellers: sellers || [] });
    }

    // Mark all messages in a conversation as read
    if (action === 'mark_read') {
      const auth = await requireApprovedUser();
      if (auth.errorResponse) return auth.errorResponse;
      const rl = await enforceRateLimit(req, 'inquiries', auth.company?.id || auth.user.id);
      if (rl) return rl;

      const { conversationId, role } = body;
      if (conversationId) {
        try {
          const { data: row } = await supabase
            .from('product_inquiries')
            .select(`
              id,
              seller_company_id,
              buyer_email,
              buyer_company,
              message,
              status,
              created_at,
              seller_company:companies!seller_company_id(id, contact_email)
            `)
            .eq('id', conversationId)
            .maybeSingle();

          if (row) {
            const callerEmail = (auth.company?.contact_email || auth.user.email || '').toLowerCase().trim();
            const callerCompId = auth.company?.id;
            const isParticipant =
              auth.isAdmin ||
              (callerCompId && row.seller_company_id === callerCompId) ||
              (callerEmail && (
                row.buyer_email?.toLowerCase().trim() === callerEmail ||
                (row as any).seller_company?.contact_email?.toLowerCase().trim() === callerEmail
              ));

            if (!isParticipant) {
              return NextResponse.json(
                { success: false, error: 'Forbidden: You are not a participant in this conversation.', code: 'FORBIDDEN_NOT_PARTICIPANT' },
                { status: 403 }
              );
            }

            if (row.message) {
              const msgs = parseMessagesFromRow(row.message, row as unknown as RawInquiryRow);
              let hasUnread = false;
              const updatedMsgs = msgs.map((m) => {
                const isIncoming = role === 'admin' ? m.senderRole !== 'admin' :
                                   role === 'seller' ? m.senderRole !== 'seller' :
                                   m.senderRole !== 'buyer';
                if (!m.isRead && isIncoming) {
                  hasUnread = true;
                  return { ...m, isRead: true };
                }
                return m;
              });

              if (hasUnread) {
                await supabase.rpc('replace_inquiry_transcript', {
                  p_id: conversationId,
                  p_expected: row.message,
                  p_message: JSON.stringify(updatedMsgs),
                });
              }
            }
          }
        } catch (readErr) {
          console.warn('[MARK READ WARNING]', readErr);
        }
      }
      return NextResponse.json({ success: true });
    }

    // 2. Admin sends a private direct message to a specific member/seller
    if (action === 'admin_direct_message') {
      const auth = await requireAdmin('messages.send');
      if (auth.errorResponse) return auth.errorResponse;
      const rl = await enforceRateLimit(req, 'inquiries', auth.user.id);
      if (rl) return rl;

      const { sellerCompanyId, text, adminName, adminId, sellerEmail, companyName, contactName } = body;
      if (!sellerCompanyId || !text?.trim()) {
        return NextResponse.json({ success: false, error: 'Member ID and message text required' }, { status: 400 });
      }

      // 1. Resiliently locate company record by id or user_id
      let sellerComp: any = null;
      const { data: compById } = await supabase
        .from('companies')
        .select('id, user_id, company_name, contact_name, contact_email')
        .eq('id', sellerCompanyId)
        .maybeSingle();
      sellerComp = compById;

      if (!sellerComp) {
        const { data: compByUserId } = await supabase
          .from('companies')
          .select('id, user_id, company_name, contact_name, contact_email')
          .eq('user_id', sellerCompanyId)
          .maybeSingle();
        sellerComp = compByUserId;
      }

      const cleanTargetEmail = (sellerEmail || (sellerCompanyId.includes('@') ? sellerCompanyId : '')).toLowerCase().trim();

      if (!sellerComp) {
        try {
          const timeoutPromise = new Promise<{ data: { users: any[] } | null }>((resolve) =>
            setTimeout(() => resolve({ data: null }), 1500)
          );
          const listPromise = supabase.auth.admin.listUsers({ page: 1, perPage: 100 });
          const raceResult = await Promise.race([listPromise, timeoutPromise]);
          const usersData = (raceResult as any)?.data?.users || [];
          const authUser = usersData.find(
            (u: any) =>
              u.id === sellerCompanyId ||
              (cleanTargetEmail && u.email?.toLowerCase() === cleanTargetEmail) ||
              u.email?.toLowerCase() === sellerCompanyId.toLowerCase()
          );

          if (authUser) {
            const meta = authUser.user_metadata || {};
            const effCompName = companyName || meta.company_name || meta.contact_name || authUser.email?.split('@')[0] || 'Member Company';
            const effContName = contactName || meta.contact_name || (meta.first_name ? `${meta.first_name} ${meta.last_name || ''}`.trim() : 'Representative');

            const { data: insertedComp } = await supabase
              .from('companies')
              .insert({
                user_id: authUser.id,
                company_name: effCompName,
                contact_name: effContName,
                contact_email: authUser.email,
                role: meta.role || 'seller',
                approval_status: meta.approval_status || 'approved',
                tier: meta.membership_tier || 'silver',
              })
              .select('id, user_id, company_name, contact_name, contact_email')
              .maybeSingle();

            sellerComp = insertedComp;
          }
        } catch (authErr) {
          console.warn('[ADMIN DIRECT MSG AUTH RECONCILE WARNING]', authErr);
        }
      }

      // If still missing, check if company info provided for instant activation
      if (!sellerComp && cleanTargetEmail) {
        try {
          const { data: fallbackComp } = await supabase
            .from('companies')
            .insert({
              company_name: companyName || 'Wholesale Member',
              contact_name: contactName || 'Valued Member',
              contact_email: cleanTargetEmail,
              role: 'seller',
              approval_status: 'approved',
              tier: 'silver',
            })
            .select('id, user_id, company_name, contact_name, contact_email')
            .maybeSingle();
          sellerComp = fallbackComp;
        } catch (insertFallbackErr) {
          console.warn('[FALLBACK COMP INSERT WARNING]', insertFallbackErr);
        }
      }

      if (!sellerComp) {
        return NextResponse.json({
          success: false,
          error: 'This account could not be found or has been deleted.',
        }, { status: 404 });
      }

      const targetCompanyId = sellerComp.id;
      const targetCompanyEmail = (sellerComp.contact_email || cleanTargetEmail || '').toLowerCase().trim();

      const newChatMessage: ChatMessage = {
        id: `msg-admin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        senderId: adminId || 'ae387ff9-9c5a-4cb5-a74c-cb7d68baebc6',
        senderName: adminName || 'Jeff (B2B LINK Desk)',
        senderRole: 'admin',
        text: text.trim(),
        timestamp: new Date().toISOString(),
        isRead: false,
        isBroadcast: false,
      };

      // Check for existing thread by seller_company_id OR buyer_email safely
      let threadQuery = supabase
        .from('product_inquiries')
        .select(`
          id,
          product_id,
          seller_company_id,
          buyer_name,
          buyer_email,
          buyer_phone,
          buyer_company,
          requested_quantity,
          target_price,
          message,
          status,
          created_at,
          products:products(id, title, unit_price, moq, image_urls),
          seller_company:companies!seller_company_id(id, company_name, contact_name, contact_email)
        `)
        .eq('status', 'admin_desk');

      const validTargetCompanyId = isValidUuid(targetCompanyId) ? targetCompanyId : null;
      if (!validTargetCompanyId) {
        return NextResponse.json({ success: false, error: 'Valid target company ID is required.' }, { status: 400 });
      }
      if (targetCompanyEmail && targetCompanyEmail.includes('@')) {
        threadQuery = threadQuery.or(`seller_company_id.eq.${validTargetCompanyId},buyer_email.ilike.${quotePostgrestValue(targetCompanyEmail)}`);
      } else {
        threadQuery = threadQuery.eq('seller_company_id', validTargetCompanyId);
      }

      const { data: existingRows } = await threadQuery
        .order('created_at', { ascending: false })
        .limit(1);

      if (existingRows && existingRows.length > 0) {
        const thread = existingRows[0];
        const msgs = parseMessagesFromRow(thread.message, thread as unknown as RawInquiryRow);
        msgs.push(newChatMessage);

        await supabase
          .from('product_inquiries')
          .update({ message: JSON.stringify(msgs) })
          .eq('id', thread.id);

        const updatedRow = { ...thread, message: JSON.stringify(msgs) };

        void notifyInAppMessageRecipient({
          supabase,
          threadRow: updatedRow,
          message: newChatMessage,
          conversationId: thread.id,
        });

        return NextResponse.json({
          success: true,
          message: newChatMessage,
          conversation: rowToConversation(updatedRow as unknown as RawInquiryRow),
        });
      }

      // If no thread exists, use safe system product ID
      const productId = await getSystemProductId(supabase);

      const { data: newRow, error: insertErr } = await supabase
        .from('product_inquiries')
        .insert({
          product_id: productId,
          seller_company_id: targetCompanyId,
          buyer_name: sellerComp.contact_name || contactName || 'Valued Member',
          buyer_email: targetCompanyEmail || 'member@b2blink.eu',
          buyer_phone: sellerComp.phone || '+372 612 3456',
          buyer_company: sellerComp.company_name || companyName || 'Member Organization',
          requested_quantity: 1,
          target_price: 0,
          message: JSON.stringify([newChatMessage]),
          status: 'admin_desk',
        })
        .select(`
          id,
          product_id,
          seller_company_id,
          buyer_name,
          buyer_email,
          buyer_phone,
          buyer_company,
          requested_quantity,
          target_price,
          message,
          status,
          created_at,
          products:products(id, title, unit_price, moq, image_urls),
          seller_company:companies!seller_company_id(id, company_name, contact_name, contact_email)
        `)
        .single();

      if (insertErr || !newRow) {
        console.error('[ADMIN DIRECT MESSAGE INSERT ERROR]', insertErr);
        return NextResponse.json({ success: false, error: 'Failed to create thread' }, { status: 500 });
      }

      void notifyInAppMessageRecipient({
        supabase,
        threadRow: newRow,
        message: newChatMessage,
        conversationId: newRow.id,
      });

      return NextResponse.json({
        success: true,
        message: newChatMessage,
        conversation: rowToConversation(newRow as unknown as RawInquiryRow),
      });
    }

    // 3. Send message inside an existing conversation
    if (action === 'send_message') {
      const auth = await requireApprovedUser();
      if (auth.errorResponse) return auth.errorResponse;
      const rl = await enforceRateLimit(req, 'inquiries', auth.company?.id || auth.user.id);
      if (rl) return rl;

      const { conversationId, message } = body;
      if (!conversationId || (!file && !message?.text?.trim())) {
        return NextResponse.json({ success: false, error: 'Missing conversationId or message text' }, { status: 400 });
      }

      let resolvedThreadId = conversationId;
      const { data: initialRow, error: fetchErr } = await supabase
        .from('product_inquiries')
        .select(`
          id,
          product_id,
          seller_company_id,
          buyer_name,
          buyer_email,
          buyer_phone,
          buyer_company,
          status,
          message,
          created_at,
          products:products(id, title, unit_price, moq, image_urls),
          seller_company:companies!seller_company_id(id, company_name, contact_name, contact_email)
        `)
        .eq('id', resolvedThreadId)
        .maybeSingle();

      let row = initialRow;

      if (!row && typeof resolvedThreadId === 'string' && resolvedThreadId.startsWith('admin-desk-')) {
        const targetIdentifier = resolvedThreadId.replace('admin-desk-', '').trim();
        const isEmail = targetIdentifier.includes('@');
        let fallbackQuery = supabase
          .from('product_inquiries')
          .select(`
            id,
            product_id,
            seller_company_id,
            buyer_name,
            buyer_email,
            buyer_phone,
            buyer_company,
            status,
            message,
            created_at,
            products:products(id, title, unit_price, moq, image_urls),
            seller_company:companies!seller_company_id(id, company_name, contact_name, contact_email)
          `)
          .eq('status', 'admin_desk');

        if (isEmail) {
          fallbackQuery = fallbackQuery.ilike('buyer_email', targetIdentifier);
        } else {
          fallbackQuery = fallbackQuery.eq('seller_company_id', targetIdentifier);
        }

        const { data: fallbackRow } = await fallbackQuery
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (fallbackRow) {
          row = fallbackRow;
          resolvedThreadId = fallbackRow.id;
        }
      }

      if (!row && typeof resolvedThreadId === 'string' && resolvedThreadId.startsWith('conv-')) {
        const parts = resolvedThreadId.split('-');
        if (parts.length >= 2) {
          const candidateProdId = parts[1];
          const { data: fallbackRow } = await supabase
            .from('product_inquiries')
            .select(`
              id,
              product_id,
              seller_company_id,
              buyer_name,
              buyer_email,
              buyer_phone,
              buyer_company,
              status,
              message,
              created_at,
              products:products(id, title, unit_price, moq, image_urls),
              seller_company:companies!seller_company_id(id, company_name, contact_name, contact_email)
            `)
            .eq('product_id', candidateProdId)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (fallbackRow) {
            row = fallbackRow;
            resolvedThreadId = fallbackRow.id;
          }
        }
      }

      if (!row) {
        return NextResponse.json({ success: false, error: 'Conversation not found' }, { status: 404 });
      }

      // SECURITY MANDATE: Verify caller is a participant in this conversation (or admin)
      const callerEmail = (auth.company?.contact_email || auth.user.email || '').toLowerCase().trim();
      const callerCompId = auth.company?.id;

      const isSeller = Boolean(callerCompId && row.seller_company_id === callerCompId);
      const isBuyer = Boolean(
        callerEmail && row.buyer_email?.toLowerCase().trim() === callerEmail
      );
      const isSellerEmail = Boolean(
        callerEmail && (row as any).seller_company?.contact_email?.toLowerCase().trim() === callerEmail
      );

      const isParticipant = auth.isAdmin || isSeller || isBuyer || isSellerEmail;

      if (!isParticipant) {
        return NextResponse.json(
          {
            success: false,
            error: 'Forbidden: You are not a participant in this conversation.',
            code: 'FORBIDDEN_NOT_PARTICIPANT',
          },
          { status: 403 }
        );
      }

      if (file && (!isValidUuid(resolvedThreadId)
        || !canAccessTradeAttachment(row, auth.company?.id, auth.user.email))) {
        return NextResponse.json({ error: 'Files can only be shared in a private buyer–seller conversation.' }, { status: 403 });
      }

      // Strictly take identity from session, never from client request body
      const effectiveSenderId = auth.isAdmin ? 'admin' : (auth.company?.id || auth.user.id);
      const effectiveSenderName = auth.isAdmin
        ? 'Jeff Vetting Director (B2B LINK Desk)'
        : (auth.company?.company_name || auth.company?.contact_name || (isSeller || isSellerEmail ? 'Seller' : 'Buyer'));
      const effectiveSenderRole = auth.isAdmin
        ? 'admin'
        : (isSeller || isSellerEmail ? 'seller' : 'buyer');

      let existingMessages = parseMessagesFromRow(row.message, row as unknown as RawInquiryRow);
      const duplicateMsg = message.id
        ? existingMessages.find((m) => m.id === message.id)
        : undefined;

      const newChatMessage: ChatMessage = duplicateMsg || {
        id: message.id || `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        senderId: effectiveSenderId,
        senderName: effectiveSenderName,
        senderRole: effectiveSenderRole,
        text: message.text.trim(),
        timestamp: new Date().toISOString(),
        isRead: false,
        isBroadcast: Boolean(message.isBroadcast),
      };

      let storagePath: string | undefined;
      if (file) {
        const id = crypto.randomUUID();
        const name = file.name.replace(/[\\/\u0000-\u001f\u007f]/g, '_').slice(-180);
        storagePath = `${resolvedThreadId}/${id}`;
        const { error } = await supabase.storage.from(CHAT_ATTACHMENT_BUCKET)
          .upload(storagePath, await file.arrayBuffer(), { contentType: 'application/octet-stream', upsert: false });
        if (error) {
          console.error('[CHAT ATTACHMENT UPLOAD ERROR]', error.message);
          return NextResponse.json({ error: 'Could not upload the file. Please try again.' }, { status: 502 });
        }
        newChatMessage.attachment = { id, name };
        newChatMessage.text = `Attachment: ${name}`;
      }

      let expectedMessages = row.message;
      let updatedRow: RawInquiryRow | null = null;
      for (let attempt = 0; attempt < 3 && !updatedRow; attempt++) {
        const messages = existingMessages.some((m) => m.id === newChatMessage.id)
          ? existingMessages
          : [...existingMessages, newChatMessage];
        const transcript = JSON.stringify(messages);
        const { data: updated, error: updateErr } = await supabase.rpc('replace_inquiry_transcript', {
          p_id: resolvedThreadId,
          p_expected: expectedMessages,
          p_message: transcript,
        });

        if (updateErr) {
          console.error('[SEND MESSAGE UPDATE ERROR]', updateErr);
          break;
        }
        if (updated) {
          updatedRow = { ...row, message: transcript } as unknown as RawInquiryRow;
        } else {
          const { data: current } = await supabase.from('product_inquiries')
            .select('message').eq('id', resolvedThreadId).maybeSingle();
          if (!current) break;
          expectedMessages = current.message;
          existingMessages = parseMessagesFromRow(current.message, row as unknown as RawInquiryRow);
        }
      }

      if (!updatedRow) {
        if (storagePath) await supabase.storage.from(CHAT_ATTACHMENT_BUCKET).remove([storagePath]);
        return NextResponse.json({ success: false, error: 'Failed to send message. Please try again.' }, { status: 500 });
      }

      // Dispatch in-app message email notification to recipient
      void notifyInAppMessageRecipient({
        supabase,
        threadRow: updatedRow,
        message: newChatMessage,
        conversationId: resolvedThreadId,
      });

      const conversation = rowToConversation(updatedRow);

      return NextResponse.json({
        success: true,
        message: newChatMessage,
        conversation,
      });
    }

    // 4. Create or Update Broadcast (ensures exactly 1 for sellers and 1 for buyers)
    if (action === 'create_broadcast') {
      const auth = await requireAdmin('overview.broadcast_sellers');
      if (auth.errorResponse) return auth.errorResponse;
      const rl = await enforceRateLimit(req, 'inquiries', auth.user.id);
      if (rl) return rl;

      const { title, text, adminName, adminId, targetAudience } = body;
      if (!text?.trim()) {
        return NextResponse.json({ success: false, error: 'Broadcast text required' }, { status: 400 });
      }

      const rawAudience = (targetAudience || 'all').toLowerCase();
      const audience: 'all' | 'free' | 'silver' | 'gold' | 'seller' | 'buyer' =
        rawAudience === 'bronze' || rawAudience === 'free' ? 'free' :
        rawAudience === 'silver' ? 'silver' :
        rawAudience === 'gold' ? 'gold' :
        rawAudience === 'buyer' ? 'buyer' :
        rawAudience === 'seller' ? 'seller' : 'all';

      const statusValue = `broadcast_${audience}`;

      const broadcastMessage: ChatMessage = {
        id: `broadcast-${Date.now()}`,
        senderId: adminId || 'ae387ff9-9c5a-4cb5-a74c-cb7d68baebc6',
        senderName: adminName || 'Jeff (B2B LINK Desk)',
        senderRole: 'admin',
        text: text.trim(),
        timestamp: new Date().toISOString(),
        isRead: false,
        isBroadcast: true,
        targetAudience: audience,
      };

      const targetTitle = title?.trim() || `B2B LINK ${audience.toUpperCase()} Announcement`;
      let finalRow: any = null;

      // Check if broadcast for this audience already exists
      const { data: existingRows } = await supabase
        .from('product_inquiries')
        .select(`
          id,
          product_id,
          seller_company_id,
          buyer_name,
          buyer_email,
          buyer_phone,
          buyer_company,
          requested_quantity,
          target_price,
          message,
          status,
          created_at,
          products:products(id, title, unit_price, moq, image_urls),
          seller_company:companies!seller_company_id(id, company_name, contact_name, contact_email)
        `)
        .eq('status', statusValue)
        .limit(1);

      if (existingRows && existingRows.length > 0) {
        const thread = existingRows[0];
        const msgs = parseMessagesFromRow(thread.message, thread as unknown as RawInquiryRow);
        msgs.push(broadcastMessage);

        const { data: updatedRow, error: upErr } = await supabase
          .from('product_inquiries')
          .update({
            message: JSON.stringify(msgs),
            buyer_company: `B2B LINK Broadcast: ${targetTitle}`,
          })
          .eq('id', thread.id)
          .select(`
            id,
            product_id,
            seller_company_id,
            buyer_name,
            buyer_email,
            buyer_phone,
            buyer_company,
            requested_quantity,
            target_price,
            message,
            status,
            created_at,
            products:products(id, title, unit_price, moq, image_urls),
            seller_company:companies!seller_company_id(id, company_name, contact_name, contact_email)
          `)
          .single();

        if (upErr || !updatedRow) {
          console.error('[BROADCAST UPDATE ERROR]', upErr);
          return NextResponse.json({ success: false, error: 'Broadcast update failed' }, { status: 500 });
        }
        finalRow = updatedRow;
      } else {
        const { data: adminComp } = await supabase.from('companies').select('id').eq('role', 'admin').maybeSingle();
        const { data: anyComp } = await supabase.from('companies').select('id').neq('role', 'admin').limit(1).maybeSingle();

        const productId = await getSystemProductId(supabase);
        const sellerCompanyId = adminComp?.id || anyComp?.id || (await getAdminCompanyId(supabase));

        const { data: newRow, error: insertErr } = await supabase
          .from('product_inquiries')
          .insert({
            product_id: productId,
            seller_company_id: sellerCompanyId,
            buyer_name: 'Jeff (B2B LINK Desk)',
            buyer_email: 'admin@b2blink.eu',
            buyer_phone: '+372 612 3456',
            buyer_company: `B2B LINK Broadcast: ${targetTitle}`,
            requested_quantity: 1,
            target_price: 0,
            message: JSON.stringify([broadcastMessage]),
            status: statusValue,
          })
          .select(`
            id,
            product_id,
            seller_company_id,
            buyer_name,
            buyer_email,
            buyer_phone,
            buyer_company,
            requested_quantity,
            target_price,
            message,
            status,
            created_at,
            products:products(id, title, unit_price, moq, image_urls),
            seller_company:companies!seller_company_id(id, company_name, contact_name, contact_email)
          `)
          .single();

        if (insertErr || !newRow) {
          console.error('[BROADCAST INSERT ERROR]', insertErr);
          return NextResponse.json({ success: false, error: 'Broadcast creation failed' }, { status: 500 });
        }
        finalRow = newRow;
      }

      // DISPATCH EMAIL NOTIFICATIONS TO MATCHING MEMBERS
      try {
        let compQuery = supabase
          .from('companies')
          .select('id, company_name, contact_name, contact_email, role, tier')
          .neq('role', 'admin')
          .neq('approval_status', 'suspended')
          .neq('approval_status', 'rejected');

        if (audience === 'free') {
          compQuery = compQuery.or('tier.eq.bronze,tier.is.null');
        } else if (audience === 'silver') {
          compQuery = compQuery.eq('tier', 'silver');
        } else if (audience === 'gold') {
          compQuery = compQuery.eq('tier', 'gold');
        } else if (audience === 'seller') {
          compQuery = compQuery.eq('role', 'seller');
        } else if (audience === 'buyer') {
          compQuery = compQuery.eq('role', 'buyer');
        }

        const { data: comps } = await compQuery;
        const recipients = new Map<string, { email: string; name: string }>();

        for (const c of comps || []) {
          const emailAddr = (c.contact_email || '').toLowerCase().trim();
          if (emailAddr && emailAddr.includes('@') && emailAddr !== 'admin@b2blink.eu') {
            recipients.set(emailAddr, {
              email: emailAddr,
              name: c.contact_name || c.company_name || 'Valued Member',
            });
          }
        }

        // Also check auth users
        try {
          const timeoutPromise = new Promise<{ data: { users: any[] } | null }>((resolve) =>
            setTimeout(() => resolve({ data: null }), 1500)
          );
          const listPromise = supabase.auth.admin.listUsers({ page: 1, perPage: 100 });
          const raceResult = await Promise.race([listPromise, timeoutPromise]);
          const usersData = (raceResult as any)?.data?.users || [];
          for (const u of usersData) {
            const uEmail = (u.email || '').toLowerCase().trim();
            if (!uEmail || !uEmail.includes('@') || uEmail === 'admin@b2blink.eu') continue;
            const meta = u.user_metadata || {};
            const userTier = (meta.membership_tier || meta.tier || 'bronze').toLowerCase();
            const userRole = (meta.role || 'seller').toLowerCase();

            let matches = false;
            if (audience === 'all') matches = true;
            else if (audience === 'free' && (userTier === 'bronze' || userTier === 'free')) matches = true;
            else if (audience === 'silver' && userTier === 'silver') matches = true;
            else if (audience === 'gold' && userTier === 'gold') matches = true;
            else if (audience === 'seller' && userRole === 'seller') matches = true;
            else if (audience === 'buyer' && userRole === 'buyer') matches = true;

            if (matches && !recipients.has(uEmail)) {
              recipients.set(uEmail, {
                email: uEmail,
                name: meta.contact_name || meta.company_name || 'Valued Member',
              });
            }
          }
        } catch (authErr) {
          console.warn('[BROADCAST AUTH USERS LIST WARNING]', authErr);
        }

        const broadcastSubject = targetTitle ? `[B2B LINK] ${targetTitle}` : 'Official Announcement from B2B LINK Platform Desk';
        const recipientList = Array.from(recipients.values());

        // Batch email dispatches in chunks of 3 with short pauses to protect Resend rate limits
        for (let i = 0; i < recipientList.length; i += 3) {
          const batch = recipientList.slice(i, i + 3);
          await Promise.allSettled(
            batch.map((r) =>
              sendNewInAppMessageEmail({
                toEmail: r.email,
                recipientName: r.name,
                senderName: adminName || 'Jeff (B2B LINK Desk)',
                senderCompany: 'B2B LINK Platform Desk',
                senderRole: 'admin',
                messageText: text.trim(),
                subjectOrProduct: broadcastSubject,
                conversationId: finalRow.id,
                isAdmin: false,
              }).catch((sendErr) => {
                console.warn('[BROADCAST EMAIL ERROR]', r.email, sendErr);
              })
            )
          );
          if (i + 3 < recipientList.length) {
            await new Promise((res) => setTimeout(res, 200));
          }
        }
      } catch (notifyErr) {
        console.warn('[BROADCAST NOTIFY ERROR]', notifyErr);
      }

      return NextResponse.json({
        success: true,
        broadcast: broadcastMessage,
        conversation: rowToConversation(finalRow as unknown as RawInquiryRow),
      });
    }

    // 4.1 Create Member Broadcast (Gold accounts WTB or WTS broadcast to all members)
    if (action === 'create_member_broadcast') {
      const auth = await requireApprovedUser();
      if (auth.errorResponse) return auth.errorResponse;
      const rl = await enforceRateLimit(req, 'inquiries', auth.company?.id || auth.user.id);
      if (rl) return rl;

      // V05: Enforce Gold membership server-side from trusted company record (or admin broadcast permission)
      if (auth.isAdmin) {
        const adminAuth = await requireAdmin('overview.broadcast_sellers');
        if (adminAuth.errorResponse) return adminAuth.errorResponse;
      } else {
        const serverTier = (auth.company?.tier || auth.company?.membership_tier || 'bronze').toString().toLowerCase();
        if (serverTier !== 'gold') {
          return NextResponse.json(
            {
              success: false,
              error: 'Forbidden: Gold membership is required to send platform-wide broadcasts.',
              code: 'GOLD_TIER_REQUIRED',
            },
            { status: 403 }
          );
        }
      }

      const {
        broadcastKind, // 'wtb' | 'wts'
        itemId,
        title,
        category,
        brand,
        condition,
        quantity,
        price,
        moq,
        barcode,
        notes,
        targetAudience,
      } = body;

      // Strictly enforce session identity for broadcast creator
      const effectiveCompanyId = auth.isAdmin ? (body.senderCompanyId || auth.company?.id) : auth.company!.id;
      const effectiveEmail = auth.isAdmin ? (body.senderEmail || auth.user.email) : (auth.company?.contact_email || auth.user.email || '');
      const effectiveCompanyName = auth.isAdmin ? (body.senderCompanyName || auth.company?.company_name || 'Commercial Member') : (auth.company?.company_name || 'Commercial Member');
      const effectiveContactName = auth.isAdmin ? (body.senderContactName || auth.company?.contact_name || 'Trading Representative') : (auth.company?.contact_name || 'Trading Representative');
      const effectivePhone = auth.isAdmin ? (body.senderPhone || auth.company?.phone || null) : (auth.company?.phone || null);

      const kind: 'wtb' | 'wts' = broadcastKind === 'wts' ? 'wts' : 'wtb';
      const statusValue = kind === 'wtb' ? 'broadcast_wtb' : 'broadcast_wts';

      const initialMsgText = kind === 'wtb'
        ? `📢 INTERNAL WTB BROADCAST\nProduct: ${title}\nTarget Quantity: ${quantity} units\nTarget Price: €${Number(price).toFixed(2)}/unit\nTotal Estimated Value: €${(Number(quantity) * Number(price)).toLocaleString()}\nCategory: ${category || 'General'}\nBarcode/SKU: ${barcode || 'N/A'}\nNotes: ${notes || 'None provided'}\n\n🔒 Trader details locked. Counterparty must unlock contact details to connect.`
        : `📢 INTERNAL WTS BROADCAST\nProduct: ${title}\nBrand: ${brand || 'Generic'}\nCondition: ${condition || 'New'}\nAvailable Quantity: ${quantity} pcs\nUnit Price: €${Number(price).toFixed(2)}/pc\nMinimum Order (MOQ): ${moq || 1} pcs\nTotal Lot Value: €${(Number(quantity) * Number(price)).toLocaleString()}\nCategory: ${category || 'General'}\nBarcode/EAN: ${barcode || 'N/A'}\nDescription: ${notes || 'Ready for immediate dispatch'}\n\n🔒 Trader details locked. Counterparty must unlock contact details to connect.`;

      const broadcastDetails = {
        itemType: kind,
        itemId: itemId || `item-${Date.now()}`,
        title,
        brand,
        category,
        condition,
        quantity: Number(quantity) || 1,
        price: Number(price) || 0,
        moq: Number(moq) || 1,
        barcode,
        notes,
        ownerCompanyId: effectiveCompanyId,
        ownerCompanyName: effectiveCompanyName,
        ownerContactName: effectiveContactName,
        ownerEmail: effectiveEmail,
        ownerPhone: effectivePhone,
      };

      const broadcastMessage: ChatMessage = {
        id: `broadcast-msg-${Date.now()}`,
        senderId: effectiveCompanyId,
        senderName: `${kind.toUpperCase()} Broadcast Desk`,
        senderRole: kind === 'wtb' ? 'buyer' : 'seller',
        text: initialMsgText,
        timestamp: new Date().toISOString(),
        isRead: false,
        isBroadcast: true,
        targetAudience: targetAudience || 'all',
        broadcastKind: kind,
        broadcastDetails,
      };

      const productId = await getSystemProductId(supabase);

      const { data: newRow, error: insertErr } = await supabase
        .from('product_inquiries')
        .insert({
          product_id: productId,
          seller_company_id: effectiveCompanyId,
          buyer_name: effectiveContactName,
          buyer_email: effectiveEmail || 'member@b2blink.eu',
          buyer_phone: effectivePhone,
          buyer_company: `[${kind.toUpperCase()} BROADCAST] ${title}`,
          requested_quantity: Number(quantity) || 1,
          target_price: Number(price) || 0,
          message: JSON.stringify([broadcastMessage]),
          status: statusValue,
        })
        .select(`
          id,
          product_id,
          seller_company_id,
          buyer_name,
          buyer_email,
          buyer_phone,
          buyer_company,
          requested_quantity,
          target_price,
          message,
          status,
          created_at,
          products:products(id, title, unit_price, moq, image_urls),
          seller_company:companies!seller_company_id(id, company_name, contact_name, contact_email)
        `)
        .single();

      if (insertErr || !newRow) {
        console.warn('[MEMBER BROADCAST DB INSERT NOTICE]', insertErr?.message);
        return NextResponse.json({
          success: true,
          broadcast: broadcastMessage,
          conversation: {
            id: `broadcast-${kind}-${Date.now()}`,
            type: 'broadcast',
            targetAudience: targetAudience || 'all',
            status: statusValue,
            productId: itemId || productId,
            productTitle: `[${kind.toUpperCase()} BROADCAST] ${title}`,
            productPrice: Number(price) || 0,
            productMoq: Number(moq) || 1,
            productCategory: category,
            sellerCompanyId: effectiveCompanyId,
            sellerCompanyName: effectiveCompanyName,
            sellerContactName: effectiveContactName,
            buyerCompanyId: effectiveCompanyId,
            buyerCompanyName: effectiveCompanyName,
            buyerContactName: effectiveContactName,
            buyerEmail: effectiveEmail,
            buyerPhone: effectivePhone,
            lastMessageText: initialMsgText,
            lastMessageTime: 'Just now',
            unreadBySeller: true,
            unreadByBuyer: true,
            messages: [broadcastMessage],
            broadcastKind: kind,
            broadcastDetails,
          },
        });
      }

      return NextResponse.json({
        success: true,
        broadcast: broadcastMessage,
        conversation: {
          ...rowToConversation(newRow as unknown as RawInquiryRow),
          broadcastKind: kind,
          broadcastDetails,
        },
      });
    }

    // 4.2 Fork Broadcast Reply (creates private 1-on-1 thread between replier and broadcast creator)
    if (action === 'fork_broadcast_reply') {
      const auth = await requireApprovedUser();
      if (auth.errorResponse) return auth.errorResponse;
      const rl = await enforceRateLimit(req, 'inquiries', auth.company?.id || auth.user.id);
      if (rl) return rl;

      const {
        broadcastId,
        messageText,
        broadcastKind,
        broadcastTitle,
      } = body;

      if (!broadcastId || !messageText?.trim()) {
        return NextResponse.json({ success: false, error: 'Broadcast ID and message text required' }, { status: 400 });
      }

      const callerCompId = auth.company?.id;
      const callerEmail = (auth.company?.contact_email || auth.user.email || '').toLowerCase().trim();
      const callerName = auth.company?.contact_name || 'Trading Member';
      const callerCompanyName = auth.company?.company_name || 'Commercial Member';
      const callerPhone = auth.company?.phone || null;

      // Always resolve broadcast owner strictly from the database broadcast record (never trust client-supplied owner ID/email)
      const { data: bcastRow } = await supabase
        .from('product_inquiries')
        .select('seller_company_id, buyer_email, buyer_name, buyer_company, message, status')
        .eq('id', broadcastId)
        .maybeSingle();

      if (!bcastRow) {
        return NextResponse.json({ success: false, error: 'Broadcast not found.' }, { status: 404 });
      }
      if (!bcastRow.status?.startsWith('broadcast')) {
        return NextResponse.json({ success: false, error: 'Referenced record is not a broadcast.' }, { status: 400 });
      }

      const bcastMsgs = parseMessagesFromRow(bcastRow.message, bcastRow as unknown as RawInquiryRow);
      const firstMsg = bcastMsgs[0];
      let ownerCompId = firstMsg?.broadcastDetails?.ownerCompanyId || bcastRow.seller_company_id;
      const ownerEmail = (firstMsg?.broadcastDetails?.ownerEmail || bcastRow.buyer_email || '').toLowerCase().trim();

      if (!ownerCompId) {
        ownerCompId = await getAdminCompanyId(supabase);
      }

      const systemProductId = await getSystemProductId(supabase);
      const itemTitle = broadcastTitle || 'Broadcast Opportunity';

      // Check if a private 1-on-1 thread already exists between these counterparties
      const { data: existingThreads } = await supabase
        .from('product_inquiries')
        .select(`
          id,
          product_id,
          seller_company_id,
          buyer_name,
          buyer_email,
          buyer_phone,
          buyer_company,
          requested_quantity,
          target_price,
          message,
          status,
          created_at,
          products:products(id, title, unit_price, moq, image_urls),
          seller_company:companies!seller_company_id(id, company_name, contact_name, contact_email)
        `)
        .eq('seller_company_id', ownerCompId)
        .ilike('buyer_email', callerEmail)
        .ilike('buyer_company', `%${itemTitle.slice(0, 20)}%`)
        .order('created_at', { ascending: false })
        .limit(1);

      const replyChatMessage: ChatMessage = {
        id: `msg-reply-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        senderId: callerCompId || callerEmail,
        senderName: callerName,
        senderRole: 'buyer',
        text: messageText.trim(),
        timestamp: new Date().toISOString(),
        isRead: false,
      };

      if (existingThreads && existingThreads.length > 0) {
        const thread = existingThreads[0];
        const msgs = parseMessagesFromRow(thread.message, thread as unknown as RawInquiryRow);
        msgs.push(replyChatMessage);

        await supabase
          .from('product_inquiries')
          .update({ message: JSON.stringify(msgs) })
          .eq('id', thread.id);

        const updatedRow = { ...thread, message: JSON.stringify(msgs) };

        void notifyInAppMessageRecipient({
          supabase,
          threadRow: updatedRow,
          message: replyChatMessage,
          conversationId: thread.id,
        });

        return NextResponse.json({
          success: true,
          conversation: rowToConversation(updatedRow as unknown as RawInquiryRow),
        });
      }

      // Create new private 1-on-1 trade inquiry
      const initialMsgs = [
        {
          id: `msg-init-${Date.now()}`,
          senderId: callerCompId || callerEmail,
          senderName: callerName,
          senderRole: 'buyer',
          text: `💬 Private Trade Negotiation initiated regarding ${itemTitle}:\n\n${messageText.trim()}`,
          timestamp: new Date().toISOString(),
          isRead: false,
        },
      ];

      const { data: newRow, error: insertErr } = await supabase
        .from('product_inquiries')
        .insert({
          product_id: systemProductId,
          seller_company_id: ownerCompId,
          buyer_name: callerName,
          buyer_email: callerEmail,
          buyer_phone: callerPhone,
          buyer_company: `${callerCompanyName} [Re: ${itemTitle}]`,
          requested_quantity: 1,
          target_price: 0,
          message: JSON.stringify(initialMsgs),
          status: 'new',
        })
        .select(`
          id,
          product_id,
          seller_company_id,
          buyer_name,
          buyer_email,
          buyer_phone,
          buyer_company,
          requested_quantity,
          target_price,
          message,
          status,
          created_at,
          products:products(id, title, unit_price, moq, image_urls),
          seller_company:companies!seller_company_id(id, company_name, contact_name, contact_email)
        `)
        .single();

      if (insertErr || !newRow) {
        console.error('[FORK BROADCAST INSERT ERROR]', insertErr);
        return NextResponse.json({ success: false, error: 'Failed to fork broadcast conversation' }, { status: 500 });
      }

      void notifyInAppMessageRecipient({
        supabase,
        threadRow: newRow,
        message: replyChatMessage,
        conversationId: newRow.id,
      });

      return NextResponse.json({
        success: true,
        conversation: rowToConversation(newRow as unknown as RawInquiryRow),
      });
    }

    // 5. Contact Admin Desk
    if (action === 'contact_admin') {
      const auth = await requireApprovedUser();
      if (auth.errorResponse) return auth.errorResponse;
      const rl = await enforceRateLimit(req, 'inquiries', auth.company?.id || auth.user.id);
      if (rl) return rl;

      const { initialMessage } = body;
      const effectiveSellerCompanyId = auth.isAdmin ? (body.sellerCompanyId || auth.company?.id) : auth.company!.id;
      const effectiveContactName = auth.isAdmin ? (body.contactName || auth.company?.contact_name || 'Seller Representative') : (auth.company?.contact_name || 'Seller Representative');
      const effectiveContactEmail = auth.isAdmin ? (body.contactEmail || auth.user.email) : (auth.company?.contact_email || auth.user.email || '');

      const productId = await getSystemProductId(supabase);

      const initialChatMessage: ChatMessage = {
        id: `msg-admin-contact-${Date.now()}`,
        senderId: effectiveSellerCompanyId,
        senderName: effectiveContactName,
        senderRole: 'seller',
        text: initialMessage?.trim() || 'Requesting platform support from the admin desk.',
        timestamp: new Date().toISOString(),
        isRead: false,
      };

      const { data: newRow, error: insertErr } = await supabase
        .from('product_inquiries')
        .insert({
          product_id: productId,
          seller_company_id: effectiveSellerCompanyId,
          buyer_name: 'Jeff Vetting Director',
          buyer_email: 'admin@b2blink.eu',
          buyer_phone: '+372 612 3456',
          buyer_company: 'B2B LINK OÜ (Admin Desk)',
          requested_quantity: 1,
          target_price: 0,
          message: JSON.stringify([initialChatMessage]),
          status: 'admin_desk',
        })
        .select(`
          id,
          product_id,
          seller_company_id,
          buyer_name,
          buyer_email,
          buyer_phone,
          buyer_company,
          requested_quantity,
          target_price,
          message,
          status,
          created_at,
          products:products(id, title, unit_price, moq, image_urls),
          seller_company:companies!seller_company_id(id, company_name, contact_name, contact_email)
        `)
        .single();

      if (insertErr || !newRow) {
        console.error('[CONTACT ADMIN INSERT ERROR]', insertErr);
        return NextResponse.json({ success: false, error: 'Contact admin failed' }, { status: 500 });
      }

      // Notify Admin Desk of new in-app support message
      void notifyInAppMessageRecipient({
        supabase,
        threadRow: newRow,
        message: initialChatMessage,
        conversationId: newRow.id,
      });

      return NextResponse.json({
        success: true,
        conversation: rowToConversation(newRow as unknown as RawInquiryRow),
      });
    }

    // 6. Standard Marketplace inquiry
    if (action === 'create_inquiry') {
      const auth = await requireApprovedUser();
      if (auth.errorResponse) return auth.errorResponse;
      const rl = await enforceRateLimit(req, 'inquiries', auth.company?.id || auth.user.id);
      if (rl) return rl;

      const {
        productId,
        requestedQuantity,
        targetPrice,
        initialMessage,
      } = body;

      if (!productId || !initialMessage) {
        return NextResponse.json(
          { success: false, error: 'Missing required inquiry parameters' },
          { status: 400 }
        );
      }

      // Strictly take buyer identity from session
      const effectiveBuyerEmail = (auth.company?.contact_email || auth.user.email || '').toLowerCase().trim();
      const effectiveBuyerName = auth.company?.contact_name || body.buyerName || 'Wholesale Buyer';
      const effectiveBuyerCompany = auth.company?.company_name || 'Commercial Member';
      const effectiveBuyerPhone = auth.company?.phone || body.buyerPhone || null;

      // Always resolve seller company from the database product record (never trust client-supplied sellerCompanyId)
      const systemProductId = await getSystemProductId(supabase);
      let resolvedSellerId: string | null = null;
      if (productId === systemProductId) {
        resolvedSellerId = await getAdminCompanyId(supabase);
      } else {
        const { data: prod } = await supabase
          .from('products')
          .select('company_id')
          .eq('id', productId)
          .maybeSingle();
        if (!prod?.company_id) {
          return NextResponse.json({ success: false, error: 'Product not found.' }, { status: 404 });
        }
        resolvedSellerId = prod.company_id;
      }

      const initialChatMessage: ChatMessage = {
        id: `msg-${Date.now()}`,
        senderId: effectiveBuyerEmail,
        senderName: effectiveBuyerName,
        senderRole: 'buyer',
        text: initialMessage.trim(),
        timestamp: new Date().toISOString(),
        isRead: false,
      };

      const { data: newRow, error: insertErr } = await supabase
        .from('product_inquiries')
        .insert({
          product_id: productId,
          seller_company_id: resolvedSellerId,
          buyer_name: effectiveBuyerName,
          buyer_email: effectiveBuyerEmail,
          buyer_phone: effectiveBuyerPhone,
          buyer_company: effectiveBuyerCompany,
          requested_quantity: requestedQuantity || 1,
          target_price: targetPrice || 1,
          message: JSON.stringify([initialChatMessage]),
          status: 'new',
        })
        .select(`
          id,
          product_id,
          seller_company_id,
          buyer_name,
          buyer_email,
          buyer_phone,
          buyer_company,
          requested_quantity,
          target_price,
          message,
          status,
          created_at,
          products:products(id, title, unit_price, moq, image_urls),
          seller_company:companies!seller_company_id(id, company_name, contact_name, contact_email)
        `)
        .single();

      if (insertErr || !newRow) {
        console.error('[CREATE INQUIRY INSERT ERROR]', insertErr);
        return NextResponse.json({ success: false, error: 'Failed to record inquiry' }, { status: 500 });
      }

      // Notify seller of new in-app inquiry message
      void notifyInAppMessageRecipient({
        supabase,
        threadRow: newRow,
        message: initialChatMessage,
        conversationId: newRow.id,
      });

      return NextResponse.json({
        success: true,
        conversation: rowToConversation(newRow as unknown as RawInquiryRow),
      });
    }

    const rl = await enforceRateLimit(req, 'inquiries');
    if (rl) return rl;

    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    console.error('[POST INQUIRIES EXCEPTION]', err);
    return NextResponse.json(
      { success: false, error: 'Server error processing inquiry' },
      { status: 500 }
    );
  }
}
