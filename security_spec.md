# Security Specification — Mise Restaurant Management Platform

## 1. Data Invariants
1. Every restaurant sub-resource (`/tables`, `/menuItems`, `/orders`, `/invoices`, `/members`, etc.) MUST be scoped under `/restaurants/{restaurantId}` and guarded by membership verification against `/restaurants/{restaurantId}/members/{request.auth.uid}` or restaurant ownership (`ownerId == request.auth.uid`).
2. User PII (`email`, `phone`) in `/users/{uid}/private/info` is strictly readable/writable only by `uid == request.auth.uid`.
3. Only `owner` and `manager` roles may modify restaurant settings, menu items, table definitions, employee records, inventory, expenses, or send invoices.
4. `kitchen` staff can read orders and transition order status between `accepted`, `preparing`, and `ready`.
5. `waiter` staff can manage table sessions and submit/update active orders.
6. `cashier` staff can read sessions/orders and create/update invoices and payment records.
7. Terminal state locks: `auditLogs` are append-only (no update/delete); `payments` are append-only.
8. All timestamps (`createdAt`, `updatedAt`, `openedAt`) require `request.time` on creation/updates.
9. All string fields enforce explicit `.size()` bounds and ID fields match `^[a-zA-Z0-9_\-]+$`.
10. All write operations require `request.auth != null && request.auth.token.email_verified == true`.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Unauthenticated read of orders** -> `PERMISSION_DENIED`
2. **Cross-restaurant table read by non-member** -> `PERMISSION_DENIED`
3. **Spoofed `ownerId` during restaurant create** -> `PERMISSION_DENIED`
4. **Waiter self-promoting role to `owner` in `/members`** -> `PERMISSION_DENIED`
5. **Unverified email attempting write (`email_verified: false`)** -> `PERMISSION_DENIED`
6. **Shadow field injection (`isAdmin: true`) on restaurant update** -> `PERMISSION_DENIED`
7. **Oversized 10KB string injected into table ID path variable** -> `PERMISSION_DENIED`
8. **Reading another user's `/users/{otherUid}/private/info`** -> `PERMISSION_DENIED`
9. **Client attempting to modify or delete an `auditLog` entry** -> `PERMISSION_DENIED`
10. **Client attempting to delete a `payment` ledger entry** -> `PERMISSION_DENIED`
11. **Backdated `createdAt` timestamp on order creation** -> `PERMISSION_DENIED`
12. **Blanket list query against `/users` collection** -> `PERMISSION_DENIED`
