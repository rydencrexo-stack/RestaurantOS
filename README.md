# Mise — Multi-Restaurant Management SaaS

Production-oriented restaurant management platform built with React, TypeScript, Vite, Tailwind CSS, Express, Gemini AI Menu Scanning, and dual database readiness (Firebase Firestore live preview + Supabase PostgreSQL migration package for independent Vercel deployments).

## Key Modules
- **Guided 4-Step Onboarding**: Restaurant profile, AI multi-page menu scanner with manual confirmation, policies (GST, service charge, cancellation, refund), and dashboard launch.
- **Live Dashboard & Analytics**: Real database metrics with date filters (Today, Yesterday, 7d, 30d, Custom), Recharts revenue visualisations, top/least selling dishes, payment breakdown, tax collection, and CSV export.
- **Table & QR Management**: Table statuses (Empty, Occupied, Reserved, Cleaning), table merging/transfer, downloadable/printable unique QR codes per table.
- **Waiter QR Ordering & Table Sessions**: Automatic active-session detection, one-time customer capture per session, multi-round order history, IndexedDB offline draft queue.
- **Kitchen Display System (KDS)**: Real-time incoming tickets, per-dish prep status, ready handoff.
- **Billing, Split Payments & PDF Invoices**: GST/service charge/discount calculation, cash/UPI/card/partial payments, refund records, printable & downloadable PDF invoices.
- **WhatsApp Business Integration**: Real server-side Meta Graph API integration with explicit confirmation dialog and honest configuration errors (never simulated).
- **Staff, Attendance, Reservations, Inventory, Expenses & Audit Logs**.

## Quick Start
```bash
npm install
cp .env.example .env
npm run dev
```

See `docs/DEPLOYMENT_GUIDE.md` for independent Vercel + Supabase deployment instructions.
