# B2B LINK monitoring

## What is included

- The super-admin System Health page at `/site-admin/system-health` shows Supabase Auth and database API availability, response times and recent Sentry issues when configured.
- `/api/health` checks that the application can respond. `/api/health/ready` also checks Supabase Auth and a small read from the database API. It returns HTTP 503 when either check fails.
- Service checks have a three-second timeout and a 30-second cache. The visible admin page refreshes every minute. Supabase metrics are cached for one minute per instance. CPU usage requires two consecutive readings from the same instance.
- Sentry can capture uncaught errors and selected handled failures in sign-in, messaging and matching. It cannot automatically detect every bug or verify the full user journey.
- Tracing samples all development requests and 10% of production requests. Service failures also produce structured logs with a fixed operation name. Session Replay is off to avoid recording private marketplace activity.

## Current connection

The `b2b-link` project in the `upshift-creative` organization is connected in the ignored local environment file. A local test error was received by Sentry. The enabled alert `B2B LINK - new and regressed errors` targets the signed-in user's email for new and regressed issues across environments. Email receipt still needs confirmation in the recipient's inbox.

Production has not been deployed or configured by this setup. Add the project's DSN as `NEXT_PUBLIC_SENTRY_DSN` in Vercel Production before deploying. The local environment file is not shipped. Configure a build-time Sentry auth token for source-map uploads if you want readable production source context. Keep the token private.

## Enable notifications

1. In Vercel, add `NEXT_PUBLIC_SENTRY_DSN` to the Production environment using the project's DSN from [Sentry](https://sentry.io/organizations/upshift-creative/settings/projects/b2b-link/). Redeploy when ready. The DSN is public by design.
2. Check the existing issue alert and confirm email receipt. Sentry alerts and quotas depend on your plan.
3. For independent uptime checks, create two HTTP monitors in [Better Stack Uptime](https://betterstack.com/docs/uptime/monitoring-start/) for the production URLs below. Select a check interval supported by your plan, configure email notifications and recovery notifications, and verify the contact. Alert after repeated failures to reduce false alarms.
   - `https://b2b-eight-gilt.vercel.app/api/health`
   - `https://b2b-eight-gilt.vercel.app/api/health/ready`
4. Test the provider's notification function. An external monitor is necessary to alert you when the application itself is unavailable. The health endpoints alone do not send alerts.

## Show Sentry issues in the admin panel

Add these server-only variables to the Vercel environment if you want the issue list in System Health.

- `SENTRY_ORG` is the organization slug.
- `SENTRY_PROJECT_ID` is the numeric project ID.
- `SENTRY_READ_TOKEN` is a Sentry token with permission to read project issues. Use the least privileges available.

For readable production stack traces, optionally configure `SENTRY_ORG`, `SENTRY_PROJECT` (the project slug) and `SENTRY_AUTH_TOKEN` with source-map upload permissions in the build environment. Keep tokens server-side and never commit them.

## Additional checks

System Health shows Supabase RAM, memory commitment, CPU and database disk usage. Values at or above 90% appear in red. The Sentry feed shows up to 100 unresolved errors and outages from the last 14 days across environments. It reads issues directly from Sentry's EU region. Use the email provider's delivery and bounce reporting for actual email delivery. For login, messaging, matching and uploads, add separate authenticated synthetic tests in a test environment with dedicated accounts. The public health checks do not exercise these workflows.

Sentry is configured to omit request bodies, user data and breadcrumbs and to redact common email addresses and tokens from error messages. Review provider privacy settings and avoid placing sensitive data in error messages. No third-party account, alert or deployment is created by these code changes.
