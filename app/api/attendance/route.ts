// 放置位置：app/api/attendance/route.ts
// 打卡：员工在 GNG 打卡，记录直接写进 SOXIBA 的 attendance 表（soxiba.com 的每日 / 整月考勤和工资用的就是它）。
//   GET                      自己的记录；管理员可用 ?employee_id= 看别人（附带可选的 SOXIBA 员工名单）
//   POST { action: in|out }  打上班 / 下班卡
//   POST { action: link }    管理员设置 GNG 账号对应哪位 SOXIBA 员工
// 员工身份取自登录账号，时间取服务器时间，浏览器传来的都不算。
// 环境变量与签证卡片相同：SOXIBA_SUPABASE_URL、SOXIBA_SUPABASE_SERVICE_ROLE_KEY
import { NextResponse } from "next/server";
import { createClient as createSupabase } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { currentShift, dubaiDate, type AttendanceRow } from "@/lib/attendance";

export const dynamic = "force-dynamic";

const DAYS = 2;
const DAY = 86400000;
const LOCK_MS = 5000;

class Fail extends Error {
  constructor(public code: string, public status: number, public detail?: string) { super(code); }
}
// 数据库报错：表还没建（SQL 未运行）单独提示；其余记日志，具体原因只显示给管理员
function check(error: any) {
  if (!error) return;
  if (error.code === "42P01" || error.code === "PGRST205") throw new Fail("notReady", 503);
  console.error("attendance", error);
  // 42501：密钥没有这张表的权限
  throw new Fail(error.code === "42501" ? "noAccess" : "server", 500, `${error.code ?? ""} ${error.message ?? ""}`.trim());
}
async function handle(fn: () => Promise<any>) {
  try { return NextResponse.json(await fn()); }
  catch (e: any) {
    if (e instanceof Fail) return NextResponse.json({ error: e.code, detail: e.detail }, { status: e.status });
    console.error("attendance", e);
    return NextResponse.json({ error: "server" }, { status: 500 });
  }
}

async function getMe() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Fail("auth", 401);
  const { data: me } = await supabase.from("employees").select("id, is_admin").eq("user_id", user.id).maybeSingle();
  if (!me) throw new Fail("auth", 401);
  return me;
}

