-- ============================================================
-- 员工打卡：GNG 账号 ↔ SOXIBA 员工 的对应关系  (2026-12-28)
-- 在 GNG 的 Supabase → SQL Editor 里整段运行一次即可（可重复运行，不会删数据）
--
--   · 打卡记录本身存在 SOXIBA 的 attendance 表，这里只存「谁对应谁」
--   · 一个 SOXIBA 员工只能对应一个 GNG 账号（出勤天数会算进工资，不能重复）
--   · 只有服务端（service_role）能读写，浏览器端读不到
-- ============================================================

begin;

create table if not exists public.attendance_links (
  employee_id         uuid primary key references public.employees(id) on delete cascade,
  soxiba_employee_id  text unique,            -- SOXIBA 的 employees.id；空 = 还没对应
  match_by_name       boolean not null default false,  -- true = 第一次用时按相同名字自动对应（只有一个同名在职员工才算）
  last_punch_at       timestamptz not null default 'epoch',  -- 防止连点两次重复打卡
  created_at          timestamptz not null default now()
);

alter table public.attendance_links enable row level security;
-- 不建任何 policy：普通登录用户读不到，只有 service_role（服务端）能读写
revoke all on public.attendance_links from anon, authenticated;
grant select, insert, update, delete on public.attendance_links to service_role;

-- Mahan、Danny：已确认两边名字一样，自动对应；其他人在员工详情页「每日任务」旁边的「设置」里选
insert into public.attendance_links (employee_id, match_by_name)
select id, true from public.employees where lower(username) in ('soxibagng', 'danny')
on conflict (employee_id) do nothing;

commit;

-- 检查：应列出 Mahan 和 Danny 两行
select e.name, e.username, l.match_by_name, l.soxiba_employee_id
from public.attendance_links l join public.employees e on e.id = l.employee_id;

notify pgrst, 'reload schema';
