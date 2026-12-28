"use client";

// 放置位置：app/_shared/PunchBar.tsx
// 「每日任务」标题后面的 Check in / Check out。记录直接写进 SOXIBA 考勤（soxiba.com/admin）。
//   · 自己的页面：两个按钮，只能给自己打卡
//   · 管理员看别人的页面：只显示时间；「设置」里选对应的 SOXIBA 员工
import React, { useEffect, useState } from "react";
import { currentShift, dubaiDate, dubaiTime, mapUrl, statusText, type AttendanceRow } from "@/lib/attendance";

type Sx = { id: string; name: string; company: string };
type Resp = { rows: AttendanceRow[]; linked: Sx | null; options?: Sx[] };

const T = {
  zh: {
    locating: "定位中…", saving: "保存中…", okIn: "Check in 成功", okOut: "Check out 成功", noLoc: "（没有定位）",
    again: "再点一次会把下班时间改成现在", notYet: "今天未打卡",
    err: { auth: "登录已过期，请重新登录。", notReady: "打卡还没开通，请联系管理员。", noAccess: "打卡暂时不能用，请联系管理员。", notLinked: "还没有对应到 SOXIBA 考勤名单，请联系管理员设置。", tooFast: "刚刚已经打过卡。", alreadyIn: "已经 Check in 过了。", notIn: "还没有 Check in。", fail: "没有成功，请检查网络后再试。" } as Record<string, string>,
  },
  en: {
    locating: "Locating…", saving: "Saving…", okIn: "Checked in", okOut: "Checked out", noLoc: " (no location)",
    again: "Tap again to change your check-out time to now", notYet: "Not checked in today",
    err: { auth: "Your session expired. Please sign in again.", notReady: "Check-in is not set up yet. Please contact your admin.", noAccess: "Check-in is not available right now. Please contact your admin.", notLinked: "You are not linked to the SOXIBA attendance list yet. Please contact your admin.", tooFast: "You just checked in or out.", alreadyIn: "You have already checked in.", notIn: "You have not checked in yet.", fail: "That did not go through. Check your connection and try again." } as Record<string, string>,
  },
};
const ADMIN_ERR: Record<string, string> = {
  notReady: "打卡还没开通：请在 GNG 的 Supabase 运行 20261228_attendance_links.sql。",
  noAccess: "没有权限读写考勤：请在 SOXIBA 的 Supabase 运行 20261228_attendance_grants.sql。",
};

type Loc = { lat: number; lng: number; accuracy: number };
// 拿不到定位（拒绝 / 超时）返回 null，不影响打卡
function getLocation(): Promise<Loc | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) { resolve(null); return; }
    const timer = setTimeout(() => resolve(null), 15000); // 一直不理会授权弹窗时的兜底
    const finish = (v: Loc | null) => { clearTimeout(timer); resolve(v); };
    navigator.geolocation.getCurrentPosition(
      (p) => finish({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => finish(null),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  });
}

const norm = (s: string) => s.trim().toUpperCase().replace(/\s+/g, " ");
// 同名的 SOXIBA 员工；只有一位时才预先选好
const sameName = (options: Sx[], name: string) => { const m = options.filter((o) => norm(o.name) === norm(name)); return m.length === 1 ? m[0] : null; };

