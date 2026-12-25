import { NextRequest, NextResponse, after } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import {
  processBatchMatchesForProducts,
  processBatchMatchesForWtbs,
} from '@/lib/matching/match-service';
import { requireAdmin } from '@/lib/auth/guards';

export async function POST(req: NextRequest) {
  const auth = await requireAdmin('listings.bulk_upload');
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await req.json();
    const { companyId, email, companyName, products } = body;

    if (!companyId && !email && !companyName) {
      return NextResponse.json({ success: false, error: 'Seller company identifier or email is required.' }, { status: 400 });
    }
    if (!Array.isArray(products) || products.length === 0) {
      return NextResponse.json({ success: false, error: 'No products provided for import.' }, { status: 400 });
    }

    const admin = createAdminClient();

    // 1. Resolve target company in Supabase by ID only (no ilike)
    let comp: any = null;

    if (companyId) {
      const { data: byId } = await admin
        .from('companies')
        .select('id, user_id, approval_status, company_name, contact_name, phone, tier, contact_email')
        .eq('id', companyId)
        .maybeSingle();
      comp = byId;

      if (!comp) {
        const { data: byUserId } = await admin
          .from('companies')
          .select('id, user_id, approval_status, company_name, contact_name, phone, tier, contact_email')
          .eq('user_id', companyId)
          .maybeSingle();
        comp = byUserId;
      }
    }

    if (!comp || comp.tier !== 'gold' || comp.approval_status !== 'approved') {
      return NextResponse.json({ success: false, error: 'Bulk uploads require an approved Gold account.' }, { status: 403 });
    }
    const effectiveCompanyId = comp.id;

    // 4. Fetch categories to map category slugs or IDs
    const { data: dbCategories } = await admin.from('categories').select('id, slug, name');
    const defaultCategoryId = dbCategories?.[0]?.id;

    const isUuid = (val?: string | null) =>
      Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val));

    // 5. Partition rows into SELL listings (products) and BUY requirements (wtb_requests)
    const sellProducts = products.filter((p: any) => String(p.type || 'SELL').toUpperCase() !== 'BUY');
    const buyProducts = products.filter((p: any) => String(p.type || '').toUpperCase() === 'BUY');

    let insertedSellCount = 0;
    let insertedBuyCount = 0;

    // 6. Insert SELL products if any
    if (sellProducts.length > 0) {
      const seenBarcodesInBatch = new Map<string, number>();

      const preparedRows = sellProducts.map((item: any, idx: number) => {
        let catId = item.categoryId;
        if (!catId && item.category) {
          const itemCatLower = String(item.category).toLowerCase();
          const match = dbCategories?.find(
            (c) =>
              c.slug.toLowerCase() === itemCatLower ||
              c.name.toLowerCase() === itemCatLower ||
              itemCatLower.includes(c.slug.toLowerCase())
          );
          if (match) catId = match.id;
        }
        if (!catId) catId = defaultCategoryId;

        const rawBarcode = item.barcodeOrSku?.trim() || item.ean?.trim() || item.itemCode?.trim();
        let safeBarcode = rawBarcode && rawBarcode !== 'n/a' ? rawBarcode : `SKU-${Date.now()}-${idx}`;
        const rowCondition = (item.condition || '').trim();

        if (safeBarcode && safeBarcode !== 'n/a' && !safeBarcode.startsWith('SKU-')) {
          const barcodeKey = safeBarcode.toUpperCase();
          if (seenBarcodesInBatch.has(barcodeKey)) {
            const count = seenBarcodesInBatch.get(barcodeKey)! + 1;
            seenBarcodesInBatch.set(barcodeKey, count);
            const conditionTag = rowCondition ? rowCondition.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
            safeBarcode = `${safeBarcode}-${conditionTag || count}`;
          } else {
            seenBarcodesInBatch.set(barcodeKey, 1);
            if (rowCondition && rowCondition.toLowerCase() !== 'new') {
              const conditionTag = rowCondition.toUpperCase().replace(/[^A-Z0-9]/g, '');
              safeBarcode = `${safeBarcode}-${conditionTag}`;
            }
          }
        }

        const descBase = item.description?.trim() || `${item.brand || ''} ${item.title || ''}`.trim() || 'Wholesale Lot';
        const finalDescription = rowCondition && !descBase.toLowerCase().includes('condition:')
          ? `${descBase} | Condition: ${rowCondition}`
          : descBase;

        return {
          company_id: effectiveCompanyId,
          category_id: catId,
          title: item.title?.trim() || `Wholesale Item ${idx + 1}`,
          description: finalDescription,
          barcode_or_sku: safeBarcode,
          unit_price: Number(item.unitPrice) || 0,
          quantity_available: Number(item.quantityAvailable ?? item.available) || 0,
          moq: Number(item.moq) || 1,
          currency: 'EUR',
          status: 'active',
          is_hot: Boolean(item.isHot),
          image_urls:
            Array.isArray(item.images) && item.images.length > 0
              ? item.images
              : ['https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800'],
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
      });

      const { count, error } = await admin.from('products')
        .upsert(preparedRows as any, { onConflict: 'company_id,barcode_or_sku', count: 'exact' });
      if (error) {
        console.error('[ADMIN BULK CSV SELL INSERT ERROR]', error.message);
        return NextResponse.json({ success: false, error: 'Failed to import sell products' }, { status: 500 });
      }
      insertedSellCount = count ?? preparedRows.length;

      // Trigger automatic batch matching with open WTB requests using after() so serverless doesn't kill it
      const matchPayload = preparedRows.map((row) => ({
        company_id: row.company_id,
        title: row.title,
        barcode_or_sku: row.barcode_or_sku,
        unit_price: row.unit_price,
        quantity_available: row.quantity_available,
        condition: 'New',
        description: row.description,
      }));
      after(async () => {
        try {
          await processBatchMatchesForProducts(matchPayload);
        } catch (mErr) {
          console.warn('[ADMIN BULK MATCH SELL NOTICE]', mErr);
        }
      });
    }

    // 7. Insert BUY requirements if any
    if (buyProducts.length > 0) {
      const preparedWtbRows = buyProducts.map((item: any, idx: number) => {
        let catId = item.categoryId;
        if (!catId && item.category) {
          const itemCatLower = String(item.category).toLowerCase();
          const match = dbCategories?.find(
            (c) =>
              c.slug.toLowerCase() === itemCatLower ||
              c.name.toLowerCase() === itemCatLower ||
              itemCatLower.includes(c.slug.toLowerCase())
          );
          if (match) {
            catId = match.id;
          }
        }
        if (!catId) {
          catId = defaultCategoryId;
        }

        const rawBarcode = item.barcodeOrSku?.trim() || item.ean?.trim() || item.itemCode?.trim();
        const safeBarcode = rawBarcode && rawBarcode !== 'n/a' ? rawBarcode : null;
        const buyerUserId = comp.user_id && isUuid(comp.user_id) ? comp.user_id : null;

        return {
          buyer_user_id: buyerUserId,
          buyer_company: comp.company_name || companyName || 'Verified Procurement Partner',
          buyer_name: comp.contact_name || comp.company_name || 'Procurement Desk',
          buyer_email: comp.contact_email || email || 'procurement@b2blink.eu',
          buyer_phone: comp.phone || null,
          category_id: catId,
          product_name: item.title?.trim() || `Procurement Request ${idx + 1}`,
          barcode_or_sku: safeBarcode,
          target_quantity: Number(item.quantityAvailable ?? item.available ?? item.targetQuantity) || 1,
          target_price: Number(item.unitPrice ?? item.targetPrice) || 0,
          delivery_deadline: null,
          notes: item.description?.trim() || `${item.brand || ''} ${item.title || ''} | Condition: ${item.condition || 'New'} | Delivery: ${item.location || 'EU'}`.trim(),
          status: 'open',
          created_at: new Date().toISOString(),
        };
      });

      // Bound the write time and reuse IDs if the acknowledgement is lost.
      for (let offset = 0; offset < preparedWtbRows.length; offset += 100) {
        const rows = preparedWtbRows.slice(offset, offset + 100).map(row => ({ ...row, id: crypto.randomUUID() }));
        const write = () => admin.from('wtb_requests').upsert(rows as any, { onConflict: 'id', ignoreDuplicates: true });
        let result = await write();
        if (result.error && !result.status) result = await write();
        if (result.error) {
          return NextResponse.json({
            success: false, count: insertedBuyCount + insertedSellCount,
            error: `Import interrupted. Confirmed ${insertedBuyCount} buy requests. Check the catalog before retrying.`,
          }, { status: 500 });
        }
        insertedBuyCount += rows.length;
      }

      // Trigger automatic batch matching with active WTS inventory using after()
      const wtbMatchPayload = preparedWtbRows.map((row) => ({
        buyer_user_id: row.buyer_user_id,
        buyer_company: row.buyer_company,
        buyer_name: row.buyer_name,
        buyer_email: row.buyer_email,
        buyer_phone: row.buyer_phone,
        product_name: row.product_name,
        target_quantity: row.target_quantity,
        target_price: row.target_price,
        barcode_or_sku: row.barcode_or_sku,
        notes: row.notes,
      }));
      after(async () => {
        try {
          await processBatchMatchesForWtbs(wtbMatchPayload);
        } catch (mErr) {
          console.warn('[ADMIN BULK MATCH BUY NOTICE]', mErr);
        }
      });
    }

    return NextResponse.json({
      success: true,
      count: insertedSellCount + insertedBuyCount,
      sellCount: insertedSellCount,
      buyCount: insertedBuyCount,
    });
  } catch (err) {
    console.error('[ADMIN BULK CSV EXCEPTION]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to import bulk products' },
      { status: 500 }
    );
  }
}
