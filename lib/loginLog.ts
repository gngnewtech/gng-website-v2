// 放置位置：lib/loginLog.ts
// 登录记录：写 login_logs、更新 employees.last_seen_at。仅服务端使用。
// 表还没建（SQL 未运行）时静默跳过，不影响登录和打开页面。
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

type Event = "login" | "fail" | "logout" | "visit";

const DAY = 86400000;
const DUBAI = 4 * 3600000;
const dayNo = (ms: number) => Math.floor((ms + DUBAI) / DAY);

function reqInfo(h: Headers) {
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || null;
  const dec = (v: string | null) => { if (!v) return ""; try { return decodeURIComponent(v); } catch { return v; } };
  const city = dec(h.get("x-vercel-ip-city"));
  const country = dec(h.get("x-vercel-ip-country"));
  const location = [city, country].filter(Boolean).join(", ") || null;
  const user_agent = (h.get("user-agent") ?? "").slice(0, 400) || null;
  return { ip, location, user_agent };
}

export async function logLogin(req: Request, event: Event, employeeId: string | null, username?: string | null) {
  try {
    const admin: any = createAdminClient();
    await admin.from("login_logs").insert({
      employee_id: employeeId,
      username: username ? username.slice(0, 120) : null,
      event,
      ...reqInfo(req.headers),
    });
    if (event === "login" && employeeId) {
      await admin.from("employees").update({ last_seen_at: new Date().toISOString() }).eq("id", employeeId);
    }
  } catch (e) {
    console.error("logLogin", e);
  }
}

// 打开系统页面时调用：更新「最近活动」时间；当天（迪拜）第一次打开 → 记一条「打开系统」
export async function touchLastSeen(employeeId: string | null | undefined) {
  if (!employeeId) return;
  try {
    const admin: any = createAdminClient();
    const { data: emp } = await admin.from("employees").select("last_seen_at, username").eq("id", employeeId).maybeSingle();
    const prev = emp?.last_seen_at ? new Date(emp.last_seen_at).getTime() : 0;
    const now = Date.now();
    await admin.from("employees").update({ last_seen_at: new Date(now).toISOString() }).eq("id", employeeId);
    if (!prev || dayNo(prev) !== dayNo(now)) {
      await admin.from("login_logs").insert({
        employee_id: employeeId,
        username: emp?.username ?? null,
        event: "visit",
        ...reqInfo(headers() as unknown as Headers),
      });
    }
  } catch (e) {
    console.error("touchLastSeen", e);
  }
}
