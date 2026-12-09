// 放置位置：app/api/logout/route.ts
// 退出登录：记一条退出记录，再清除会话
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logLogin } from "@/lib/loginLog";

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) {
    const { data: me } = await supabase.from("employees").select("id, username").eq("user_id", user.id).maybeSingle();
    if (me?.id) await logLogin(req, "logout", me.id, (me as any).username ?? null);
  }
  await supabase.auth.signOut();
  return NextResponse.json({ ok: true });
}
