"use client";

// 放置位置：app/admin/logins/LoginsBoard.tsx
// 登录记录页面：上面是每个人的概况，下面是登录明细（点某个人只看他的记录）
// 语言跟登录时选的一致（localStorage gng_lang）

import React, { useEffect, useMemo, useState } from "react";

type Person = {
  id: string; name: string; username: string | null; role: string | null;
  isAdmin: boolean; isManager: boolean; hasAccount: boolean;
  lastSeenAt: string | null; lastSignInAt: string | null;
};
type Log = { id: string; employee_id: string | null; username: string | null; event: "login" | "fail" | "logout" | "visit"; ip: string | null; location: string | null; user_agent: string | null; created_at: string };
type Lang = "zh" | "en";

const ONLINE_MS = 10 * 60000; // 10 分钟内打开过页面 = 在线
const DAY = 86400000;
const DUBAI = 4 * 3600000;
const dayNo = (ms: number) => Math.floor((ms + DUBAI) / DAY);
// 几个时间里取最新的一个
const latest = (...xs: (string | null | undefined)[]) =>
  xs.filter((x): x is string => !!x).sort((a, b) => new Date(a).getTime() - new Date(b).getTime()).pop() ?? null;

const T = {
  zh: {
    title: "登录记录", sub: "每个人的登录情况（迪拜时间）", back: "← 返回",
    online: "在线", today: "今天来过", daysAgo: (n: number) => `${n} 天未登录`, never: "从未登录", noAccount: "未开通账号",
    cName: "姓名", cStatus: "状态", cLastSeen: "最近打开系统", cLastLogin: "最近输密码登录", c7: "近 7 天来过", c7f: "近 7 天失败",
    statOnline: "现在在线", statToday: "今天来过", statAway: "3 天以上没来", statFail: "近 7 天登录失败",
    logs: "登录明细（最近 30 天）", all: "全部", visit: "打开系统", login: "输密码登录", fail: "失败", logout: "退出", days: (n: number) => `${n} 天`,
    lTime: "时间", lWho: "人员", lEvent: "结果", lDevice: "设备", lPlace: "IP / 地点",
    none: "暂无记录", showAll: "显示全部人员", only: (n: string) => `只看：${n}`, unknown: (u: string) => `未知用户「${u}」`,
    missing: "还没有运行登录记录的 SQL（supabase/migrations/20261209_login_logs.sql）。运行后才会开始记录明细；上面的「最近输密码登录」来自登录账号，现在就能看。",
    justNow: "刚刚", minAgo: (n: number) => `${n} 分钟前`, hrAgo: (n: number) => `${n} 小时前`, dAgo: (n: number) => `${n} 天前`,
    admin: "管理员", manager: "经理", more: (n: number) => `还有 ${n} 条，只显示最近 300 条`,
  },
  en: {
    title: "Login activity", sub: "Everyone's sign-in status (Dubai time)", back: "← Back",
    online: "Online", today: "Active today", daysAgo: (n: number) => `Away ${n} day${n > 1 ? "s" : ""}`, never: "Never signed in", noAccount: "No account",
    cName: "Name", cStatus: "Status", cLastSeen: "Last opened", cLastLogin: "Last password sign-in", c7: "Days active (7d)", c7f: "Failed (7d)",
    statOnline: "Online now", statToday: "Active today", statAway: "Away 3+ days", statFail: "Failed sign-ins (7d)",
    logs: "Sign-in log (last 30 days)", all: "All", visit: "Opened", login: "Password sign-in", fail: "Failed", logout: "Sign-out", days: (n: number) => `${n} d`,
    lTime: "Time", lWho: "Person", lEvent: "Result", lDevice: "Device", lPlace: "IP / Location",
    none: "No records", showAll: "Show everyone", only: (n: string) => `Only: ${n}`, unknown: (u: string) => `Unknown user "${u}"`,
    missing: "The login-log SQL (supabase/migrations/20261209_login_logs.sql) has not been run yet. Detailed records start after it runs; \"Last password sign-in\" above already works.",
    justNow: "just now", minAgo: (n: number) => `${n} min ago`, hrAgo: (n: number) => `${n} h ago`, dAgo: (n: number) => `${n} d ago`,
    admin: "Admin", manager: "Manager", more: (n: number) => `${n} more — showing latest 300`,
  },
};

