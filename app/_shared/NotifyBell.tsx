"use client";

// 站内提醒铃铛（后台和员工页共用）
//   · 读 notifications 表里「发给我的」提醒（RLS 只返回自己的）
//   · Supabase Realtime 订阅：别人给我派任务 / 转交 / 分配 DO，不用刷新页面，右上角马上弹出提示
//   · 红点 = 未读条数；打开列表 = 全部标为已读（跟原来的铃铛一样）
//   · extra：页面自己算出来的提醒（员工页的「已到开始时间」），已读记在本机 localStorage
//   · 语言跟登录时选的一致（localStorage gng_lang）
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Lang = "zh" | "en";
type Kind = "task_new" | "task_transfer" | "do_order" | "do_step";
type Notif = {
  id: string; kind: Kind; task_id: string | null; do_order_id: string | null;
  title: string; detail: string | null; actor_name: string | null;
  read_at: string | null; created_at: string;
};
export type ExtraNotif = { key: string; label: string; name: string; at: string | null };

const L = {
  zh: {
    notif: "提醒", empty: "暂无提醒", markAllRead: "全部已读", from: "来自", openDo: "打开 DO 流程",
    task_new: "新任务", task_transfer: "转交给你", do_order: "新 DO 单", do_step: "DO 步骤",
    toastTitle: (who: string | null, k: Kind) =>
      k === "task_transfer" ? `${who ?? "有人"} 转交给你一个任务`
      : k === "do_order" ? `${who ?? "有人"} 给你分配了 DO 单`
      : k === "do_step" ? `${who ?? "有人"} 给你分配了 DO 步骤`
      : `${who ?? "有人"} 给你分配了新任务`,
    justNow: "刚刚", minAgo: (n: number) => `${n} 分钟前`, hourAgo: (n: number) => `${n} 小时前`,
  },
  en: {
    notif: "Reminders", empty: "No reminders", markAllRead: "Mark all read", from: "from", openDo: "Open DO Flow",
    task_new: "New task", task_transfer: "Transferred", do_order: "New DO", do_step: "DO step",
    toastTitle: (who: string | null, k: Kind) =>
      k === "task_transfer" ? `${who ?? "Someone"} transferred a task to you`
      : k === "do_order" ? `${who ?? "Someone"} assigned you a DO`
      : k === "do_step" ? `${who ?? "Someone"} assigned you a DO step`
      : `${who ?? "Someone"} assigned you a new task`,
    justNow: "just now", minAgo: (n: number) => `${n} min ago`, hourAgo: (n: number) => `${n} h ago`,
  },
};

const KIND_TONE: Record<Kind, { color: string; bg: string }> = {
  task_new: { color: "#7c3aed", bg: "#f5f3ff" },
  task_transfer: { color: "#2563eb", bg: "#eff6ff" },
  do_order: { color: "#b45309", bg: "#fffbeb" },
  do_step: { color: "#b45309", bg: "#fffbeb" },
};
const EXTRA_TONE = { color: "#0369a1", bg: "#f0f9ff" };

