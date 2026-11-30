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
