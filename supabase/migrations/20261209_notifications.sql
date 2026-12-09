-- ============================================================
-- 站内提醒（铃铛 + 实时弹出）  (2026-12-09)
-- 在 Supabase → SQL Editor 里整段运行一次即可（可重复运行）
--
-- 什么时候给谁发提醒（由数据库触发器自动写，不用改原来的接口）：
--   · task_new      别人给我分配了新任务（自己建给自己的、重复任务自动生成的下一次，不提醒）
--   · task_transfer 别人把任务转交给我
--   · do_order      别人把一张 DO 单分配给我
--   · do_step       别人把 DO 单的某一步分配给我
--
-- 权限：每个人只能看到 / 标记已读「发给自己的」提醒（RLS）
-- 实时：notifications 加入 supabase_realtime，新提醒秒到，不用刷新页面
-- ============================================================

begin;

-- 1. 提醒表 --------------------------------------------------
create table if not exists public.notifications (
  id           uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.employees(id) on delete cascade,
  kind         text not null check (kind in ('task_new', 'task_transfer', 'do_order', 'do_step')),
  task_id      uuid references public.tasks(id) on delete cascade,
  do_order_id  uuid references public.do_orders(id) on delete cascade,
  title        text not null,          -- 任务内容 / DO 步骤名 / DO 单标题
  detail       text,                   -- DO 步骤所属的 DO 单（标题 + DO 号）
  actor_id     uuid references public.employees(id) on delete set null,
  actor_name   text,                   -- 谁派的 / 谁转的
  read_at      timestamptz,            -- 空 = 未读
  created_at   timestamptz not null default now()
);

create index if not exists notifications_recipient_idx on public.notifications (recipient_id, created_at desc);

alter table public.notifications enable row level security;

drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications for select
  using (recipient_id = public.my_employee_id());

drop policy if exists notifications_update on public.notifications;
create policy notifications_update on public.notifications for update
  using (recipient_id = public.my_employee_id())
  with check (recipient_id = public.my_employee_id());

-- 浏览器端只能读、只能改 read_at；新增只走下面的触发器
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- 2. 任务：新分配 / 转交 -------------------------------------
create or replace function public.notify_task_assigned()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $function$
declare v_kind text; v_actor uuid; v_actor_name text;
begin
  if new.assignee_id is null then return new; end if;

  if tg_op = 'INSERT' then
    if new.recur_from is not null then return new; end if;            -- 重复任务自动生成的下一次
    if coalesce(new.acknowledged, false) then return new; end if;     -- 自己建给自己的（已确认）
    if new.created_by is null or new.created_by = new.assignee_id then return new; end if;
    v_kind := 'task_new';
  else
    if new.assignee_id is not distinct from old.assignee_id then return new; end if;
    if new.created_by is not null and new.created_by = new.assignee_id then return new; end if; -- 转给自己
    v_kind := 'task_transfer';
  end if;

  v_actor := coalesce(new.created_by, public.my_employee_id());
  select name into v_actor_name from employees where id = v_actor;

  insert into notifications (recipient_id, kind, task_id, title, actor_id, actor_name)
  values (new.assignee_id, v_kind, new.id, new.name, v_actor, v_actor_name);
  return new;
end;
$function$;

drop trigger if exists tasks_notify_ins on public.tasks;
create trigger tasks_notify_ins after insert on public.tasks
  for each row execute function public.notify_task_assigned();

drop trigger if exists tasks_notify_upd on public.tasks;
create trigger tasks_notify_upd after update of assignee_id on public.tasks
  for each row execute function public.notify_task_assigned();

-- 3. DO 单：分配负责人 ---------------------------------------
create or replace function public.notify_do_order_assigned()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $function$
declare v_actor uuid; v_actor_name text;
begin
  if new.assignee_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.assignee_id is not distinct from old.assignee_id then return new; end if;

  v_actor := case when tg_op = 'INSERT' then coalesce(new.created_by, public.my_employee_id())
                  else public.my_employee_id() end;
  if v_actor is not null and v_actor = new.assignee_id then return new; end if; -- 自己给自己
  select name into v_actor_name from employees where id = v_actor;

  insert into notifications (recipient_id, kind, do_order_id, title, detail, actor_id, actor_name)
  values (new.assignee_id, 'do_order', new.id, new.title, nullif(trim(coalesce(new.do_no, '')), ''), v_actor, v_actor_name);
  return new;
end;
$function$;

drop trigger if exists do_orders_notify_ins on public.do_orders;
create trigger do_orders_notify_ins after insert on public.do_orders
  for each row execute function public.notify_do_order_assigned();

drop trigger if exists do_orders_notify_upd on public.do_orders;
create trigger do_orders_notify_upd after update of assignee_id on public.do_orders
  for each row execute function public.notify_do_order_assigned();

-- 4. DO 步骤：分配负责人 -------------------------------------
create or replace function public.notify_do_step_assigned()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $function$
declare v_actor uuid; v_actor_name text; o do_orders%rowtype;
begin
  if new.assignee_id is null then return new; end if;
  if new.assignee_id is not distinct from old.assignee_id then return new; end if;

  v_actor := public.my_employee_id();
  if v_actor is not null and v_actor = new.assignee_id then return new; end if; -- 自己给自己
  select name into v_actor_name from employees where id = v_actor;
  select * into o from do_orders where id = new.order_id;

  insert into notifications (recipient_id, kind, do_order_id, title, detail, actor_id, actor_name)
  values (new.assignee_id, 'do_step', new.order_id, new.name,
          trim(o.title || coalesce(' · ' || nullif(trim(o.do_no), ''), '')),
          v_actor, v_actor_name);
  return new;
end;
$function$;

drop trigger if exists do_steps_notify_upd on public.do_steps;
create trigger do_steps_notify_upd after update of assignee_id on public.do_steps
  for each row execute function public.notify_do_step_assigned();

-- 5. 补发：现在还「待确认」的任务，先各补一条提醒 ------------------
insert into public.notifications (recipient_id, kind, task_id, title, actor_id, actor_name, created_at)
select t.assignee_id, 'task_new', t.id, t.name, t.created_by, e.name, t.created_at
from public.tasks t
left join public.employees e on e.id = t.created_by
where t.state <> 'done'
  and not coalesce(t.acknowledged, false)
  and t.created_by is not null and t.created_by <> t.assignee_id
  and not exists (select 1 from public.notifications n where n.task_id = t.id);

-- 6. 实时推送 ------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

commit;

notify pgrst, 'reload schema';
