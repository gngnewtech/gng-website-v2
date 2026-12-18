// 放置位置：app/api/visa/route.ts
// 读 SOXIBA 系统（soxiba.com）里的签证办理进度，只给 GNG 管理员看。
// 需要在 Vercel（gng-website-v2）加两个环境变量：
//   SOXIBA_SUPABASE_URL               = SOXIBA 的 Supabase 项目地址
//   SOXIBA_SUPABASE_SERVICE_ROLE_KEY  = SOXIBA 的 service_role 密钥（只在服务端用，绝不能放 NEXT_PUBLIC_）
import { NextResponse } from "next/server";
import { createClient as createSupabase } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const EXPIRING_DAYS = 60;

export async function GET() {
  const supabase: any = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  const { data: me } = await supabase.from("employees").select("is_admin").eq("user_id", user.id).maybeSingle();
  if (!me?.is_admin) return NextResponse.json({ error: "无权限" }, { status: 403 });

  const url = process.env.SOXIBA_SUPABASE_URL;
  const key = process.env.SOXIBA_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ configured: false, open: [], expiring: [] });

  const sx = createSupabase(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  const { data: open, error: openErr } = await sx
    .from("visa_applications")
    .select("id, employee_name, work_company, visa_company, visa_type, family_name, status, apply_date, new_expire_date")
    .in("status", ["pending", "processing"])
    .order("apply_date", { ascending: true, nullsFirst: false });
  if (openErr) return NextResponse.json({ configured: true, error: openErr.message, open: [], expiring: [] });

  const limit = new Date();
  limit.setDate(limit.getDate() + EXPIRING_DAYS);
  const limitIso = limit.toISOString().slice(0, 10);
  const { data: emps } = await sx
    .from("employees")
    .select("id, name, company, status, visa_expire_date")
    .not("visa_expire_date", "is", null)
    .lte("visa_expire_date", limitIso)
    .order("visa_expire_date", { ascending: true });

  // 已经有办理中的申请的人，不再算「快到期没处理」
  const busy = new Set((open ?? []).map((a: any) => `${a.employee_name}|${a.work_company}`));
  const expiring = (emps ?? [])
    .filter((e: any) => (e.status || "Active") === "Active" && !busy.has(`${e.name}|${e.company}`))
    .map((e: any) => ({ name: e.name, company: e.company, visa_expire_date: e.visa_expire_date }));

  return NextResponse.json({ configured: true, open: open ?? [], expiring });
}
