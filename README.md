# ZingStock Inventory

Telegram Mini App for cafe and warehouse inventory, with role-based access managed by a server-side API.

## Security model

The browser never connects to Supabase directly. Telegram `initData` is verified by the server, which then resolves the active user's role from `approved_users` for each request. A signed, HTTP-only session cookie is used after login. Inventory mutations are role-checked by the API and performed in a single database transaction through `execute_inventory_action`.

The standalone browser preview uses local demo data and must not be used as a production login or authorization mechanism.

## Local development

```bash
npm ci
npm run dev
```

The Vite preview is for UI development. To run the production API locally, set the server variables below, build, then run `npm start`.

## Server environment

Set these as private environment variables on the Node web service. Never put them in `VITE_*` variables or the browser bundle.

| Variable | Purpose |
| --- | --- |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Private Supabase service role key |
| `TELEGRAM_BOT_TOKEN` | Bot token used to verify Telegram Mini App init data |
| `SESSION_SECRET` | Random secret of at least 32 characters used to sign app sessions |

Both Render services serving this app need the same four values. The `render.yaml` file declares the required variables but does not contain their values.

## Database rollout

1. Configure the four server variables on the Render services.
2. Deploy the API code and verify `/api/health` reports available and Telegram login works for an approved staff account.
3. Link the Supabase CLI to the production project and apply the tracked migration:

   ```bash
   npx supabase link --project-ref obsmipatrvaatdcsgyyw
   npx supabase db push
   ```

The migration removes direct `anon`/`authenticated` access to inventory tables and leaves access through the server-side service role and transactional action function. Review it before applying it to another project. **Do not run `supabase_schema.sql` against an existing database:** it is a legacy setup script that drops and recreates tables.

## Checks

```bash
npm run lint
npm test
npm run build
```
