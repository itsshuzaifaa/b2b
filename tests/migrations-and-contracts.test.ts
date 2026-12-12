import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('V20: Supabase migrations are ordered, unique by prefix, and include baseline core tables', () => {
  const migDir = path.join(ROOT, 'supabase', 'migrations');
  const files = fs
    .readdirSync(migDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  assert.equal(files[0], '20261108_baseline_core_schema.sql');
  assert.equal(files.includes('20261109_normalize_company_approval_status.sql'), true);
  assert.equal(files.includes('20261212_atomic_account_deletion.sql'), true);
  assert.equal(files.includes('20261212_create_contact_unlocks.sql'), true);

  const baseline = readProjectFile('supabase/migrations/20261108_baseline_core_schema.sql');
  for (const table of [
    'public.companies',
    'public.categories',
    'public.products',
    'public.wtb_requests',
    'public.product_inquiries',
    'public.quotations',
    'public.wtb_notifications_queue',
    'public.admins',
  ]) {
    assert.equal(
      baseline.includes(`CREATE TABLE IF NOT EXISTS ${table}`),
      true,
      `Baseline missing CREATE TABLE IF NOT EXISTS ${table}`
    );
  }
  assert.equal(baseline.includes('CONSTRAINT uq_products_company_barcode UNIQUE (company_id, barcode_or_sku)'), true);
});

test('V07 & V09: Atomic RPC migrations preserve SECURITY DEFINER, search_path, and service_role grants', () => {
  const deleteSql = readProjectFile('supabase/migrations/20261212_atomic_account_deletion.sql');
  assert.equal(deleteSql.includes('SECURITY DEFINER'), true);
  assert.equal(deleteSql.includes('SET search_path = public, pg_temp'), true);
  assert.equal(
    deleteSql.includes('REVOKE ALL ON FUNCTION public.delete_account_atomic(uuid[], uuid[], text[]) FROM PUBLIC, anon, authenticated;'),
    true
  );
  assert.equal(
    deleteSql.includes('GRANT EXECUTE ON FUNCTION public.delete_account_atomic(uuid[], uuid[], text[]) TO service_role;'),
    true
  );

  const unlockSql = readProjectFile('supabase/migrations/20261212_create_contact_unlocks.sql');
  assert.equal(unlockSql.includes('UNIQUE (company_id, target_type, target_id)'), true);
  assert.equal(unlockSql.includes('FOR UPDATE'), true);
  assert.equal(unlockSql.includes('SECURITY DEFINER'), true);
  assert.equal(unlockSql.includes('SET search_path = public, pg_temp'), true);
  assert.equal(
    unlockSql.includes('REVOKE ALL ON FUNCTION public.unlock_contact_atomic(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;'),
    true
  );
  assert.equal(
    unlockSql.includes('GRANT EXECUTE ON FUNCTION public.unlock_contact_atomic(uuid, uuid, text, text) TO service_role;'),
    true
  );
});

test('V06 & V17: OAuth redirect guard and DashboardLayout profile/avatar protections remain intact', () => {
  const callback = readProjectFile('src/app/auth/callback/route.ts');
  assert.equal(callback.includes("startsWith('//')"), true);
  assert.equal(callback.includes("startsWith('/\\\\')"), true);

  const layout = readProjectFile('src/app/dashboard/layout.tsx');
  assert.equal(layout.includes("item.href !== '/dashboard/profile'"), true);
  assert.equal(layout.includes("pathname === '/dashboard/profile'"), true);
  assert.equal(layout.includes('<Image src={company.website}'), false);
});

test('V22: Unused src/lib/redis.ts and 6 dead components remain removed and useTradingBoardSync cleans up', () => {
  const removed = [
    'src/lib/redis.ts',
    'src/components/landing/ContactSection.tsx',
    'src/components/landing/FaqSection.tsx',
    'src/components/landing/LiveInventorySection.tsx',
    'src/components/landing/ProductSlider.tsx',
    'src/components/layout/DemoRoleFloatingWidget.tsx',
    'src/components/messaging/LiveMessagePopup.tsx',
  ];
  for (const file of removed) {
    assert.equal(fs.existsSync(path.join(ROOT, file)), false, `${file} should remain removed`);
  }

  const hook = readProjectFile('src/lib/hooks/useTradingBoardSync.ts');
  assert.equal(hook.includes('removeEventListener'), true);
  assert.equal(hook.includes('clearTimeout'), true);
});
