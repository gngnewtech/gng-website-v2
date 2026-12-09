-- ============================================================
-- 登录记录  (2026-12-09)
-- 在 Supabase → SQL Editor 里整段运行一次即可（可重复运行）
--
--   · login_logs：每次登录成功 / 失败 / 退出都记一条（时间、IP、地点、设备）
--   · employees.last_seen_at：最近一次打开系统页面的时间（用来看谁在线）
--   · 只有服务端（service_role）能读写，浏览器端读不到；页面只给管理员看
-- ============================================================

begin;

create table if not exists public.login_logs (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid references public.employees(id) on delete cascade,
  username    text,                 -- 登录时输入的用户名（失败时用来看是谁在试）
  event       text not null check (event in ('login', 'fail', 'logout')),
  ip          text,
  location    text,                 -- Vercel 提供的城市 / 国家
  user_agent  text,
  created_at  timestamptz not null default now()
);

create index if not exists login_logs_created_idx  on public.login_logs (created_at desc);
create index if not exists login_logs_employee_idx on public.login_logs (employee_id, created_at desc);

alter table public.login_logs enable row level security;
-- 不建任何 policy：普通登录用户读不到，只有 service_role（服务端）能读写

alter table public.employees add column if not exists last_seen_at timestamptz;

commit;
