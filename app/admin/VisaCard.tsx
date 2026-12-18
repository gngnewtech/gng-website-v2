"use client";

// 放置位置：app/admin/VisaCard.tsx
// 管理员详情页上的签证卡片：数据来自 SOXIBA（soxiba.com/admin/visa），这里只显示进度和链接。
import React, { useEffect, useState } from "react";

const SOXIBA = "https://soxiba.com";

type OpenApp = { id: number; employee_name: string; work_company: string; visa_company: string; visa_type: string; family_name: string | null; status: string; apply_date: string | null };
type Expiring = { name: string; company: string; visa_expire_date: string };
type Resp = { configured?: boolean; error?: string; open: OpenApp[]; expiring: Expiring[] };

const TYPE: Record<string, string> = { new: "新办", renewal: "续签", cancel: "取消", family: "家属" };
const STATUS: Record<string, { label: string; color: string; bg: string }> = {
  pending: { label: "待办", color: "#475569", bg: "#f1f5f9" },
  processing: { label: "办理中", color: "#c2410c", bg: "#fff7ed" },
};

const ddmmyyyy = (iso?: string | null) => {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};
const daysLeft = (iso: string) => {
  const t = new Date(`${iso.slice(0, 10)}T00:00:00`).getTime();
  const n = new Date(); const today = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  return Math.ceil((t - today) / 86400000);
};

export default function VisaCard() {
  const [data, setData] = useState<Resp | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch("/api/visa", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setData)
      .catch(() => setFailed(true));
  }, []);

  if (failed) return null;

  const link = (href: string, text: React.ReactNode, extra?: React.CSSProperties, key?: React.Key) => (
    <a key={key} href={href} target="_blank" rel="noreferrer" style={{ color: "inherit", textDecoration: "none", ...extra }}>{text}</a>
  );

  return (
    <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: "14px 18px", marginTop: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <h4 style={{ fontSize: 14, fontWeight: 600, color: "#475569", margin: 0 }}>签证</h4>
        {data?.configured && (
          <>
            <span style={{ fontSize: 12, padding: "1px 8px", borderRadius: 999, color: "#c2410c", background: "#fff7ed" }}>办理中 {data.open.length}</span>
            <span style={{ fontSize: 12, padding: "1px 8px", borderRadius: 999, color: data.expiring.length ? "#dc2626" : "#059669", background: data.expiring.length ? "#fef2f2" : "#ecfdf5" }}>
              {EXPIRING_LABEL} {data.expiring.length}
            </span>
          </>
        )}
        <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          {link(`${SOXIBA}/admin/visa?new=1`, "+ 新签证", { fontSize: 13, padding: "5px 12px", borderRadius: 8, background: "#0f172a", color: "#fff" })}
          {link(`${SOXIBA}/admin/visa`, "签证办理 →", { fontSize: 13, padding: "4px 12px", borderRadius: 8, border: "1px solid #cbd5e1", color: "#334155" })}
          {link(`${SOXIBA}/admin/employees`, "员工资料 →", { fontSize: 13, padding: "4px 12px", borderRadius: 8, border: "1px solid #cbd5e1", color: "#334155" })}
        </span>
      </div>

      {!data ? (
        <div style={{ fontSize: 13, color: "#94a3b8", marginTop: 10 }}>读取中…</div>
      ) : !data.configured ? (
        <div style={{ fontSize: 12, color: "#9a3412", background: "#fff7ed", borderRadius: 6, padding: "6px 10px", marginTop: 10 }}>
          还没连上 SOXIBA：请在 Vercel 的 gng-website-v2 里加 SOXIBA_SUPABASE_URL 和 SOXIBA_SUPABASE_SERVICE_ROLE_KEY，重新部署后这里会显示进度。
        </div>
      ) : data.error ? (
        <div style={{ fontSize: 12, color: "#dc2626", marginTop: 10 }}>读取失败：{data.error}</div>
      ) : data.open.length === 0 && data.expiring.length === 0 ? (
        <div style={{ fontSize: 13, color: "#059669", marginTop: 10 }}>✓ 没有办理中的签证，{EXPIRING_DAYS_TEXT}内也没有到期的。</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
          {data.open.map((a) => {
            const st = STATUS[a.status] ?? STATUS.pending;
            return link(`${SOXIBA}/admin/visa?id=${a.id}`, (
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13, padding: "6px 10px", borderRadius: 8, background: "#f8fafc" }}>
                <b style={{ color: "#0f172a" }}>{a.employee_name}</b>
                {a.family_name && <span style={{ color: "#64748b" }}>家属 {a.family_name}</span>}
                <span style={{ fontSize: 12, color: "#475569" }}>{TYPE[a.visa_type] ?? a.visa_type}</span>
                <span style={{ fontSize: 12, color: "#64748b" }}>{a.work_company}{a.visa_company && a.visa_company !== a.work_company ? <b style={{ color: "#c2410c" }}> → {a.visa_company}</b> : null}</span>
                <span style={{ fontSize: 12, padding: "1px 8px", borderRadius: 999, color: st.color, background: st.bg }}>{st.label}</span>
                {a.apply_date && <span style={{ marginLeft: "auto", fontSize: 12, color: "#94a3b8" }}>申请 {ddmmyyyy(a.apply_date)}</span>}
              </div>
            ), { display: "block" }, `a${a.id}`);
          })}
          {data.expiring.map((e) => {
            const d = daysLeft(e.visa_expire_date);
            return link(`${SOXIBA}/admin/visa?new=1&employee=${encodeURIComponent(e.name)}&company=${encodeURIComponent(e.company)}`, (
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13, padding: "6px 10px", borderRadius: 8, background: "#fef2f2" }}>
                <b style={{ color: "#0f172a" }}>{e.name}</b>
                <span style={{ fontSize: 12, color: "#64748b" }}>{e.company}</span>
                <span style={{ fontSize: 12, color: "#dc2626" }}>{d < 0 ? `已过期 ${-d} 天` : `${d} 天后到期`}（{ddmmyyyy(e.visa_expire_date)}）</span>
                <span style={{ marginLeft: "auto", fontSize: 12, color: "#dc2626" }}>点击办理续签 ›</span>
              </div>
            ), { display: "block" }, `e${e.company}|${e.name}`);
          })}
        </div>
      )}
    </div>
  );
}

const EXPIRING_LABEL = "60天内到期";
const EXPIRING_DAYS_TEXT = "60 天";