function fmtWhen(iso: string, lang: Lang) {
  const t = L[lang];
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  if (diff < 60000) return t.justNow;
  if (diff < 3600000) return t.minAgo(Math.floor(diff / 60000));
  if (diff < 86400000) return t.hourAgo(Math.floor(diff / 3600000));
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return lang === "zh"
    ? `${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}`
    : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function NotifyBell({ meId, extra = [] }: { meId: string | null; extra?: ExtraNotif[] }) {
  const router = useRouter();
  const sbRef = useRef<ReturnType<typeof createClient> | null>(null);
  const [lang, setLang] = useState<Lang>("zh");
  const [items, setItems] = useState<Notif[]>([]);
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(new Set()); // 打开列表时高亮刚才还未读的
  const [toast, setToast] = useState<Notif | null>(null);
  const [seenExtra, setSeenExtra] = useState<Set<string>>(new Set());

  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("gng_lang"); } catch {}
    if (saved === "zh" || saved === "en") { setLang(saved); return; }
    setLang((navigator.language || "zh").toLowerCase().startsWith("zh") ? "zh" : "en");
  }, []);
  useEffect(() => {
    try { const raw = localStorage.getItem("gng_notif_seen"); if (raw) setSeenExtra(new Set(JSON.parse(raw))); } catch {}
  }, []);
  const t = L[lang];

  const sb = () => (sbRef.current ||= createClient());

  const load = useCallback(async () => {
    if (!meId) return;
    const { data } = await (sb() as any)
      .from("notifications")
      .select("id, kind, task_id, do_order_id, title, detail, actor_name, read_at, created_at")
      .eq("recipient_id", meId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (data) setItems(data as Notif[]);
  }, [meId]);

  // 首次读取 + 实时订阅 + 切回页面时补读（手机锁屏后实时连接可能断开）
  useEffect(() => {
    if (!meId) return;
    let alive = true;
    let channel: any = null;
    let toastTimer: any = null;
    const client: any = sb();

    (async () => {
      await load();
      const { data: { session } } = await client.auth.getSession();
      if (!alive) return;
      if (session?.access_token) client.realtime.setAuth(session.access_token);
      channel = client
        .channel("notif:" + meId)
        .on("postgres_changes",
          { event: "INSERT", schema: "public", table: "notifications", filter: `recipient_id=eq.${meId}` },
          (payload: any) => {
            const n = payload.new as Notif;
            setItems((prev) => (prev.some((x) => x.id === n.id) ? prev : [n, ...prev].slice(0, 50)));
            setToast(n);
            clearTimeout(toastTimer);
            toastTimer = setTimeout(() => setToast((cur) => (cur && cur.id === n.id ? null : cur)), 6000);
            router.refresh(); // 页面上的任务 / DO 列表同步更新
          })
        .subscribe();
    })();

    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      alive = false;
      clearTimeout(toastTimer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      if (channel) client.removeChannel(channel);
    };
  }, [meId, load, router]);

  const unreadDb = items.filter((n) => !n.read_at);
  const unreadExtra = extra.filter((x) => !seenExtra.has(x.key));
  const unreadCount = unreadDb.length + unreadExtra.length;

  const markAllRead = async () => {
    const now = new Date().toISOString();
    if (unreadDb.length) {
      const ids = unreadDb.map((n) => n.id);
      setItems((prev) => prev.map((n) => (n.read_at ? n : { ...n, read_at: now })));
      await (sb() as any).from("notifications").update({ read_at: now }).in("id", ids);
    }
    if (unreadExtra.length) {
      const next = new Set(seenExtra); extra.forEach((x) => next.add(x.key));
      setSeenExtra(next);
      try { localStorage.setItem("gng_notif_seen", JSON.stringify([...next])); } catch {}
    }
  };

  const toggle = () => {
    if (!open) {
      setFresh(new Set([...unreadDb.map((n) => n.id), ...unreadExtra.map((x) => x.key)]));
      if (unreadCount > 0) markAllRead();
    }
    setToast(null);
    setOpen((v) => !v);
  };

  const isDo = (k: Kind) => k === "do_order" || k === "do_step";
  const onDoPage = typeof window !== "undefined" && window.location.pathname.startsWith("/admin/do");

  return (
    <div style={{ position: "relative", flex: "none" }}>
      <button onClick={toggle}
        style={{ background: "none", border: "none", color: "#f1f5f9", cursor: "pointer", fontSize: 18, lineHeight: 1, position: "relative", padding: 2 }} aria-label={t.notif}>
        🔔
        {unreadCount > 0 && <span style={{ position: "absolute", top: -4, right: -6, background: "#ef4444", color: "#fff", fontSize: 10, fontWeight: 700, minWidth: 16, height: 16, borderRadius: 999, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 4px" }}>{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>

      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 40 }} />
          <div style={{ position: "absolute", right: 0, top: 32, width: 320, maxWidth: "86vw", background: "#fff", color: "#1e293b", borderRadius: 12, boxShadow: "0 12px 30px rgba(0,0,0,.25)", zIndex: 50, overflow: "hidden" }}>
            <div style={{ padding: "10px 14px", borderBottom: "1px solid #eef2f7", fontWeight: 700, fontSize: 14 }}>{t.notif}</div>
            <div style={{ maxHeight: 360, overflowY: "auto" }}>
              {items.length === 0 && extra.length === 0 ? (
                <div style={{ padding: "18px 14px", color: "#94a3b8", fontSize: 13, textAlign: "center" }}>{t.empty}</div>
              ) : (
                <>
                  {extra.map((x) => (
                    <div key={x.key} style={{ padding: "10px 14px", borderBottom: "1px solid #f4f6f9", display: "flex", gap: 8, alignItems: "flex-start", background: fresh.has(x.key) ? "#fefce8" : "#fff" }}>
                      <span style={{ fontSize: 11, padding: "1px 7px", borderRadius: 999, whiteSpace: "nowrap", flex: "none", color: EXTRA_TONE.color, background: EXTRA_TONE.bg }}>{x.label}</span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, color: "#334155", wordBreak: "break-word" }}>{x.name}</div>
                        {x.at && <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>🕐 {fmtWhen(x.at, lang)}</div>}
                      </div>
                    </div>
                  ))}
                  {items.map((n) => (
                    <div key={n.id} style={{ padding: "10px 14px", borderBottom: "1px solid #f4f6f9", display: "flex", gap: 8, alignItems: "flex-start", background: fresh.has(n.id) ? "#fefce8" : "#fff" }}>
                      <span style={{ fontSize: 11, padding: "1px 7px", borderRadius: 999, whiteSpace: "nowrap", flex: "none", color: KIND_TONE[n.kind].color, background: KIND_TONE[n.kind].bg }}>{t[n.kind]}</span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, color: "#334155", wordBreak: "break-word" }}>{n.title}</div>
                        {n.detail && <div style={{ fontSize: 12, color: "#64748b", marginTop: 2, wordBreak: "break-word" }}>{n.detail}</div>}
                        <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>
                          {n.actor_name ? `${t.from} ${n.actor_name} · ` : ""}{fmtWhen(n.created_at, lang)}
                          {isDo(n.kind) && !onDoPage && <> · <a href="/admin/do" style={{ color: "#2563eb", textDecoration: "none" }}>{t.openDo}</a></>}
                        </div>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
            {unreadCount > 0 && (
              <button onClick={markAllRead} style={{ width: "100%", padding: "10px 14px", border: "none", borderTop: "1px solid #eef2f7", background: "#fff", color: "#2563eb", fontSize: 13, cursor: "pointer" }}>{t.markAllRead}</button>
            )}
          </div>
        </>
      )}

      {/* 新提醒弹出（6 秒后自动消失；点一下打开列表） */}
      {toast && !open && (
        <div onClick={toggle} role="status"
          style={{ position: "fixed", top: 68, right: 16, width: 320, maxWidth: "calc(100vw - 32px)", background: "#fff", color: "#1e293b", borderRadius: 12, borderLeft: `4px solid ${KIND_TONE[toast.kind].color}`, boxShadow: "0 12px 30px rgba(15,23,42,.25)", padding: "12px 14px", zIndex: 60, cursor: "pointer" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <span style={{ fontSize: 16 }}>🔔</span>
            <span style={{ fontSize: 13, fontWeight: 700 }}>{t.toastTitle(toast.actor_name, toast.kind)}</span>
            <button onClick={(e) => { e.stopPropagation(); setToast(null); }} aria-label="close"
              style={{ marginLeft: "auto", background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: 16, lineHeight: 1, padding: 0 }}>×</button>
          </div>
          <div style={{ fontSize: 13, color: "#334155", wordBreak: "break-word" }}>{toast.title}</div>
          {toast.detail && <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{toast.detail}</div>}
        </div>
      )}
    </div>
  );
}