function soxiba(): any {
  const url = process.env.SOXIBA_SUPABASE_URL;
  const key = process.env.SOXIBA_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Fail("notReady", 503);
  return createSupabase(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

// 判断规则与 SOXIBA 网站一致
const norm = (v: any) => String(v ?? "").trim().toUpperCase().replace(/\s+/g, " ");
const isActive = (e: any) => !["INACTIVE", "RESIGNED", "LEFT", "CANCELLED", "CANCELED", "TERMINATED", "LEAVE COMPANY"].includes(norm(e.status));
// SOXIBA 门店打卡页写的是公司简称，查记录时两种写法都要认
function shortCompany(company: string) {
  const c = norm(company);
  if (c.includes("DH") || c.includes("一品")) return "DH";
  if (c.includes("GCSC") || c.includes("GOLDEN")) return "GCSC";
  if (c.includes("GNG")) return "GNG";
  if (c.includes("SOXIBA")) return "SOXIBA";
  return company;
}

type SxEmployee = { id: string; name: string; company: string; status: string | null };

// 名字相同（不分大小写）且只有一位在职员工时才对应，并记下来；没有或有多位同名就不对应，由管理员选
async function matchByName(admin: any, sx: any, employeeId: string, name: string): Promise<SxEmployee | null> {
  const { data, error } = await sx.from("employees").select("id, name, company, status");
  check(error);
  const same = (data ?? []).filter((e: any) => isActive(e) && norm(e.name) && norm(e.name) === norm(name));
  if (same.length !== 1) return null;
  const { error: e2 } = await admin.from("attendance_links").update({ soxiba_employee_id: String(same[0].id) }).eq("employee_id", employeeId);
  if (e2?.code === "23505") return null; // 这位已经对应了别的账号
  check(e2);
  return same[0];
}

// 每次都按 id 重新读 SOXIBA 资料，改名或换公司后自动跟着走
async function linkedEmployee(admin: any, sx: any, employeeId: string): Promise<SxEmployee | null> {
  const { data: link, error } = await admin.from("attendance_links").select("soxiba_employee_id, match_by_name, employees(name)").eq("employee_id", employeeId).maybeSingle();
  check(error);
  if (!link) return null;
  if (!link.soxiba_employee_id) return link.match_by_name ? matchByName(admin, sx, employeeId, link.employees?.name) : null;
  const { data: emp, error: e2 } = await sx.from("employees").select("id, name, company, status").eq("id", link.soxiba_employee_id).maybeSingle();
  check(e2);
  return emp && isActive(emp) ? emp : null;
}

// 今天和昨天（昨天的用于跨夜班），不含后台预先填好的以后的日子；同一天有重复记录时有打卡时间的排前面
async function recentRows(sx: any, emp: SxEmployee): Promise<AttendanceRow[]> {
  const { data, error } = await sx.from("attendance").select("*")
    .eq("employee_name", emp.name)
    .in("company", Array.from(new Set([emp.company, shortCompany(emp.company)])))
    .gte("work_date", dubaiDate(Date.now() - (DAYS - 1) * DAY))
    .lte("work_date", dubaiDate())
    .order("work_date", { ascending: false });
  check(error);
  return (data ?? [])
    .map((r: any): AttendanceRow => ({
      id: String(r.id), work_date: String(r.work_date).slice(0, 10), status: r.status, check_in: r.check_in, check_out: r.check_out,
      check_in_lat: r.check_in_lat, check_in_lng: r.check_in_lng, check_in_accuracy: r.check_in_accuracy,
      check_out_lat: r.check_out_lat, check_out_lng: r.check_out_lng, check_out_accuracy: r.check_out_accuracy,
    }))
    .sort((a: AttendanceRow, b: AttendanceRow) => b.work_date.localeCompare(a.work_date) || (a.check_in ? 0 : 1) - (b.check_in ? 0 : 1));
}

const pub = (e: SxEmployee | null) => (e ? { id: String(e.id), name: e.name, company: e.company } : null);

export async function GET(req: Request) {
  return handle(async () => {
    const me = await getMe();
    const target = new URL(req.url).searchParams.get("employee_id");
    if (target && !me.is_admin) throw new Fail("forbidden", 403);
    try {
      const admin: any = createAdminClient();
      const sx = soxiba();
      const emp = await linkedEmployee(admin, sx, target || me.id);
      const rows = emp ? await recentRows(sx, emp) : [];
      if (!target) return { rows, linked: pub(emp) };

      const { data: all, error } = await sx.from("employees").select("id, name, company, status").order("name", { ascending: true });
      check(error);
      return { rows, linked: pub(emp), options: (all ?? []).filter((e: any) => e.name && isActive(e)).map(pub) };
    } catch (e: any) {
      if (e instanceof Fail && !me.is_admin) e.detail = undefined;
      throw e;
    }
  });
}

// 定位可以没有；有就必须是合法坐标
function cleanLoc(b: any, prefix: "check_in" | "check_out") {
  const { lat, lng, accuracy } = b ?? {};
  if (typeof lat !== "number" || typeof lng !== "number" || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180))
    return { [`${prefix}_lat`]: null, [`${prefix}_lng`]: null, [`${prefix}_accuracy`]: null };
  const ok = typeof accuracy === "number" && accuracy >= 0 && accuracy < 1e8;
  return { [`${prefix}_lat`]: lat, [`${prefix}_lng`]: lng, [`${prefix}_accuracy`]: ok ? Math.round(accuracy) : null };
}

// SOXIBA 还没加定位字段时，去掉定位再存一次（与 SOXIBA 打卡页的做法一致）
async function save(run: (values: any) => Promise<{ error: any }>, values: any, loc: any) {
  let { error } = await run({ ...values, ...loc });
  if (error?.code === "PGRST204" || error?.code === "42703") ({ error } = await run(values));
  check(error);
}

export async function POST(req: Request) {
  return handle(async () => {
    const me = await getMe();
    const body = await req.json().catch(() => ({}));
    const admin: any = createAdminClient();

    if (body.action === "link") {
      if (!me.is_admin) throw new Fail("forbidden", 403);
      if (!body.employee_id) throw new Fail("bad", 400);
      if (!body.soxiba_employee_id) {
        const { error } = await admin.from("attendance_links").upsert({ employee_id: body.employee_id, soxiba_employee_id: null, match_by_name: false }, { onConflict: "employee_id" });
        check(error);
        return { ok: true };
      }
      const { data: emp, error: e1 } = await soxiba().from("employees").select("id").eq("id", body.soxiba_employee_id).maybeSingle();
      check(e1);
      if (!emp) throw new Fail("bad", 400);
      const { error } = await admin.from("attendance_links")
        .upsert({ employee_id: body.employee_id, soxiba_employee_id: String(emp.id) }, { onConflict: "employee_id" });
      if (error?.code === "23505") throw new Fail("linkTaken", 409);
      check(error);
      return { ok: true };
    }

    if (body.action !== "in" && body.action !== "out") throw new Fail("bad", 400);
    const sx = soxiba();
    const emp = await linkedEmployee(admin, sx, me.id);
    if (!emp) throw new Fail("notLinked", 409);

    // 先占位再写：两个请求同时到时只有一个能继续，避免同一天写两行（工资会多算一天）
    const now = Date.now();
    const at = new Date(now).toISOString();
    const { data: lock, error: le } = await admin.from("attendance_links")
      .update({ last_punch_at: at })
      .eq("employee_id", me.id)
      .lt("last_punch_at", new Date(now - LOCK_MS).toISOString())
      .select("employee_id");
    check(le);
    if (!lock?.length) throw new Fail("tooFast", 429);

    const rows = await recentRows(sx, emp);
    const shift = currentShift(rows, now);

    if (body.action === "in") {
      if (shift) throw new Fail("alreadyIn", 409);
      const loc = cleanLoc(body, "check_in");
      const today = rows.find((r) => r.work_date === dubaiDate(now));
      if (today) {
        // 后台已有今天这一行（例如预填的休息）：来上班就改为出勤；请假、缺勤、加班由管理员定，只补打卡时间
        const keep = ["absent", "leave", "annual_leave", "ot"].includes(today.status ?? "");
        await save((v) => sx.from("attendance").update(v).eq("id", today.id), { check_in: at, check_out: null, ...(keep ? {} : { status: "present" }) }, loc);
      } else {
        await save((v) => sx.from("attendance").insert(v), {
          user_id: null, employee_id: emp.id, employee_name: emp.name, company: emp.company,
          work_date: dubaiDate(now), check_in: at, check_out: null, status: "present", note: "GNG website check in",
        }, loc);
      }
    } else {
      // 当天可以再打一次下班卡，以最后一次为准（防误点）
      if (!shift) throw new Fail("notIn", 409);
      await save((v) => sx.from("attendance").update(v).eq("id", shift.id), { check_out: at }, cleanLoc(body, "check_out"));
    }
    return { rows: await recentRows(sx, emp), linked: pub(emp) };
  });
}
