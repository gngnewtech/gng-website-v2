-- ============================================================
-- 指定员工不显示 DO 流程（Mahan）  (2026-11-30)
-- 在 Supabase → SQL Editor 里整段运行一次即可（可重复运行）
--
--   · employees.hide_do = true 的员工：
--     - 自己登录后看不到「DO 流程」按钮，打开 /admin/do 会被送回 /employee
--     - 管理员 / 经理打开 TA 的详情页时，右边不显示「DO 单」栏
-- ============================================================

alter table public.employees add column if not exists hide_do boolean not null default false;

-- 给 Mahan 打开（用户名 soxibagng）
update public.employees set hide_do = true where lower(username) = 'soxibagng';

-- 检查：Mahan 这一行 hide_do 应为 true
select name, username, hide_do from public.employees where hide_do;

-- DO 流程页给步骤 / DO 单选负责人时，不列出 hide_do 的员工
-- （普通员工读不到 employees 表，所以用一个只返回 id 的函数）
create or replace function public.get_hide_do_ids()
returns setof uuid
language sql stable security definer
set search_path to 'public'
as $$
  select id from employees where hide_do;
$$;

grant execute on function public.get_hide_do_ids() to authenticated;
