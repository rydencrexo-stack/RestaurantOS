# Independent Restaurant Deployment Guide (Vercel + Supabase)

Each restaurant owner deploys their own copy of **Mise** with zero shared database data.

## Step 1: Create a Supabase Project
1. Sign up at [supabase.com](https://supabase.com) and create a new project for the restaurant.
2. Open **SQL Editor** inside the Supabase dashboard.
3. Paste and run `supabase/migrations/0001_initial_schema.sql`.
4. Paste and run `supabase/migrations/0002_rpc_and_views.sql`.
5. Under **Project Settings → API**, copy:
   - Project URL (`VITE_SUPABASE_URL`)
   - Anon Public Key (`VITE_SUPABASE_ANON_KEY`)
   - Service Role Key (`SUPABASE_SERVICE_ROLE_KEY`, keep server-only)

## Step 2: Configure Environment Variables on Vercel
Import the repository into Vercel and add:
- `GEMINI_API_KEY` — for AI menu scanning (server-side only).
- `WHATSAPP_ACCESS_TOKEN` — Meta WhatsApp Business Platform permanent token (optional, server-side only).
- `WHATSAPP_PHONE_NUMBER_ID` — WhatsApp Business phone number ID (optional, server-side only).
- `WHATSAPP_API_VERSION` — `v21.0`
- `VITE_SUPABASE_URL` — Restaurant's own Supabase URL.
- `VITE_SUPABASE_ANON_KEY` — Restaurant's own Supabase anon key.
- `SUPABASE_SERVICE_ROLE_KEY` — Server-side admin operations only.

## Step 3: Local Development in VS Code
```bash
npm install
cp .env.example .env
# Fill in your keys in .env
npm run dev
```

## Security Checklist Before Going Live
- Verify `.env` is in `.gitignore` and never committed.
- Confirm `WHATSAPP_ACCESS_TOKEN` and `GEMINI_API_KEY` never start with `VITE_`.
- Review RLS policies in Supabase (or Firestore Security Rules in `firestore.rules`).
- Test one full table session: QR scan -> First order -> Second order (no customer re-prompt) -> Kitchen ready -> Billing PDF -> Close table.
