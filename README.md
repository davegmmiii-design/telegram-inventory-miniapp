# Telegram Inventory Mini App — Cloud Starter

Docker-free starter for GitHub + Render + Supabase, using Python FastAPI.

## What is included

- FastAPI app with `/` and `/health` endpoints
- Python requirements for the API and PostgreSQL driver
- Render Blueprint file (`render.yaml`)
- Safe environment-variable template and `.gitignore`

## Deploy plan

1. Upload this folder's contents to a **private** GitHub repository.
2. Create a Supabase project and obtain its PostgreSQL connection string.
3. In Render, create a new Blueprint or Web Service connected to the GitHub repository.
4. Set `DATABASE_URL` in Render's environment settings. Do not put real credentials in GitHub.
5. After deployment, test `/health` and `/docs`.

## Security and readiness

This is only the API starter. It does not yet implement Telegram authentication, inventory endpoints, user approval, database tables, or movement validation. Do not enter real inventory data until those are implemented and tested.

The Render free service may sleep when idle. Supabase free projects have plan limits and inactivity policies. Check current provider terms before depending on the app for business-critical records.