const post = async (body: any) => {
  try {
    const r = await fetch("/api/attendance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    return r.ok ? { data: d, error: "" } : { data: null, error: d.error || "fail" };
  } catch { return { data: null, error: "fail" }; }
};

export default function PunchBar({ emp, self, isAdmin = false, lang = "zh" }: { emp: { id: string; name: string }; self: boolean; isAdmin?: boolean; lang?: "zh" | "en" }) {
  const t = T[lang];
  const [data, setData] = useState<Resp | null>(null);
  const [loadErr, setLoadErr] = useState<{ code: string; detail?: string } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<{ action: "in" | "out"; step: "locating" | "saving" } | null>(null);
  const [setup, setSetup] = useState(false);
  const [pick, setPick] = useState("");
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => { setData(null); setLoadErr(null); setMsg(null); setSetup(false); }, [emp.id]);
  useEffect(() => {
    let live = true;
    fetch(isAdmin ? `/api/attendance?employee_id=${emp.id}` : "/api/attendance", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!live) return;
        if (r.ok) { setData(d); setLoadErr(null); } else setLoadErr({ code: d.error || "fail", detail: d.detail });
      })
      .catch(() => { if (live) setLoadErr({ code: "fail" }); });
    return () => { live = false; };
  }, [emp.id, isAdmin, version]);
  // 从后台切回来时刷新，避免还显示昨天的状态
  useEffect(() => {
    const onShow = () => { if (document.visibilityState === "visible") reload(); };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, []);

  const linked = data?.linked ?? null;
  const shift = data ? currentShift(data.rows) : null;
  const today = data?.rows.find((r) => r.work_date === dubaiDate());

  const punch = async (action: "in" | "out") => {
    setMsg(null); setBusy({ action, step: "locating" });
    const loc = await getLocation();
    setBusy({ action, step: "saving" });
    const { data: d, error } = await post({ action, ...(loc ?? {}) });
    if (d) {
      setData((prev) => ({ ...prev, ...d }));
      setMsg({ ok: true, text: (action === "in" ? t.okIn : t.okOut) + (loc ? "" : t.noLoc) });
    } else { setMsg({ ok: false, text: t.err[error] ?? t.err.fail }); reload(); }
    setBusy(null);
  };

  const openSetup = () => { setMsg(null); setPick(linked?.id ?? sameName(data?.options ?? [], emp.name)?.id ?? ""); setSetup((v) => !v); };
  const saveLink = async () => {
    setSaving(true); setMsg(null);
    const { error } = await post({ action: "link", employee_id: emp.id, soxiba_employee_id: pick || null });
    setSaving(false);
    if (error) { setMsg({ ok: false, text: error === "linkTaken" ? "这位 SOXIBA 员工已经对应了另一个 GNG 账号。" : "没有保存成功，请再试一次。" }); return; }
    setSetup(false); reload();
  };

  const btn = (action: "in" | "out", color: string) => {
    const at = action === "in" ? shift?.check_in : shift?.check_out;
    const label = action === "in" ? "Check in" : "Check out";
    const off = !!busy || !linked || (action === "in" ? !!shift : !shift);
    return (
      <button key={action} disabled={off} onClick={() => punch(action)} title={action === "out" && at ? t.again : undefined}
        style={{ fontSize: 14, fontWeight: 600, padding: "8px 11px", borderRadius: 8, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", cursor: off ? "default" : "pointer",
          border: `1px solid ${at ? color : off ? "#e2e8f0" : color}`, background: at ? "#fff" : off ? "#f1f5f9" : color, color: at ? color : off ? "#64748b" : "#fff" }}>
        {busy?.action === action ? t[busy.step] : at ? `${label} ${dubaiTime(at)}` : label}
      </button>
    );
  };
  const place = (lat?: number | null, lng?: number | null) => lat != null && lng != null && <a href={mapUrl(lat, lng)} target="_blank" rel="noreferrer" style={{ color: "#1d4ed8", marginLeft: 4 }}>位置</a>;

  if (!data && !loadErr) return null;
  return (
    <div style={{ minWidth: 0, flex: "1 1 260px", fontSize: 13 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        {data && self && (linked || isAdmin) && <>{btn("in", "#047857")}{btn("out", "#b45309")}</>}
        {data && !self && linked && (shift ? (
          <span style={{ display: "flex", gap: 12, flexWrap: "wrap", fontVariantNumeric: "tabular-nums" }}>
            <span>Check in <b>{dubaiTime(shift.check_in!)}</b>{place(shift.check_in_lat, shift.check_in_lng)}</span>
            <span>Check out <b>{shift.check_out ? dubaiTime(shift.check_out) : "--:--"}</b>{shift.check_out && place(shift.check_out_lat, shift.check_out_lng)}</span>
          </span>
        ) : <span style={{ color: "#64748b" }}>{today?.status && today.status !== "present" ? statusText(today.status) : t.notYet}</span>)}
        {isAdmin && linked && <a href={`https://soxiba.com/admin/attendance?company=${encodeURIComponent(linked.company)}&name=${encodeURIComponent(linked.name)}&month=${dubaiDate().slice(0, 7)}`} target="_blank" rel="noreferrer" title={`${linked.name}（${linked.company}）`} style={{ color: "#1d4ed8", whiteSpace: "nowrap" }}>SOXIBA 考勤 →</a>}
        {isAdmin && data && !linked && <span style={{ color: "#9a3412" }}>未对应 SOXIBA 员工</span>}
        {isAdmin && data && <button onClick={openSetup} style={{ ...small, padding: "3px 10px" }}>设置</button>}
        {!isAdmin && data && !linked && <span style={{ color: "#64748b" }}>{t.err.notLinked}</span>}
      </div>
      {loadErr && (
        <div style={{ color: "#9a3412", lineHeight: 1.6 }}>
          {(isAdmin && ADMIN_ERR[loadErr.code]) || (isAdmin ? "考勤读取失败，请刷新页面。" : t.err[loadErr.code] ?? t.err.fail)}
          {loadErr.detail && <div style={{ color: "#64748b", wordBreak: "break-word" }}>错误信息：{loadErr.detail}</div>}
        </div>
      )}
      {setup && data?.options && (
        <div style={{ marginTop: 8, padding: "10px 12px", borderRadius: 8, background: "#fff", border: "1px solid #e2e8f0" }}>
          <div style={{ marginBottom: 8, color: "#475569", lineHeight: 1.6 }}>{emp.name} 在 SOXIBA 是哪位员工？打卡会记到这个人名下，也会算进工资的出勤天数。{!linked && (sameName(data.options, emp.name) ? "已按相同名字选好，核对后点「保存」。" : "没有找到唯一同名的员工，请手动选。")}</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="SOXIBA 员工" style={{ flex: "1 1 180px", minWidth: 0, padding: "7px 8px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontSize: 14 }}>
              <option value="">不对应（不能打卡）</option>
              {data.options.map((o) => <option key={o.id} value={o.id}>{o.name}（{o.company}）</option>)}
            </select>
            <button disabled={saving || pick === (linked?.id ?? "")} onClick={saveLink} style={{ ...small, background: "#0f172a", borderColor: "#0f172a", color: "#fff", opacity: saving || pick === (linked?.id ?? "") ? 0.5 : 1 }}>{saving ? "保存中…" : "保存"}</button>
            <button onClick={() => { setSetup(false); setMsg(null); }} style={small}>取消</button>
          </div>
        </div>
      )}
      {msg && <div role="status" style={{ marginTop: 6, fontWeight: 600, color: msg.ok ? "#047857" : "#be123c" }}>{msg.text}</div>}
    </div>
  );
}

const small: React.CSSProperties = { fontSize: 13, padding: "6px 12px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#334155", cursor: "pointer", whiteSpace: "nowrap" };
