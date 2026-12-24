# Reducing Supabase load and HTTP 504 errors

## Findings

Production Auth logs contained HTTP 504 responses with `deadline exceeded` on both `/token` and `/user`. The sampled errors establish an Auth timeout. They do not establish the underlying cause of the timeout.

The memory chart shows Linux committed memory, including allocations that may not have been physically used. Compare it with the commit limit, actual RAM usage and swap. The application cannot guarantee a fixed memory ceiling on shared managed infrastructure.

The production query statistics showed about 38,000 calls to the most expensive inquiry query and about 797,000 calls to a product-owner query. These are cumulative counters since the statistics were reset, not daily rates. The database also recorded 61 GB of temporary writes cumulatively. No out-of-memory event was established from the sampled logs.

## Changes

- Verify signed claims on protected page requests and read-only member endpoints. Continue checking current company approval in the database and use the full user check for admin access and writes.
- Limit password sign-in waits and return a retry message when Auth is unavailable.
- Coalesce overlapping message syncs, pause polling in hidden tabs and back off after failures.
- Filter stock matching to relevant inventory and use a candidate index before the existing matching rules.
- Aggregate listing counts in Postgres through the service-role-only `listing_count_totals()` function. The migration is idempotent. It was applied directly to the configured production database and may still need to be recorded in the migration history during normal deployment.

## Rollout and monitoring

1. Review and deploy the application changes through the normal release process. The database function alone does not change the running application.
2. Watch Auth and PostgREST 5xx responses, Vercel function duration and 504s, database CPU, actual RAM, swap and the memory commitment chart. Compare the same periods before and after release.
3. Aim for at least 20% headroom below the displayed commit limit as an alerting target. Investigate sustained increases, any swap growth or recurring 504s. This target is not a provider guarantee.
4. Recheck `pg_stat_statements` calls and total execution time after a comparable traffic period. Check active sessions and blockers before changing indexes or pool settings. Keep database logs free of credentials and personal data.
5. If Auth still times out with lower request volume, collect timestamps and request IDs for Supabase support. Consider a larger compute size if sustained physical memory or CPU pressure is confirmed. Review cost before upgrading.

## Verification

The local production build and TypeScript checks passed. Disposable buyer and seller accounts each returned the expected stock match, and the records were removed. The listing-count RPC responded for the service role and denied anonymous access. Check live error rates and memory after deployment to establish whether the changes meet the target.
