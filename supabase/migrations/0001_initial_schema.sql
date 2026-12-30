-- Mise Multi-Restaurant Management SaaS
-- Complete PostgreSQL Schema for Independent Supabase Deployments
-- Run this migration in your restaurant's own Supabase project SQL Editor.

create extension if not exists "pgcrypto";

-- 1. Restaurants
create table if not exists public.restaurants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id),
  name text not null,
  logo_url text,
  address text,
  phone text,
  email text,
  owner_name text,
  restaurant_type text,
  opening_hours text default '09:00',
  closing_hours text default '23:00',
  currency_symbol text not null default '₹',
  gst_rate numeric(5,2) not null default 5.00 check (gst_rate >= 0 and gst_rate <= 50),
  gst_number text,
  service_charge_rate numeric(5,2) not null default 0.00 check (service_charge_rate >= 0 and service_charge_rate <= 30),
  cancellation_policy text,
  refund_policy text,
  reservation_policy text,
  billing_notes text,
  payment_methods text[] not null default array['cash','upi','card'],
  branch_code text,
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Roles & Permissions
create table if not exists public.role_permissions (
  role text primary key check (role in ('owner','manager','waiter','cashier','kitchen')),
  permissions jsonb not null default '{}'::jsonb
);

insert into public.role_permissions (role, permissions) values
  ('owner', '{"all": true}'::jsonb),
  ('manager', '{"dashboard": true, "menu": true, "tables": true, "orders": true, "kitchen": true, "billing": true, "whatsapp": true, "employees": true, "attendance": true, "reservations": true, "inventory": true, "analytics": true, "settings": true}'::jsonb),
  ('waiter', '{"tables": true, "orders": true, "reservations": true, "attendance": true}'::jsonb),
  ('cashier', '{"tables": true, "orders": true, "billing": true, "payments": true, "attendance": true}'::jsonb),
  ('kitchen', '{"kitchen": true, "inventory": true, "attendance": true}'::jsonb)
on conflict (role) do nothing;

-- 3. User Profiles & Employees
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  restaurant_id uuid references public.restaurants(id) on delete cascade,
  full_name text not null,
  username text unique,
  email text not null,
  phone text,
  role text not null references public.role_permissions(role),
  shift_start text,
  shift_end text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Dining Tables & Unique QR Codes
create table if not exists public.dining_tables (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_number text not null,
  label text,
  capacity integer not null default 4 check (capacity > 0 and capacity <= 100),
  section text default 'Main Hall',
  status text not null default 'empty' check (status in ('empty','occupied','reserved','cleaning')),
  merged_with_table_id uuid references public.dining_tables(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, table_number)
);

create table if not exists public.table_qr_codes (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id uuid not null unique references public.dining_tables(id) on delete cascade,
  qr_code_value text not null unique,
  created_at timestamptz not null default now()
);

-- 5. Menu Categories & Items
create table if not exists public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (restaurant_id, name)
);

create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  category_id uuid references public.menu_categories(id) on delete set null,
  name text not null,
  description text,
  price numeric(10,2) not null check (price >= 0),
  dietary text not null default 'unknown' check (dietary in ('veg','non_veg','egg','vegan','unknown')),
  variants jsonb not null default '[]'::jsonb,
  add_ons jsonb not null default '[]'::jsonb,
  recipe jsonb not null default '[]'::jsonb,
  image_url text,
  is_available boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 6. Table Sessions (CRITICAL: enforces at most ONE active session per table)
create table if not exists public.table_sessions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id uuid not null references public.dining_tables(id) on delete restrict,
  customer_name text not null,
  customer_phone text not null,
  status text not null default 'active' check (status in ('active','ordering_closed','closed')),
  opened_by uuid not null references public.profiles(id),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  updated_at timestamptz not null default now()
);

create unique index if not exists uniq_active_session_per_table
  on public.table_sessions(table_id)
  where status in ('active','ordering_closed');

-- 7. Orders & Order Items
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  session_id uuid not null references public.table_sessions(id) on delete restrict,
  table_id uuid not null references public.dining_tables(id) on delete restrict,
  status text not null default 'new' check (status in ('new','accepted','preparing','ready','served','completed','cancelled')),
  subtotal numeric(10,2) not null default 0 check (subtotal >= 0),
  notes text,
  cancel_reason text,
  client_sync_id text unique,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  menu_item_id uuid references public.menu_items(id) on delete set null,
  name text not null,
  unit_price numeric(10,2) not null check (unit_price >= 0),
  quantity integer not null check (quantity > 0),
  variant_name text,
  add_ons text[] default '{}',
  special_instructions text,
  line_total numeric(10,2) not null check (line_total >= 0),
  kitchen_status text not null default 'new' check (kitchen_status in ('new','preparing','ready'))
);

