// 放置位置：app/clock/page.tsx
// 打卡链接 gngnt.com/clock：所有员工同一个链接，用自己的账号登录后打卡
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { touchLastSeen } from "@/lib/loginLog";
import ClockBoard from "./ClockBoard";

export const dynamic = "force-dynamic";
export const metadata = { title: "GNG 打卡 / Clock in" };

export default async function ClockPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/clock");

  const { data: me } = await supabase
    .from("employees")
    .select("id, name, is_admin, is_manager")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!me) redirect("/login");

  await touchLastSeen(me.id);
  return <ClockBoard name={me.name} home={me.is_admin || me.is_manager ? "/admin" : "/employee"} />;
}
