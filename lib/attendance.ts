// 放置位置：lib/attendance.ts
// 打卡共用的类型和时间工具（浏览器和服务端都能用）。日期一律按迪拜时间。
// 字段名与 SOXIBA 的 attendance 表一致。
export type AttendanceRow = {
  id: string; work_date: string; status: string | null;
  check_in: string | null; check_out: string | null;
  check_in_lat?: number | null; check_in_lng?: number | null; check_in_accuracy?: number | null;
  check_out_lat?: number | null; check_out_lng?: number | null; check_out_accuracy?: number | null;
};

const DUBAI = 4 * 3600000;
// 忘打下班卡时，超过这个时长就不再算同一班（跨夜班仍可打下班卡）
const MAX_SHIFT_MS = 16 * 3600000;

export const dubaiDate = (ms: number = Date.now()) => new Date(ms + DUBAI).toISOString().slice(0, 10);
export const dubaiTime = (v: string | number) => new Date(new Date(v).getTime() + DUBAI).toISOString().slice(11, 16);
export const showDate = (d: string) => d.slice(0, 10).split("-").reverse().join("/");
export const mapUrl = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;

// 当前这一班：今天已打上班卡的记录；或昨天上班、还没打下班卡且不超过 16 小时的
export function currentShift(rows: AttendanceRow[], now: number = Date.now()): AttendanceRow | null {
  const today = dubaiDate(now);
  const punched = rows.filter((r) => r.check_in);
  return punched.find((r) => r.work_date.slice(0, 10) === today)
    ?? punched.find((r) => !r.check_out && now - new Date(r.check_in!).getTime() < MAX_SHIFT_MS)
    ?? null;
}

export function workedText(r: AttendanceRow, zh = true) {
  if (!r.check_in || !r.check_out) return "";
  const m = Math.max(0, Math.floor((new Date(r.check_out).getTime() - new Date(r.check_in).getTime()) / 60000));
  return zh ? `${Math.floor(m / 60)}小时${m % 60}分` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

// 没有打卡时间的日子（SOXIBA 后台标的休息、请假等）
const STATUS: Record<string, [string, string]> = {
  off: ["休息", "Off"], absent: ["缺勤", "Absent"], leave: ["事假", "Leave"], annual_leave: ["年假", "Annual leave"], ot: ["加班", "OT"], present: ["出勤", "Present"], pending: ["待定", "Pending"],
};
export const statusText = (s: string | null, zh = true) => STATUS[s ?? ""]?.[zh ? 0 : 1] ?? "–";
