-- ============================================================
-- 登录记录：加「打开系统」(visit)  (2026-12-09)
-- 在 Supabase → SQL Editor 里整段运行一次即可（可重复运行）
--
-- 系统会记住登录状态，员工每天打开时不用重新输密码，所以只记「输密码登录」看不出谁天天在用。
-- 现在每人每天第一次打开系统时记一条 visit。
-- ============================================================

begin;

alter table public.login_logs drop constraint if exists login_logs_event_check;
alter table public.login_logs add constraint login_logs_event_check
  check (event in ('login', 'fail', 'logout', 'visit'));

commit;
