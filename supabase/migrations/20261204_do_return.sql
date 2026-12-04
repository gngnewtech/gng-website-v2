-- ============================================================
-- DO 退货  (2026-12-04)
-- 在 Supabase → SQL Editor 里整段运行一次即可（可重复运行）
--
--   · DO 单上加「退货」按钮：填退货原因 → 这张 DO 直接算完成（收到「已完成」里）
--   · 记录退货原因、退货时间、操作人；可以「撤销退货」
--   · 谁能操作：能看到这张 DO 的人（跟勾选步骤一样）
-- ============================================================

begin;

-- 1. 新字段 --------------------------------------------------
alter table public.do_orders add column if not exists returned_at      timestamptz;
alter table public.do_orders add column if not exists return_reason    text;
alter table public.do_orders add column if not exists returned_by_name text;

-- 2. 标记退货 / 撤销退货 --------------------------------------
create or replace function public.set_do_return(p_order uuid, p_returned boolean, p_reason text default null)
returns void
language plpgsql security definer
set search_path to 'public'
as $function$
declare me employees%rowtype; v_all boolean;
begin
  if not exists (select 1 from do_orders where id = p_order) then raise exception 'order not found'; end if;
  if not public.can_see_do(p_order) then raise exception 'no permission'; end if;
  select * into me from employees where user_id = auth.uid();

  if p_returned then
    if coalesce(trim(p_reason), '') = '' then raise exception '请填写退货原因'; end if;
    update do_orders
       set returned_at = now(),
           return_reason = trim(p_reason),
           returned_by_name = me.name,
           done_at = coalesce(done_at, now())
     where id = p_order;
  else
    -- 撤销退货：完成状态回到按步骤计算
    select count(*) > 0 and bool_and(done_at is not null) into v_all
      from do_steps where order_id = p_order and name <> '完成';
    update do_orders
       set returned_at = null, return_reason = null, returned_by_name = null,
           done_at = case when v_all then done_at else null end
     where id = p_order;
  end if;
end;
$function$;

grant execute on function public.set_do_return(uuid, boolean, text) to authenticated;

-- 3. 勾选步骤时：已退货的单子保持完成 ---------------------------
create or replace function public.toggle_do_step(p_step uuid, p_done boolean)
returns void
language plpgsql security definer
set search_path to 'public'
as $function$
declare v_order uuid; v_name text; me employees%rowtype; v_all boolean;
begin
  select order_id, name into v_order, v_name from do_steps where id = p_step;
  if v_order is null then raise exception 'step not found'; end if;
  if not public.can_see_do(v_order) then raise exception 'no permission'; end if;
  if v_name = '完成' then return; end if; -- 「完成」由系统自动处理
  select * into me from employees where user_id = auth.uid();

  update do_steps
     set done_at = case when p_done then now() else null end,
         done_by = case when p_done then me.id else null end,
         done_by_name = case when p_done then me.name else null end
   where id = p_step;

  -- 前面 7 步是否全部完成
  select count(*) > 0 and bool_and(done_at is not null) into v_all
    from do_steps where order_id = v_order and name <> '完成';

  update do_steps
     set done_at = case when v_all then coalesce(done_at, now()) else null end,
         done_by = case when v_all then coalesce(done_by, me.id) else null end,
         done_by_name = case when v_all then coalesce(done_by_name, me.name) else null end
   where order_id = v_order and name = '完成';

  update do_orders
     set done_at = case when v_all or returned_at is not null then coalesce(done_at, now()) else null end
   where id = v_order;
end;
$function$;

grant execute on function public.toggle_do_step(uuid, boolean) to authenticated;

commit;

notify pgrst, 'reload schema';