function useLang(): Lang {
  const [lang, setLang] = useState<Lang>("zh");
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("gng_lang"); } catch {}
    if (saved === "zh" || saved === "en") { setLang(saved); return; }
    setLang((navigator.language || "zh").toLowerCase().startsWith("zh") ? "zh" : "en");
  }, []);
  return lang;
}

const fmt = (iso: string | null) => {
  if (!iso) return "—";
  const d = new Date(new Date(iso).getTime() + DUBAI);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
};

function device(ua: string | null) {
  if (!ua) return "—";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android"
    : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  const br = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /CriOS|Chrome\//.test(ua) ? "Chrome"
    : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return [os, br].filter(Boolean).join(" · ") || ua.slice(0, 40);
}

export default function LoginsBoard({ people, logs, tableMissing, now }: { people: Person[]; logs: Log[]; tableMissing: boolean; now: number }) {
  const lang = useLang();
  const t = T[lang];
  const [who, setWho] = useState<string | null>(null);
  const [ev, setEv] = useState<"all" | Log["event"]>("all");

  const ago = (iso: string | null) => {
    if (!iso) return "";
    const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
    if (m < 1) return t.justNow;
    if (m < 60) return t.minAgo(m);
    if (m < 1440) return t.hrAgo(Math.floor(m / 60));
    return t.dAgo(Math.floor(m / 1440));
  };

  const byId = useMemo(() => Object.fromEntries(people.map((p) => [p.id, p])), [people]);

  const rows = useMemo(() => {
    const week = now - 7 * DAY;
    return people.map((p) => {
      const mine = logs.filter((l) => l.employee_id === p.id && new Date(l.created_at).getTime() >= week);
      // 最近登录：明细里的登录 和 登录账号上的时间，取较新的
      const lastLogin = latest(p.lastSignInAt, logs.find((l) => l.employee_id === p.id && l.event === "login")?.created_at);
      const lastActive = latest(p.lastSeenAt, lastLogin);
      const ms = lastActive ? new Date(lastActive).getTime() : 0;
      let status: { label: string; color: string; bg: string; rank: number };
      if (!p.hasAccount) status = { label: t.noAccount, color: "#94a3b8", bg: "#f8fafc", rank: 5 };
      else if (!lastActive) status = { label: t.never, color: "#64748b", bg: "#f1f5f9", rank: 4 };
      else if (now - ms <= ONLINE_MS) status = { label: t.online, color: "#047857", bg: "#ecfdf5", rank: 0 };
      else if (dayNo(ms) === dayNo(now)) status = { label: t.today, color: "#1d4ed8", bg: "#eff6ff", rank: 1 };
      else {
        const n = dayNo(now) - dayNo(ms);
        status = n >= 3 ? { label: t.daysAgo(n), color: "#be123c", bg: "#fff1f2", rank: 3 } : { label: t.daysAgo(n), color: "#b45309", bg: "#fffbeb", rank: 2 };
      }
      return {
        p, lastLogin, lastActive, status, ms,
        // 来过几天：有「打开系统」或「登录」的不同日期数
        days7: new Set([
          ...mine.filter((l) => l.event === "login" || l.event === "visit").map((l) => dayNo(new Date(l.created_at).getTime())),
          ...(lastActive && ms >= week ? [dayNo(ms)] : []), // 最近打开那天也算（当天第一次打开可能早于记录功能上线）
        ]).size,
        fails7: mine.filter((l) => l.event === "fail").length,
      };
    }).sort((a, b) => a.status.rank - b.status.rank || b.ms - a.ms);
  }, [people, logs, now, t]);

  const stat = {
    online: rows.filter((r) => r.status.rank === 0).length,
    today: rows.filter((r) => r.status.rank <= 1).length,
    away: rows.filter((r) => r.status.rank === 3 || r.status.rank === 4).length,
    fail: logs.filter((l) => l.event === "fail" && new Date(l.created_at).getTime() >= now - 7 * DAY).length,
  };

  const shown = logs.filter((l) => (!who || l.employee_id === who) && (ev === "all" || l.event === ev));
  const EV: Record<Log["event"], { label: string; color: string; bg: string }> = {
    visit: { label: t.visit, color: "#1d4ed8", bg: "#eff6ff" },
    login: { label: t.login, color: "#047857", bg: "#ecfdf5" },
    fail: { label: t.fail, color: "#be123c", bg: "#fff1f2" },
    logout: { label: t.logout, color: "#475569", bg: "#f1f5f9" },
  };

  const th: React.CSSProperties = { textAlign: "left", fontSize: 12, fontWeight: 600, color: "#64748b", padding: "10px 12px", borderBottom: "1px solid #e2e8f0", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { fontSize: 14, padding: "10px 12px", borderBottom: "1px solid #f1f5f9", whiteSpace: "nowrap" };
  const tag = (label: string, color: string, bg: string) => (
    <span style={{ fontSize: 12, padding: "2px 8px", borderRadius: 999, color, background: bg, border: `1px solid ${color}22`, whiteSpace: "nowrap" }}>{label}</span>
  );

  return (
    <div style={{ minHeight: "100vh", background: "#f8fafc", fontFamily: 'system-ui,-apple-system,"PingFang SC",sans-serif', color: "#1e293b" }}>
      <style>{`
        .lg-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 20px; }
        .lg-row:hover { background: #f8fafc; }
        @media (max-width: 600px) {
          .lg-stats { grid-template-columns: repeat(2, 1fr); }
          .lg-main { padding: 16px 12px !important; }
          .lg-head { padding: 0 12px !important; }
        }
      `}</style>
      <header style={{ background: "#0f172a", color: "#f1f5f9", position: "sticky", top: 0, zIndex: 10 }}>
        <div className="lg-head" style={{ maxWidth: 1100, margin: "0 auto", padding: "0 24px", height: 56, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ color: "#fbbf24", fontFamily: "ui-monospace,monospace", letterSpacing: ".16em", fontSize: 13, whiteSpace: "nowrap" }}>● ADMIN.GNGNT.COM</span>
          <a href="/admin" style={{ color: "#cbd5e1", textDecoration: "none", fontSize: 14 }}>{t.back}</a>
        </div>
      </header>

      <main className="lg-main" style={{ maxWidth: 1100, margin: "0 auto", padding: 24 }}>
        <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>{t.title}</h2>
        <p style={{ fontSize: 14, color: "#64748b", marginTop: 2, marginBottom: 20 }}>{t.sub}</p>

        {tableMissing && (
          <div style={{ background: "#fffbeb", border: "1px solid #fde68a", color: "#92400e", borderRadius: 10, padding: "10px 14px", fontSize: 13, marginBottom: 16 }}>{t.missing}</div>
        )}

        <div className="lg-stats">
          {([[t.statOnline, stat.online, "#047857"], [t.statToday, stat.today, "#1d4ed8"], [t.statAway, stat.away, "#be123c"], [t.statFail, stat.fail, "#b45309"]] as [string, number, string][]).map(([l, v, c], i) => (
            <div key={i} style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 16 }}>
              <div style={{ fontSize: 22, fontWeight: 700, color: c }}>{v}</div>
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>{l}</div>
            </div>
          ))}
        </div>

        {/* 每个人的概况 */}
        <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, overflowX: "auto", marginBottom: 28 }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>{t.cName}</th><th style={th}>{t.cStatus}</th><th style={th}>{t.cLastSeen}</th>
                <th style={th}>{t.cLastLogin}</th><th style={{ ...th, textAlign: "right" }}>{t.c7}</th><th style={{ ...th, textAlign: "right" }}>{t.c7f}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ p, lastLogin, lastActive, status, days7, fails7 }) => {
                const on = who === p.id;
                return (
                  <tr key={p.id} className="lg-row" onClick={() => setWho(on ? null : p.id)}
                    style={{ cursor: "pointer", background: on ? "#eff6ff" : undefined }}>
                    <td style={td}>
                      <div style={{ fontWeight: 600 }}>
                        {p.name}
                        {(p.isAdmin || p.isManager) && <span style={{ fontSize: 11, color: "#94a3b8", fontWeight: 400, marginLeft: 6 }}>{p.isAdmin ? t.admin : t.manager}</span>}
                      </div>
                      <div style={{ fontSize: 12, color: "#94a3b8" }}>{p.username ?? ""}</div>
                    </td>
                    <td style={td}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        {status.rank === 0 && <span style={{ width: 8, height: 8, borderRadius: 999, background: "#10b981" }} />}
                        {tag(status.label, status.color, status.bg)}
                      </span>
                    </td>
                    <td style={td}>{fmt(lastActive)}<div style={{ fontSize: 12, color: "#94a3b8" }}>{ago(lastActive)}</div></td>
                    <td style={{ ...td, color: "#64748b" }}>{fmt(lastLogin)}<div style={{ fontSize: 12, color: "#94a3b8" }}>{ago(lastLogin)}</div></td>
                    <td style={{ ...td, textAlign: "right", fontWeight: 600 }}>{t.days(days7)}</td>
                    <td style={{ ...td, textAlign: "right", fontWeight: 600, color: fails7 ? "#be123c" : "#cbd5e1" }}>{fails7}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* 登录明细 */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
          <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>
            {t.logs}
            {who && <span style={{ fontSize: 13, fontWeight: 400, color: "#1d4ed8", marginLeft: 10 }}>{t.only(byId[who]?.name ?? "")}</span>}
          </h3>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {who && <button onClick={() => setWho(null)} style={pill(false)}>{t.showAll}</button>}
            {(["all", "visit", "login", "fail", "logout"] as const).map((k) => (
              <button key={k} onClick={() => setEv(k)} style={pill(ev === k)}>{k === "all" ? t.all : EV[k].label}</button>
            ))}
          </div>
        </div>
        <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr><th style={th}>{t.lTime}</th><th style={th}>{t.lWho}</th><th style={th}>{t.lEvent}</th><th style={th}>{t.lDevice}</th><th style={th}>{t.lPlace}</th></tr>
            </thead>
            <tbody>
              {shown.slice(0, 300).map((l) => {
                const p = l.employee_id ? byId[l.employee_id] : null;
                const e = EV[l.event];
                return (
                  <tr key={l.id} className="lg-row">
                    <td style={td}>{fmt(l.created_at)}</td>
                    <td style={td}>{p ? p.name : <span style={{ color: "#be123c" }}>{t.unknown(l.username ?? "")}</span>}</td>
                    <td style={td}>{tag(e.label, e.color, e.bg)}</td>
                    <td style={td}>{device(l.user_agent)}</td>
                    <td style={{ ...td, color: "#64748b" }}>{[l.ip, l.location].filter(Boolean).join(" · ") || "—"}</td>
                  </tr>
                );
              })}
              {!shown.length && (
                <tr><td colSpan={5} style={{ ...td, textAlign: "center", color: "#94a3b8", padding: 28 }}>{t.none}</td></tr>
              )}
            </tbody>
          </table>
          {shown.length > 300 && <div style={{ fontSize: 12, color: "#94a3b8", padding: "8px 12px" }}>{t.more(shown.length - 300)}</div>}
        </div>
      </main>
    </div>
  );
}

const pill = (on: boolean): React.CSSProperties => ({
  background: on ? "#0f172a" : "#fff", color: on ? "#fff" : "#334155",
  border: `1px solid ${on ? "#0f172a" : "#cbd5e1"}`, borderRadius: 999, padding: "5px 12px", fontSize: 13, cursor: "pointer",
});
