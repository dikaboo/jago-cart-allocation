create extension if not exists pgcrypto;

create type public.user_role as enum ('REGULAR', 'DAILY', 'ADMIN');
create type public.user_status as enum ('ACTIVE', 'INACTIVE');
create type public.cart_status as enum ('ACTIVE', 'UNAVAILABLE');
create type public.unavailable_reason as enum ('MAINTENANCE', 'DAMAGED', 'OTHER');
create type public.cycle_status as enum ('REGULAR_OPEN', 'TRANSITION', 'DAILY_OPEN', 'FINAL');
create type public.allocation_type as enum ('REGULAR', 'DAILY');
create type public.allocation_status as enum ('ALLOCATED', 'FINAL');

create table public.users (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null unique,
  name text not null,
  role public.user_role not null,
  status public.user_status not null default 'ACTIVE',
  auth_user_id uuid unique references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.carts (
  id uuid primary key default gen_random_uuid(),
  cart_number text not null unique check (cart_number ~ '^BKS-[0-9]{3}$'),
  status public.cart_status not null default 'ACTIVE',
  unavailable_reason public.unavailable_reason,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.allocation_cycles (
  id uuid primary key default gen_random_uuid(),
  allocation_date date not null unique,
  status public.cycle_status not null default 'REGULAR_OPEN',
  regular_start timestamptz not null,
  regular_end timestamptz not null,
  daily_start timestamptz not null,
  daily_end timestamptz not null,
  finalization_time timestamptz not null,
  override_expires_at timestamptz,
  created_at timestamptz not null default now(),
  finalized_at timestamptz
);

create table public.allocations (
  id uuid primary key default gen_random_uuid(),
  allocation_cycle_id uuid not null references public.allocation_cycles(id),
  cart_id uuid not null references public.carts(id),
  user_id uuid not null references public.users(id),
  allocation_type public.allocation_type not null,
  allocated_at timestamptz not null default now(),
  status public.allocation_status not null default 'ALLOCATED',
  affected_at timestamptz,
  affected_reason text,
  unique (allocation_cycle_id, cart_id),
  unique (allocation_cycle_id, user_id)
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  old_value jsonb,
  new_value jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.users enable row level security;
alter table public.carts enable row level security;
alter table public.allocation_cycles enable row level security;
alter table public.allocations enable row level security;
alter table public.audit_logs enable row level security;

-- Policies are intentionally added in the auth/RLS implementation step.
-- Keep these tables closed until role-aware policies are defined.
