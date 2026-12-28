"use client";

// 放置位置：app/clock/ClockBoard.tsx
// 手机打卡页：上班 / 下班按钮 + 自己最近 31 天的记录。中英文跟登录页的选择一致。
import React, { useEffect, useState } from "react";
import { currentShift, dubaiDate, dubaiTime, showDate, statusText, workedText, type AttendanceRow } from "@/lib/attendance";

const NL_ZH = "你的账号还没有对应到考勤名单，请联系管理员设置。";
const NL_EN = "Your account is not linked to the attendance list yet. Please contact your admin.";

const T = {
  zh: {
    title: "打卡", tasks: "我的任务", in: "上班打卡", out: "下班打卡", again: "重新打下班卡",
    locating: "正在定位…", saving: "正在保存…", loading: "读取中…",
    inAt: "上班", outAt: "下班", notYet: "今天还没有打卡", working: "上班中", done: "今天已下班",
    againHint: "点错了或又回来上班？可以再打一次，下班时间以最后一次为准。",
    okIn: "上班打卡成功", okOut: "下班打卡成功", noLoc: "（没有定位）",
    locHint: "打卡时会记录你的位置，请在手机弹出提示时点「允许」。",
    history: "最近打卡", none: "还没有记录", missing: "未打下班卡",
    err: { auth: "登录已过期，请重新登录。", notReady: "打卡功能还没开通，请联系管理员。", notLinked: NL_ZH, tooFast: "刚刚已经打过卡，请看下面的记录。", alreadyIn: "你已经打过上班卡了。", notIn: "还没有打上班卡。", fail: "打卡没有成功，请检查网络后再试。" } as Record<string, string>,
  },
  en: {
    title: "Clock in / out", tasks: "My tasks", in: "Clock in", out: "Clock out", again: "Clock out again",
    locating: "Getting location…", saving: "Saving…", loading: "Loading…",
    inAt: "In", outAt: "Out", notYet: "Not clocked in today", working: "Working", done: "Clocked out",
    againHint: "Tapped by mistake or came back to work? Clock out again. The last time counts.",
    okIn: "Clocked in", okOut: "Clocked out", noLoc: " (no location)",
    locHint: "Your location is saved when you clock in or out. Please tap Allow when your phone asks.",
    history: "Recent records", none: "No records yet", missing: "No clock-out",
    err: { auth: "Your session expired. Please sign in again.", notReady: "Clock-in is not set up yet. Please contact your admin.", notLinked: NL_EN, tooFast: "You just clocked in or out. Please check the records below.", alreadyIn: "You have already clocked in.", notIn: "You have not clocked in yet.", fail: "That did not go through. Check your connection and try again." } as Record<string, string>,
  },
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

export default function ClockBoard({ name, home }: { name: string; home: string }) {
  const [lang, setLang] = useState<"zh" | "en">("zh");
  const [now, setNow] = useState<number | null>(null);
  const [rows, setRows] = useState<AttendanceRow[] | null>(null);
  const [linked, setLinked] = useState(true);
  const [busy, setBusy] = useState<"" | "locating" | "saving">("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const t = T[lang];

  const load = async (tt: typeof t) => {
    try {
      const r = await fetch("/api/attendance", { cache: "no-store" });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { setRows(d.rows); setLinked(!!d.linked); }
      else setMsg({ ok: false, text: tt.err[d.error] ?? tt.err.fail });
    } catch { setMsg({ ok: false, text: tt.err.fail }); }
  };

  useEffect(() => {
    let l: string | null = null;
    try { l = localStorage.getItem("gng_lang"); } catch {}
    if (l !== "zh" && l !== "en") l = (navigator.language || "zh").toLowerCase().startsWith("zh") ? "zh" : "en";
    setLang(l as "zh" | "en");
    load(T[l as "zh" | "en"]);
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    // 手机从后台切回来时刷新，避免显示昨天的状态
    const onShow = () => { if (document.visibilityState === "visible") load(T[l as "zh" | "en"]); };
    document.addEventListener("visibilitychange", onShow);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onShow); };
  }, []);

  const chooseLang = (l: "zh" | "en") => { setLang(l); setMsg(null); try { localStorage.setItem("gng_lang", l); } catch {} };

  const punch = async (action: "in" | "out") => {
    setMsg(null); setBusy("locating");
    const loc = await getLocation();
    setBusy("saving");
    try {
      const r = await fetch("/api/attendance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...(loc ?? {}) }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setRows(d.rows);
        setMsg({ ok: true, text: (action === "in" ? t.okIn : t.okOut) + (loc ? "" : t.noLoc) });
      } else {
        setMsg({ ok: false, text: t.err[d.error] ?? t.err.fail });
        if (r.status === 409 || r.status === 429) load(t);
      }
    } catch { setMsg({ ok: false, text: t.err.fail }); }
    setBusy("");
  };

  const shift = rows && now ? currentShift(rows, now) : null;
  const state = !shift ? "notYet" : shift.check_out ? "done" : "working";
  const action = shift ? "out" : "in";

  return (
    <div style={{ minHeight: "100vh", background: "#f8fafc", color: "#1e293b", fontFamily: 'system-ui,-apple-system,"PingFang SC",sans-serif' }}>
      <header style={{ background: "#0f172a" }}>
        <div style={{ maxWidth: 480, margin: "0 auto", padding: "0 16px", height: 56, display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ color: "#fbbf24", fontWeight: 600, fontSize: 15, marginRight: "auto" }}>GNG {t.title}</span>
          {(["zh", "en"] as const).map((l) => (
            <button key={l} onClick={() => chooseLang(l)} style={{ fontSize: 12, padding: "3px 10px", borderRadius: 999, border: "1px solid #334155", cursor: "pointer", background: lang === l ? "#fbbf24" : "transparent", color: lang === l ? "#0f172a" : "#cbd5e1" }}>{l === "zh" ? "中文" : "English"}</button>
          ))}
          <a href={home} style={{ color: "#cbd5e1", textDecoration: "none", fontSize: 14, marginLeft: 6, whiteSpace: "nowrap" }}>{t.tasks}</a>
        </div>
      </header>

      <main style={{ maxWidth: 480, margin: "0 auto", padding: 16 }}>
        <section style={{ ...card, textAlign: "center", padding: "24px 20px" }}>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{name}</div>
          <div style={{ fontSize: 44, fontWeight: 700, margin: "10px 0 0", fontVariantNumeric: "tabular-nums", minHeight: 54 }}>{now ? dubaiTime(now) : ""}</div>
          <div style={{ fontSize: 14, color: "#64748b", minHeight: 20 }}>{now ? `${showDate(dubaiDate(now))} · Dubai` : ""}</div>

          {rows && !linked && <div style={{ marginTop: 18, padding: "10px 12px", borderRadius: 8, fontSize: 15, color: "#9a3412", background: "#fff7ed" }}>{t.err.notLinked}</div>}
          {rows && linked && (
            <>
              <div style={{ margin: "18px 0 14px", fontSize: 15, fontWeight: 600, color: state === "working" ? "#047857" : "#475569" }}>
                {t[state]}
                {shift && <div style={{ fontWeight: 400, color: "#475569", marginTop: 4 }}>{t.inAt} {dubaiTime(shift.check_in!)}{shift.check_out && ` · ${t.outAt} ${dubaiTime(shift.check_out)}`}</div>}
              </div>
              <button disabled={!!busy} onClick={() => punch(action)}
                style={{ width: "100%", padding: "18px 12px", fontSize: 20, fontWeight: 700, borderRadius: 12, cursor: "pointer", opacity: busy ? 0.6 : 1,
                  border: state === "done" ? "1px solid #cbd5e1" : "none",
                  background: state === "notYet" ? "#059669" : state === "working" ? "#d97706" : "#fff",
                  color: state === "done" ? "#334155" : "#fff" }}>
                {busy ? t[busy] : state === "notYet" ? t.in : state === "working" ? t.out : t.again}
              </button>
              <p style={{ fontSize: 13, color: "#64748b", lineHeight: 1.6, margin: "12px 0 0" }}>{state === "done" ? t.againHint : t.locHint}</p>
            </>
          )}
          {!rows && !msg && <div style={{ marginTop: 18, color: "#64748b" }}>{t.loading}</div>}
          {msg && <div role="status" style={{ marginTop: 14, padding: "10px 12px", borderRadius: 8, fontSize: 15, fontWeight: 600, color: msg.ok ? "#047857" : "#be123c", background: msg.ok ? "#ecfdf5" : "#fff1f2" }}>{msg.text}</div>}
        </section>

        {rows && linked && (
          <section style={{ ...card, marginTop: 16, padding: "14px 18px" }}>
            <h2 style={{ fontSize: 15, fontWeight: 600, margin: "0 0 6px" }}>{t.history}</h2>
            {rows.length === 0 && <div style={{ fontSize: 14, color: "#64748b" }}>{t.none}</div>}
            {rows.map((r) => (
              <div key={r.id} style={{ display: "flex", gap: 10, fontSize: 14, padding: "8px 0", borderTop: "1px solid #f1f5f9", fontVariantNumeric: "tabular-nums" }}>
                <span style={{ color: "#475569" }}>{showDate(r.work_date)}</span>
                <span style={{ marginLeft: "auto" }}>{!r.check_in ? <span style={{ color: "#64748b" }}>{statusText(r.status, lang === "zh")}</span> : <>{dubaiTime(r.check_in)} – {r.check_out ? dubaiTime(r.check_out) : r.id === shift?.id ? "…" : <span style={{ color: "#be123c" }}>{t.missing}</span>}</>}</span>
                {r.check_in && r.check_out && <span style={{ color: "#64748b", minWidth: 84, textAlign: "right" }}>{workedText(r, lang === "zh")}</span>}
              </div>
            ))}
          </section>
        )}
      </main>
    </div>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e2e8f0", borderRadius: 14 };
