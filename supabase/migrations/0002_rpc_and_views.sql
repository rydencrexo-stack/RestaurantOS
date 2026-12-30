-- Mise Restaurant Management SaaS
-- Helpful RPC Functions & Realtime Publication Setup

-- Enable Supabase Realtime for live kitchen and order updates
alter publication supabase_realtime add table public.orders;
alter publication supabase_realtime add table public.table_sessions;
alter publication supabase_realtime add table public.dining_tables;

-- Atomic helper: get or create an active table session (prevents duplicate active sessions)
create or replace function public.get_or_create_table_session(
  p_restaurant_id uuid,
  p_table_id uuid,
  p_customer_name text,
  p_customer_phone text
)
returns public.table_sessions
language plpgsql
security definer
as $$
declare
  v_session public.table_sessions;
begin
  select * into v_session
  from public.table_sessions
  where table_id = p_table_id
    and restaurant_id = p_restaurant_id
    and status in ('active','ordering_closed')
  limit 1;

  if found then
    return v_session;
  end if;

  insert into public.table_sessions (restaurant_id, table_id, customer_name, customer_phone, status, opened_by)
  values (p_restaurant_id, p_table_id, p_customer_name, p_customer_phone, 'active', auth.uid())
  returning * into v_session;

  update public.dining_tables
  set status = 'occupied', updated_at = now()
  where id = p_table_id;

  return v_session;
end;
$$;

-- Daily sales summary view
create or replace view public.daily_sales_summary as
select
  restaurant_id,
  date_trunc('day', created_at)::date as sale_date,
  count(*) filter (where status <> 'cancelled') as valid_orders,
  count(*) filter (where status = 'cancelled') as cancelled_orders,
  coalesce(sum(subtotal) filter (where status <> 'cancelled'), 0) as gross_order_value
from public.orders
group by restaurant_id, date_trunc('day', created_at)::date;
