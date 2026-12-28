"use client";

// 放置位置：app/admin/AttendanceCard.tsx
// 员工详情页上的打卡卡片（仅管理员）。记录存在 SOXIBA 考勤里，这里选对应的 SOXIBA 员工、看今天和最近 31 天、复制打卡链接。
import React, { useEffect, useState } from "react";
import { currentShift, dubaiTime, mapUrl, showDate, statusText, workedText, type AttendanceRow } from "@/lib/attendance";

type Sx = { id: string; name: string; company: string };

const norm = (s: string) => s.trim().toUpperCase().replace(/\s+/g, " ");
// 同名的 SOXIBA 员工；只有一位时才预先选好
const sameName = (options: Sx[], name: string) => { const m = options.filter((o) => norm(o.name) === norm(name)); return m.length === 1 ? m : []; };

export default function AttendanceCard({ emp }: { emp: { id: string; name: string; user_id?: string | null } }) {
  const [rows, setRows] = useState<AttendanceRow[] | null>(null);
  const [linked, setLinked] = useState<Sx | null>(null);
  const [options, setOptions] = useState<Sx[]>([]);
  const [editing, setEditing] = useState(false);
  const [pick, setPick] = useState("");
  const [saving, setSaving] = useState(false);
  const [linkErr, setLinkErr] = useState("");
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [link, setLink] = useState("https://gngnt.com/clock");

  useEffect(() => { setLink(`${window.location.origin}/clock`); }, []);
  useEffect(() => {
    let live = true;
    setRows(null); setError(""); setOpen(false); setEditing(false); setLinkErr("");
    fetch(`/api/attendance?employee_id=${emp.id}`, { cache: "no-store" })
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (!live) return; if (r.ok) { setRows(d.rows); setLinked(d.linked); setOptions(d.options); setPick(d.linked?.id ?? sameName(d.options, emp.name)[0]?.id ?? ""); } else setError(d.error || "server"); })
      .catch(() => { if (live) setError("server"); });
    return () => { live = false; };
  }, [emp.id, version]);

  const saveLink = async () => {
    setSaving(true); setLinkErr("");
    try {
      const r = await fetch("/api/attendance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "link", employee_id: emp.id, soxiba_employee_id: pick || null }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) setVersion((v) => v + 1);
      else setLinkErr(d.error === "linkTaken" ? "这位 SOXIBA 员工已经对应了另一个 GNG 账号。" : "没有保存成功，请再试一次。");
    } catch { setLinkErr("没有保存成功，请再试一次。"); }
    setSaving(false);
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { window.prompt("复制打卡链接", link); }
  };

  const shift = rows ? currentShift(rows) : null;
  const place = (lat?: number | null, lng?: number | null, acc?: number | null) =>
    lat != null && lng != null
      ? <a href={mapUrl(lat, lng)} target="_blank" rel="noreferrer" title={acc != null ? `误差约 ${acc} 米` : undefined} style={{ fontSize: 12, color: "#1d4ed8" }}>位置</a>
      : <span style={{ fontSize: 12, color: "#94a3b8" }}>无定位</span>;
  const line = (r: AttendanceRow) => !r.check_in ? <span style={{ color: "#64748b" }}>{statusText(r.status)}</span> : (
    <>
      <span>上班 <b>{dubaiTime(r.check_in)}</b> {place(r.check_in_lat, r.check_in_lng, r.check_in_accuracy)}</span>
      {r.check_out
        ? <><span>下班 <b>{dubaiTime(r.check_out)}</b> {place(r.check_out_lat, r.check_out_lng, r.check_out_accuracy)}</span><span style={{ color: "#64748b" }}>{workedText(r)}</span></>
        : r.id === shift?.id ? <span style={{ color: "#047857" }}>上班中</span> : <span style={{ color: "#be123c" }}>未打下班卡</span>}
    </>
  );

  return (
    <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: "14px 18px", marginTop: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <h4 style={{ fontSize: 14, fontWeight: 600, color: "#475569", margin: 0 }}>打卡</h4>
        {linked && !editing && <span style={{ fontSize: 13, color: "#475569" }}>SOXIBA：{linked.name}（{linked.company}）<button onClick={() => setEditing(true)} style={{ border: "none", background: "none", color: "#1d4ed8", cursor: "pointer", fontSize: 12 }}>更改</button></span>}
        {rows && linked && <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 14 }}>{shift ? line(shift) : <span style={{ color: "#64748b" }}>今天未打卡</span>}</div>}
        <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          {rows && rows.length > 0 && <button onClick={() => setOpen((v) => !v)} style={btn}>{open ? "收起记录" : `最近记录 ${rows.length}`}</button>}
          <button onClick={copy} style={{ ...btn, background: "#0f172a", borderColor: "#0f172a", color: "#fff" }}>{copied ? "已复制 ✓" : "复制打卡链接"}</button>
        </span>
      </div>
      {rows && (!linked || editing) && (
        <div style={{ marginTop: 10, padding: "10px 12px", borderRadius: 8, background: "#f8fafc", fontSize: 13 }}>
          <div style={{ marginBottom: 8, color: "#475569" }}>选择 {emp.name} 在 SOXIBA 考勤里是哪位员工。打卡会记到这个人名下，也会算进工资的出勤天数。{!linked && (sameName(options, emp.name).length ? "已按相同名字选好，核对后点「保存」。" : "没有找到唯一同名的员工，请手动选。")}</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="SOXIBA 员工" style={{ flex: "1 1 220px", minWidth: 0, padding: "7px 8px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontSize: 14 }}>
              <option value="">不对应（不能打卡）</option>
              {options.map((o) => <option key={o.id} value={o.id}>{o.name}（{o.company}）</option>)}
            </select>
            <button disabled={saving || pick === (linked?.id ?? "")} onClick={saveLink} style={{ ...btn, background: "#0f172a", borderColor: "#0f172a", color: "#fff", opacity: saving || pick === (linked?.id ?? "") ? 0.5 : 1 }}>{saving ? "保存中…" : "保存"}</button>
            {editing && <button onClick={() => { setEditing(false); setPick(linked?.id ?? ""); setLinkErr(""); }} style={btn}>取消</button>}
          </div>
          {linkErr && <div style={{ color: "#be123c", marginTop: 8 }}>{linkErr}</div>}
        </div>
      )}
      {!emp.user_id && <div style={note}>{emp.name} 还没有登录账号，先点「账号设置」开通，才能用打卡链接。</div>}
      {error && <div style={note}>{error === "notReady" ? "打卡还没开通：请在 GNG 的 Supabase 运行 20261228_attendance_links.sql。" : "打卡记录读取失败，请刷新页面。"}</div>}
      {open && rows && (
        <div style={{ marginTop: 10, maxHeight: 320, overflowY: "auto" }}>
          {rows.map((r) => (
            <div key={r.id} style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 13, padding: "7px 0", borderTop: "1px solid #f1f5f9", fontVariantNumeric: "tabular-nums" }}>
              <span style={{ color: "#64748b", width: 80 }}>{showDate(r.work_date)}</span>{line(r)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const btn: React.CSSProperties = { fontSize: 13, padding: "5px 12px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#334155", cursor: "pointer", whiteSpace: "nowrap" };
const note: React.CSSProperties = { fontSize: 12, color: "#9a3412", background: "#fff7ed", borderRadius: 6, padding: "6px 10px", marginTop: 10 };
