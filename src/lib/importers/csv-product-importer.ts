'use server';

import Papa from 'papaparse';
import { createAdminClient } from '@/lib/supabase/server';
import { requireApprovedUser } from '@/lib/auth/guards';
import type { MembershipTier, ProductStatus } from '@/types/database';
import {
  processBatchMatchesForProducts,
} from '@/lib/matching/match-service';

export interface CsvRowError {
  row: number;
  message: string;
}

export interface CsvImportResult {
  success: boolean;
  totalProcessed: number;
  insertedCount: number;
  errors: CsvRowError[];
}

interface RawCsvProductRow {
  title?: string;
  category_slug?: string;
  barcode_or_sku?: string;
  condition?: string;
  unit_price?: string | number;
  quantity_available?: string | number;
  moq?: string | number;
  description?: string;
  images?: string;
}

/**
 * Normalizes CSV headers to standard column keys.
 */
function normalizeHeader(rawHeader: string): string {
  const cleaned = rawHeader.trim().toLowerCase().replace(/[\s\-_]+/g, '_');
  switch (cleaned) {
    case 'title':
    case 'product_name':
    case 'name':
      return 'title';
    case 'category_slug':
    case 'category':
    case 'niche':
      return 'category_slug';
    case 'barcode_or_sku':
    case 'barcode':
    case 'sku':
    case 'upc':
    case 'ean':
      return 'barcode_or_sku';
    case 'condition':
    case 'grade':
      return 'condition';
    case 'unit_price':
    case 'price':
    case 'cost':
      return 'unit_price';
    case 'quantity_available':
    case 'quantity':
    case 'qty':
    case 'stock':
      return 'quantity_available';
    case 'moq':
    case 'min_order':
    case 'minimum_order_quantity':
      return 'moq';
    case 'description':
    case 'details':
      return 'description';
    case 'images':
    case 'image_urls':
      return 'images';
    default:
      return cleaned;
  }
}

/**
 * Imports and validates bulk product CSV data for a specific seller company.
 * 
 * Rules enforced:
 * 1. Seller must have approval_status = 'approved'.
 * 2. 'bronze' tier is rejected immediately ("CSV upload requires Silver or Gold tier.").
 * 3. 'silver' tier verifies (current_active_products + rows_count) <= 50.
 * 4. Required columns: title, category_slug, barcode_or_sku, unit_price, quantity_available, moq.
 * 5. Duplicate barcodes within CSV are detected and flagged.
 */
