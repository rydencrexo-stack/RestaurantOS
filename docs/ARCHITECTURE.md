# Mise — System Architecture

## Multi-Restaurant Isolation Model
One shared codebase powers every independent restaurant. Each restaurant deploys to its own Vercel project backed by its own database, auth pool, storage bucket, and secret environment variables.

## Role-Based Access Control (RBAC)
| Role | Access |
|---|---|
| Owner | Full control including settings, policies, employees, billing, WhatsApp, analytics |
| Manager | Operations, menu, tables, orders, kitchen, billing, WhatsApp, staff, reservations, inventory, analytics |
| Waiter | Table QR ordering, active table sessions, order status (served/cancelled), reservations, own attendance |
| Cashier | Counter billing, payment recording, invoices, own attendance |
| Kitchen Staff | Kitchen Display System (accept/prepare/ready), inventory updates, own attendance |

## Table Session Lifecycle
1. **Empty** — No active session.
2. **Waiter scans Table QR (`/waiter/:tableId`)** — System checks for an active session.
   - If none exists: asks for customer name and mobile number ONCE, creates an `active` session, marks table `occupied`.
   - If active session exists: loads customer details and order history directly, allowing additional dishes without re-entering customer details.
3. **Separate Lifecycle Actions** — `Submit Order` (adds order to session) -> `Close Ordering` (locks further orders) -> `Finalize Bill & Close Table` (generates invoice, settles payment, closes session, resets table to `cleaning` or `empty`).

## Offline Resilience (IndexedDB)
Waiter drafts and offline order submissions are queued in IndexedDB (`mise_offline_store`) with a unique `clientSyncId` to prevent duplicate server writes. Records stay marked **Pending Sync** until confirmed by the database.
