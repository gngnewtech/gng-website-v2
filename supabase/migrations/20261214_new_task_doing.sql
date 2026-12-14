-- ============================================================
-- 新建任务直接「进行中」，不再是「待开始」  (2026-12-14)
-- 在 Supabase → SQL Editor 里整段运行一次即可（可重复运行）
--
--   · create_task：不管主任务还是子任务，建好后 state = 'doing'
--   · 已有的「待开始」任务不动；重复任务自动生成的下一次也不动
-- ============================================================

begin;

create or replace function public.create_task(
  p_name text, p_assignee uuid, p_parent uuid,
  p_important boolean, p_urgent boolean,
  p_start_at timestamp with time zone default null,
  p_private boolean default false,
  p_recur text default null
)
returns void
language plpgsql security definer
set search_path to 'public'
as $function$
declare caller uuid;
begin
  select id into caller from employees where user_id = auth.uid();
  if caller is null then raise exception 'not an employee'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'empty name'; end if;
  if coalesce(p_private, false) and not public.is_admin() then
    raise exception 'only admin can create private tasks';
  end if;
  if p_recur is not null and p_recur not in ('daily', 'weekly', 'monthly', 'bimonthly', 'quarterly', 'yearly') then
    raise exception 'invalid recur';
  end if;
  insert into tasks (assignee_id, name, state, important, urgent, parent_id, created_by, acknowledged, start_at, is_private, recur)
  values (
    coalesce(p_assignee, caller), trim(p_name),
    -- 新建的任务（主任务、子任务都一样）直接「进行中」
    'doing',
    coalesce(p_important, false), coalesce(p_urgent, false),
    p_parent, caller,
    coalesce(p_assignee, caller) = caller,
    -- 设了重复但没填日期 → 从今天开始
    coalesce(p_start_at, case when p_recur is not null
                              then ((now() at time zone 'Asia/Dubai')::date::timestamp at time zone 'Asia/Dubai') end),
    coalesce(p_private, false),
    p_recur
  );
end;
$function$;

commit;