export async function importProductsFromCsv({
  companyId,
  csvContent,
}: {
  companyId: string;
  csvContent: string;
}): Promise<CsvImportResult> {
  const auth = await requireApprovedUser();
  if (auth.errorResponse || !auth.user) {
    const errorMsg = auth.errorResponse?.status === 401 ? 'Unauthorized: Authentication required.' : 'Forbidden: Account not approved.';
    return {
      success: false,
      totalProcessed: 0,
      insertedCount: 0,
      errors: [{ row: 0, message: errorMsg }],
    };
  }

  // Non-admins can ONLY import for their own authenticated company
  const effectiveCompanyId = auth.isAdmin ? (companyId || auth.company?.id) : auth.company!.id;
  if (!effectiveCompanyId) {
    return {
      success: false,
      totalProcessed: 0,
      insertedCount: 0,
      errors: [{ row: 0, message: 'No registered company found.' }],
    };
  }

  const errors: CsvRowError[] = [];
  const admin = createAdminClient();

  // 1. Verify Company & Vetting Status
  const { data: company, error: companyError } = await admin
    .from('companies')
    .select('id, company_name, tier, approval_status')
    .eq('id', effectiveCompanyId)
    .single();

  if (companyError || !company) {
    return {
      success: false,
      totalProcessed: 0,
      insertedCount: 0,
      errors: [{ row: 0, message: 'Seller company record not found.' }],
    };
  }

  if (company.approval_status !== 'approved') {
    return {
      success: false,
      totalProcessed: 0,
      insertedCount: 0,
      errors: [{ row: 0, message: 'Only approved sellers can upload products.' }],
    };
  }

  // 2. Verify Membership Tier Permissions (Administrators bypass all tier restrictions; only Gold members can use CSV)
  const tier: MembershipTier = ((company as any).tier || (company as any).membership_tier || 'bronze') as MembershipTier;
  if (!auth.isAdmin && tier !== 'gold') {
    return {
      success: false,
      totalProcessed: 0,
      insertedCount: 0,
      errors: [{ row: 0, message: 'Bulk CSV uploads are exclusive to Gold members via Admin Concierge.' }],
    };
  }

  // 3. Convert input to string
  const rawCsvString = csvContent;

  if (!rawCsvString.trim()) {
    return {
      success: false,
      totalProcessed: 0,
      insertedCount: 0,
      errors: [{ row: 0, message: 'CSV file is empty.' }],
    };
  }

  // 4. Parse CSV via PapaParse
  const parseResult = Papa.parse<RawCsvProductRow>(rawCsvString, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: normalizeHeader,
  });

  if (parseResult.errors && parseResult.errors.length > 0) {
    for (const parseErr of parseResult.errors) {
      errors.push({
        row: (parseErr.row ?? 0) + 1,
        message: `CSV Syntax error: ${parseErr.message}`,
      });
    }
  }

  const rows = parseResult.data;
  const totalProcessed = rows.length;

  if (totalProcessed === 0) {
    return {
      success: false,
      totalProcessed: 0,
      insertedCount: 0,
      errors: [{ row: 0, message: 'No valid data rows found in CSV.' }],
    };
  }

  // 5. Tier Quota Check for Silver (Administrators bypass listing count quotas)
  if (!auth.isAdmin && tier === 'silver') {
    const { count: activeCount, error: countError } = await admin
      .from('products')
      .select('*', { count: 'exact', head: true })
      .eq('company_id', effectiveCompanyId)
      .eq('status', 'active');

    if (countError) {
      return {
        success: false,
        totalProcessed,
        insertedCount: 0,
        errors: [{ row: 0, message: `Failed to query active product count: ${countError.message}` }],
      };
    }

    const currentActive = activeCount ?? 0;
    if (currentActive + totalProcessed > 50) {
      return {
        success: false,
        totalProcessed,
        insertedCount: 0,
        errors: [
          {
            row: 0,
            message: `Silver tier limit exceeded. Currently active: ${currentActive}, CSV rows: ${totalProcessed}. Maximum allowed active products is 50.`,
          },
        ],
      };
    }
  }

  // Pre-fetch categories for slug/name to UUID mapping
  const { data: dbCategories } = await admin.from('categories').select('id, name, slug');
  const defaultCategoryId = dbCategories?.[0]?.id;
  const categoryMap = new Map<string, string>();
  if (dbCategories) {
    for (const c of dbCategories) {
      if (c.slug) categoryMap.set(c.slug.toLowerCase().trim(), c.id);
      if (c.name) categoryMap.set(c.name.toLowerCase().trim(), c.id);
    }
  }

  // 6. Row-by-Row Validation & Duplicate Barcode Check
  const seenBarcodes = new Map<string, number>();
  const validProductsToInsert: Array<{
    company_id: string;
    category_id: string;
    title: string;
    description: string | null;
    barcode_or_sku: string | null;
    unit_price: number;
    quantity_available: number;
    moq: number;
    status: ProductStatus;
    is_hot: boolean;
    image_urls: string[];
  }> = [];

  for (let i = 0; i < rows.length; i++) {
    const rowNum = i + 2; // +1 for 0-index, +1 for header row
    const row = rows[i];

    // Validate Required Fields
    const title = row.title?.trim();
    if (!title) {
      errors.push({ row: rowNum, message: 'Missing required field: "title".' });
    }

    const categorySlug = row.category_slug?.trim();
    if (!categorySlug) {
      errors.push({ row: rowNum, message: 'Missing required field: "category_slug".' });
    }

    const barcodeOrSku = row.barcode_or_sku?.trim();
    const rowCondition = (row.condition || 'New').trim();
    if (!barcodeOrSku) {
      errors.push({ row: rowNum, message: 'Missing required field: "barcode_or_sku".' });
    } else {
      // Duplicate barcode check within file, allowing differences in condition
      const normalizedBarcode = barcodeOrSku.toUpperCase();
      const normalizedCondition = rowCondition.toLowerCase();
      const dedupeKey = `${normalizedBarcode}:::${normalizedCondition}`;

      if (seenBarcodes.has(dedupeKey)) {
        const originalRow = seenBarcodes.get(dedupeKey)!;
        errors.push({
          row: rowNum,
          message: `Duplicate barcode/SKU "${barcodeOrSku}" with identical condition "${rowCondition}" detected in CSV (first defined on row ${originalRow}).`,
        });
      } else {
        seenBarcodes.set(dedupeKey, rowNum);
      }
    }

    // Validate Numeric values
    const unitPrice = typeof row.unit_price === 'number' ? row.unit_price : parseFloat(row.unit_price ?? '');
    if (isNaN(unitPrice) || unitPrice <= 0) {
      errors.push({ row: rowNum, message: 'Invalid "unit_price": must be a positive number greater than 0.' });
    }

    const quantityAvailable =
      typeof row.quantity_available === 'number'
        ? row.quantity_available
        : parseInt(String(row.quantity_available ?? ''), 10);
    if (isNaN(quantityAvailable) || quantityAvailable < 0) {
      errors.push({ row: rowNum, message: 'Invalid "quantity_available": must be an integer >= 0.' });
    }

    const moq = typeof row.moq === 'number' ? row.moq : parseInt(String(row.moq ?? ''), 10);
    if (isNaN(moq) || moq < 1) {
      errors.push({ row: rowNum, message: 'Invalid "moq": minimum order quantity must be an integer >= 1.' });
    }

    // If row had errors, continue without adding to insert list
    const rowHasErrors = errors.some((e) => e.row === rowNum);
    if (rowHasErrors || !title || !categorySlug || !barcodeOrSku || isNaN(unitPrice) || isNaN(quantityAvailable) || isNaN(moq)) {
      continue;
    }

    // Parse images array if present
    let images: string[] = [];
    if (row.images) {
      images = row.images
        .split(/[;,|]/)
        .map((url) => url.trim())
        .filter(Boolean);
    }

    const descWithCondition = row.description?.trim()
      ? (rowCondition ? `${row.description.trim()} | Condition: ${rowCondition}` : row.description.trim())
      : (rowCondition ? `Condition: ${rowCondition}` : null);

    // Disambiguate barcode_or_sku for secondary conditions to satisfy Postgres unique_seller_barcode constraint
    const isNew = rowCondition.toLowerCase() === 'new';
    const conditionTag = rowCondition.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const safeDbBarcode = isNew ? barcodeOrSku : `${barcodeOrSku}-${conditionTag}`;

    // Resolve Category UUID
    let resolvedCategoryId = categoryMap.get(categorySlug.toLowerCase().trim());
    if (!resolvedCategoryId && dbCategories) {
      const match = dbCategories.find(
        (c) =>
          c.slug.toLowerCase().includes(categorySlug.toLowerCase().trim()) ||
          categorySlug.toLowerCase().trim().includes(c.slug.toLowerCase()) ||
          c.name.toLowerCase().includes(categorySlug.toLowerCase().trim()) ||
          categorySlug.toLowerCase().trim().includes(c.name.toLowerCase())
      );
      if (match) resolvedCategoryId = match.id;
    }
    if (!resolvedCategoryId) {
      resolvedCategoryId = defaultCategoryId;
    }

    if (!resolvedCategoryId) {
      errors.push({ row: rowNum, message: `Could not resolve category for "${categorySlug}".` });
      continue;
    }

    validProductsToInsert.push({
      company_id: effectiveCompanyId,
      category_id: resolvedCategoryId,
      title,
      description: descWithCondition,
      barcode_or_sku: safeDbBarcode,
      unit_price: unitPrice,
      quantity_available: quantityAvailable,
      moq,
      status: 'active',
      is_hot: false, // CSV uploads start non-hot; only gold tier can manually toggle
      image_urls: images.length > 0 ? images : ['https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800'],
    });
  }

  // 7. If there are validation errors, do not proceed with database insertion
  if (errors.length > 0) {
    return {
      success: false,
      totalProcessed,
      insertedCount: 0,
      errors,
    };
  }

  // 8. Insert valid products into Supabase (chunked in batches of 100 to support unlimited volume without payload limits)
  let insertedCount = 0;
  const CHUNK_SIZE = 100;
  for (let i = 0; i < validProductsToInsert.length; i += CHUNK_SIZE) {
    const chunk = validProductsToInsert.slice(i, i + CHUNK_SIZE);
    const { data: insertedData, error: insertError } = await admin
      .from('products')
      .insert(chunk as any)
      .select('id');

    if (insertError) {
      return {
        success: false,
        totalProcessed,
        insertedCount,
        errors: [{ row: 0, message: `Database insert failed: ${insertError.message}` }],
      };
    }
    insertedCount += insertedData ? insertedData.length : chunk.length;
  }

  // 9. Trigger automatic batch matching for newly imported products (consolidated single email)
  try {
    void processBatchMatchesForProducts(
      validProductsToInsert.map((prod) => ({
        company_id: prod.company_id,
        title: prod.title,
        brand: (prod as any).brand || null,
        barcode_or_sku: prod.barcode_or_sku,
        unit_price: prod.unit_price,
        quantity_available: prod.quantity_available,
        condition: (prod as any).condition || 'New',
        description: prod.description,
      }))
    );
  } catch (mErr) {
    console.warn('[CSV MATCH NOTICE]', mErr);
  }

  return {
    success: true,
    totalProcessed,
    insertedCount,
    errors: [],
  };
}
