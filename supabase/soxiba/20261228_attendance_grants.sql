-- ============================================================
-- 让 GNG 网站能读写 SOXIBA 考勤  (2026-12-28)
-- ⚠ 在 SOXIBA 的 Supabase（不是 GNG 的）→ SQL Editor 里整段运行一次（可重复运行，不改任何数据）
--
-- 只给服务端密钥（service_role）开 GNG 打卡要用的权限：
--   · employees：只读（按名字对应员工）
--   · attendance：读、新增、修改（不能删除）
-- ============================================================

grant select on public.employees to service_role;
grant select, insert, update on public.attendance to service_role;

-- attendance.id 如果是自增编号，新增时还需要序列的权限
do $$
declare s text := pg_get_serial_sequence('public.attendance', 'id');
begin
  if s is not null then execute format('grant usage, select on sequence %s to service_role', s); end if;
end $$;

-- 检查：四列都应为 true
select has_table_privilege('service_role', 'public.employees', 'select')  as employees_read,
       has_table_privilege('service_role', 'public.attendance', 'select') as attendance_read,
       has_table_privilege('service_role', 'public.attendance', 'insert') as attendance_add,
       has_table_privilege('service_role', 'public.attendance', 'update') as attendance_edit;
