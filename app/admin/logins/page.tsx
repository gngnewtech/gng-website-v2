// 放置位置：app/admin/logins/page.tsx
// 登录记录（仅管理员）：每个人最近登录、最近活动、是否在线，以及最近 30 天的登录 / 失败 / 退出明细
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redirect } from "next/navigation";
import { touchLastSeen } from "@/lib/loginLog";
import LoginsBoard from "./LoginsBoard";

export const dynamic = "force-dynamic";

export default async function LoginsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: me } = await supabase
    .from("employees")
    .select("id, is_admin, is_manager")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!me?.is_admin) redirect(me?.is_manager ? "/admin" : "/employee");

  await touchLastSeen(me.id);

  const admin: any = createAdminClient();

  const { data: employees } = await admin
    .from("employees")
    .select("*") // 含 last_seen_at（SQL 未运行时为空也不报错）
    .order("created_at", { ascending: true });

  // 登录账号上的「最近登录时间」（建表之前的登录也能看到）
  const lastSignIn: Record<string, string | null> = {};
  try {
    const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    for (const u of data?.users ?? []) lastSignIn[u.id] = u.last_sign_in_at ?? null;
  } catch {}

  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const { data: logs, error: logErr } = await admin
    .from("login_logs")
    .select("id, employee_id, username, event, ip, location, user_agent, created_at")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(1000);

  const people = (employees ?? []).map((e: any) => ({
    id: e.id as string,
    name: e.name as string,
    username: (e.username ?? null) as string | null,
    role: (e.role ?? null) as string | null,
    isAdmin: !!e.is_admin,
    isManager: !!e.is_manager,
    hasAccount: !!e.user_id,
    lastSeenAt: (e.last_seen_at ?? null) as string | null,
    lastSignInAt: e.user_id ? lastSignIn[e.user_id] ?? null : null,
  }));

  return <LoginsBoard people={people} logs={logs ?? []} tableMissing={!!logErr} now={Date.now()} />;
}