-- 8. Reservations
create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id uuid not null references public.dining_tables(id) on delete cascade,
  customer_name text not null,
  customer_phone text not null,
  reservation_date date not null,
  reservation_time time not null,
  guests integer not null check (guests > 0),
  notes text,
  status text not null default 'pending' check (status in ('pending','confirmed','seated','completed','cancelled','no_show')),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 9. Invoices & Payments
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  session_id uuid not null unique references public.table_sessions(id) on delete restrict,
  table_number text not null,
  customer_name text not null,
  customer_phone text not null,
  subtotal numeric(10,2) not null,
  discount_percent numeric(5,2) not null default 0,
  discount_amount numeric(10,2) not null default 0,
  gst_rate numeric(5,2) not null default 0,
  gst_amount numeric(10,2) not null default 0,
  service_charge_rate numeric(5,2) not null default 0,
  service_charge_amount numeric(10,2) not null default 0,
  total_amount numeric(10,2) not null,
  paid_amount numeric(10,2) not null default 0,
  refunded_amount numeric(10,2) not null default 0,
  payment_status text not null default 'pending' check (payment_status in ('pending','partial','paid','refunded')),
  whatsapp_status text not null default 'not_sent' check (whatsapp_status in ('not_sent','sent','failed')),
  whatsapp_sent_at timestamptz,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  amount numeric(10,2) not null check (amount > 0),
  method text not null check (method in ('cash','upi','card','other')),
  reference text,
  is_refund boolean not null default false,
  refund_reason text,
  recorded_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

-- 10. Attendance, Inventory, Expenses & Audit Logs
create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  employee_id uuid not null references public.profiles(id) on delete cascade,
  work_date date not null,
  check_in_at timestamptz,
  check_out_at timestamptz,
  working_minutes integer,
  status text not null check (status in ('present','late','checked_out','leave')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, work_date)
);

create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null,
  unit text not null,
  quantity numeric(12,3) not null default 0,
  low_stock_threshold numeric(12,3) not null default 0,
  updated_at timestamptz not null default now(),
  unique (restaurant_id, name)
);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  ingredient_id uuid not null references public.inventory_items(id) on delete cascade,
  delta numeric(12,3) not null,
  reason text not null,
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  category text not null,
  description text not null,
  amount numeric(10,2) not null check (amount >= 0),
  expense_date date not null,
  recorded_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  summary text not null,
  created_at timestamptz not null default now()
);

-- Enable Row Level Security across all tables
alter table public.restaurants enable row level security;
alter table public.profiles enable row level security;
alter table public.dining_tables enable row level security;
alter table public.table_qr_codes enable row level security;
alter table public.menu_categories enable row level security;
alter table public.menu_items enable row level security;
alter table public.table_sessions enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.reservations enable row level security;
alter table public.invoices enable row level security;
alter table public.payments enable row level security;
alter table public.attendance_records enable row level security;
alter table public.inventory_items enable row level security;
alter table public.stock_movements enable row level security;
alter table public.expenses enable row level security;
alter table public.audit_logs enable row level security;

-- Helper function: current user's restaurant_id
create or replace function public.current_restaurant_id()
returns uuid language sql stable security definer as $$
  select restaurant_id from public.profiles where id = auth.uid() and is_active = true;
$$;

-- Helper function: current user's role
create or replace function public.current_user_role()
returns text language sql stable security definer as $$
  select role from public.profiles where id = auth.uid() and is_active = true;
$$;

-- Tenant-isolated RLS policies
create policy "members_read_restaurant" on public.restaurants
  for select using (id = public.current_restaurant_id() or owner_id = auth.uid());

create policy "owner_manager_update_restaurant" on public.restaurants
  for update using (id = public.current_restaurant_id() and public.current_user_role() in ('owner','manager'));

create policy "members_read_profiles" on public.profiles
  for select using (restaurant_id = public.current_restaurant_id() or id = auth.uid());

create policy "members_read_tables" on public.dining_tables
  for select using (restaurant_id = public.current_restaurant_id());

create policy "staff_manage_tables" on public.dining_tables
  for all using (restaurant_id = public.current_restaurant_id() and public.current_user_role() in ('owner','manager'));

create policy "members_read_menu" on public.menu_items
  for select using (restaurant_id = public.current_restaurant_id());

create policy "managers_manage_menu" on public.menu_items
  for all using (restaurant_id = public.current_restaurant_id() and public.current_user_role() in ('owner','manager'));

create policy "members_access_sessions" on public.table_sessions
  for all using (restaurant_id = public.current_restaurant_id());

create policy "members_access_orders" on public.orders
  for all using (restaurant_id = public.current_restaurant_id());

create policy "members_access_invoices" on public.invoices
  for select using (restaurant_id = public.current_restaurant_id());

create policy "cashier_manage_invoices" on public.invoices
  for insert with check (restaurant_id = public.current_restaurant_id() and public.current_user_role() in ('owner','manager','cashier'));

create policy "finance_read_payments" on public.payments
  for select using (restaurant_id = public.current_restaurant_id() and public.current_user_role() in ('owner','manager','cashier'));

create policy "managers_read_audit" on public.audit_logs
  for select using (restaurant_id = public.current_restaurant_id() and public.current_user_role() in ('owner','manager'));
