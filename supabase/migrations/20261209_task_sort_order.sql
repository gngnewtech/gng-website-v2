-- ============================================================
-- 每日任务手动排序  (2026-12-09)
-- 在 Supabase → SQL Editor 里整段运行一次即可（可重复运行）
--
--   · tasks 新增 sort_order：数字越小越靠前；为空 = 还没手动排过（新任务，显示在最上面）
-- ============================================================

begin;

alter table public.tasks add column if not exists sort_order double precision;

create index if not exists tasks_assignee_sort_idx on public.tasks (assignee_id, sort_order);

commit;
