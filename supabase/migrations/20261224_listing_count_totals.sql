-- Aggregate listing counts in Postgres instead of transferring every listing
-- to the admin API. This function is only available to the server role.
create or replace function public.listing_count_totals()
returns table (kind text, owner_key text, listing_count bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select 'wts'::text, company_id::text, count(*)
  from public.products
  where company_id is not null
  group by company_id
  union all
  select 'wtb_user'::text, buyer_user_id::text, count(*)
  from public.wtb_requests
  where buyer_user_id is not null
  group by buyer_user_id
  union all
  select 'wtb_email'::text, lower(btrim(buyer_email)), count(*)
  from public.wtb_requests
  where buyer_email is not null and btrim(buyer_email) <> ''
  group by lower(btrim(buyer_email));
$$;

revoke all on function public.listing_count_totals() from public, anon, authenticated;
grant execute on function public.listing_count_totals() to service_role;
