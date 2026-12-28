"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import NoteThread, { type TaskNote } from "../_shared/NoteThread";
import NotifyBell, { type ExtraNotif } from "../_shared/NotifyBell";
import { ddmmyyyy } from "@/lib/fmtDate";

type TaskState = "todo" | "doing" | "done";
type Task = {
  id: string; name: string; state: TaskState; done_at: string | null;
  important: boolean; urgent: boolean; note: string | null;
  assignee_id: string; parent_id: string | null; created_by: string | null; acknowledged: boolean; start_at: string | null;
};
type Staff = { id: string; name: string; role: string | null; dept: string | null };
type Me = { id: string; name: string; role: string | null; dept: string | null; email: string; hide_do?: boolean };
type Target = { id: string; name: string; role: string | null; is_manager: boolean | null; is_admin: boolean | null };

const T = {
  zh: {
    brand: "GNG 任务系统", hi: "你好", todayCount: "今日", myTasks: "我的任务",
    hint: "按开始日期分天 · 「+子任务」可拆分/分给同事/设开始时间 · 别人派给你的任务点「确认收到」",
    addPlaceholder: "添加任务，可一次输入多个（换行或用 1. 2. 3. 编号）…",
    add: "+ 添加", adding: "添加中…",
    empty: "还没有任务，在上面添加一个吧 🎉",
    history: "历史任务", doneAt: "完成", logout: "退出",
    noDate: "未安排", today: "今天", tomorrow: "明天", yesterday: "昨天", completed: "已完成", belongsTo: "属于", subtaskGeneric: "子任务", gotoTask: "点击定位到这条任务", mineLegend: "我做的", delegatedLegend: "别人做的",
    todo: "待开始", doing: "进行中", done: "已完成",
    priority: "优先级", important: "重要", urgent: "紧急",
    q1: "重要紧急", q2: "重要不急", q3: "紧急不重要", q4: "一般",
    note: "跟进", notePlaceholder: "写进一步的进展或消息…", save: "保存", cancel: "取消",
    delete: "删除", deleteTitle: "确认删除", deleteMsg: "确定删除这条任务吗？（子任务会一起删除）此操作不可撤销。",
    deleteFail: "删除失败：",
    subAdd: "+ 子任务", subPlaceholder: "子任务内容…", assignTo: "分配给", myself: "我自己", subConfirm: "添加子任务",
    ackReceive: "确认收到", pendingAck: "待确认", confirmed: "已确认", startTime: "开始时间",
    setTime: "时间", clearTime: "清除", optional: "可选", edit: "编辑", editPlaceholder: "任务内容…",
    switchedTo: "已切换为", copiedNew: "已复制一条新任务",
    notif: "提醒", notifNew: "新任务", notifStarted: "已到开始时间", notifEmpty: "暂无提醒", markAllRead: "全部已读", notifFrom: "来自",
    doneTitle: "确认完成", doneMsg: "确定把这条任务标记为「已完成」吗？", doneConfirm: "确认完成",
    transfer: "转交", transferTitle: "转交任务", transferTo: "转交给：", transferConfirm: "确认转交", transferring: "提交中…",
    transferDone: "已转交给", transferFail: "转交失败：", noTargets: "没有可转交的人", managerTag: "经理", adminTag: "管理员",
    clock: "打卡", doFlow: "DO 流程", noteAdd: "添加跟进", noteAdding: "保存中…", noteDelConfirm: "删除这条跟进？", noteLegacy: "（原备注）", noteFail: "保存失败：",
  },
  en: {
    brand: "GNG Task System", hi: "Hi", todayCount: "Today", myTasks: "My Tasks",
    hint: "Grouped by start date · +Subtask to split / assign / set a start time · tap Got it on tasks assigned to you",
    addPlaceholder: "Add tasks — enter several at once (new lines or 1. 2. 3.)…",
    add: "+ Add", adding: "Adding…",
    empty: "No tasks yet. Add one above 🎉",
    history: "Task History", doneAt: "done", logout: "Log out",
    noDate: "No date", today: "Today", tomorrow: "Tomorrow", yesterday: "Yesterday", completed: "Completed", belongsTo: "Part of", subtaskGeneric: "Subtask", gotoTask: "Go to this task", mineLegend: "Mine to do", delegatedLegend: "Others to do",
    todo: "To-do", doing: "In progress", done: "Done",
    priority: "Priority", important: "Important", urgent: "Urgent",
    q1: "Important & Urgent", q2: "Important", q3: "Urgent", q4: "Normal",
    note: "Follow-up", notePlaceholder: "Add a progress update or message…", save: "Save", cancel: "Cancel",
    delete: "Delete", deleteTitle: "Delete task", deleteMsg: "Delete this task? (subtasks are removed too) This can't be undone.",
    deleteFail: "Delete failed: ",
    subAdd: "+ Subtask", subPlaceholder: "Subtask…", assignTo: "Assign to", myself: "Myself", subConfirm: "Add subtask",
    ackReceive: "Got it", pendingAck: "Pending", confirmed: "Confirmed", startTime: "Start time",
    setTime: "Time", clearTime: "Clear", optional: "optional", edit: "Edit", editPlaceholder: "Task…",
    switchedTo: "Switched to", copiedNew: "Copied a new task",
    notif: "Reminders", notifNew: "New task", notifStarted: "Start time reached", notifEmpty: "No reminders", markAllRead: "Mark all read", notifFrom: "from",
    doneTitle: "Mark as done", doneMsg: "Mark this task as completed?", doneConfirm: "Confirm",
    transfer: "Transfer", transferTitle: "Transfer task", transferTo: "Transfer to:", transferConfirm: "Transfer", transferring: "Sending…",
    transferDone: "Transferred to", transferFail: "Transfer failed: ", noTargets: "No one to transfer to", managerTag: "Manager", adminTag: "Admin",
    clock: "Clock in / out", doFlow: "DO Flow", noteAdd: "Add follow-up", noteAdding: "Saving…", noteDelConfirm: "Delete this follow-up?", noteLegacy: "(earlier note)", noteFail: "Save failed: ",
  },
};

const TASK_TONE: Record<TaskState, { color: string; bg: string }> = {
  todo: { color: "#64748b", bg: "#f1f5f9" },
  doing: { color: "#b45309", bg: "#fffbeb" },
  done: { color: "#047857", bg: "#ecfdf5" },
};

// —— 四象限（重要 × 紧急）——
type Quadrant = 1 | 2 | 3 | 4;
function quadrantOf(x: Task): Quadrant {
  if (x.important && x.urgent) return 1;
  if (x.important) return 2;
  if (x.urgent) return 3;
  return 4;
}
const QUAD_META: Record<Quadrant, { color: string; bg: string; rank: number; key: "q1" | "q2" | "q3" | "q4" }> = {
  1: { color: "#be123c", bg: "#fff1f2", rank: 0, key: "q1" },
  2: { color: "#1d4ed8", bg: "#eff6ff", rank: 1, key: "q2" },
  3: { color: "#c2410c", bg: "#fff7ed", rank: 2, key: "q3" },
  4: { color: "#64748b", bg: "#f1f5f9", rank: 3, key: "q4" },
};
function byPriority(a: Task, b: Task) {
  return QUAD_META[quadrantOf(a)].rank - QUAD_META[quadrantOf(b)].rank;
}

function isToday(iso: string | null) {
  if (!iso) return false;
  const d = new Date(iso); const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

function splitTasks(input: string): string[] {
  let parts = input.split(/\r?\n/);
  const out: string[] = [];
  for (const line of parts) {
    const segs = line.split(/(?=(?:^|\s)\d+\s*[.、)]\s*)/g);
    for (const seg of segs) out.push(seg);
  }
  return out
    .map((s) => s.replace(/^\s*\d+\s*[.、)]\s*/, "").trim())
    .filter((s) => s.length > 0);
}

async function api(body: any) {
  const res = await fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return res.ok;
}

const CSS = `
.emp * { box-sizing: border-box; }
.emp-wrap { max-width: 720px; margin: 0 auto; padding: 24px; }
.emp-head-in { max-width: 720px; margin: 0 auto; padding: 0 16px; height: 56px; display: flex; align-items: center; justify-content: space-between; }
.emp-profile { display: flex; align-items: center; gap: 16px; }
.emp-add { display: flex; gap: 8px; margin-bottom: 12px; align-items: flex-start; }
.emp-add textarea { flex: 1; }
.emp-prio { display: flex; align-items: center; gap: 8px; margin-bottom: 16px; flex-wrap: wrap; }
.emp-task { display: flex; align-items: center; gap: 10px; padding: 14px 16px; flex-wrap: wrap; }
.emp-task-name { flex: 1; min-width: 120px; font-size: 15px; word-break: break-word; }
.emp-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.emp-note { padding: 0 16px 12px 92px; }
.emp-kids { margin-left: 14px; border-left: 2px solid #eef2f7; padding-left: 8px; margin-top: 8px; display: flex; flex-direction: column; gap: 8px; }
@media (max-width: 560px) {
  .emp-wrap { padding: 16px; }
  .emp-profile { padding: 14px !important; margin-bottom: 14px !important; gap: 12px; }
  .emp-avatar { width: 40px !important; height: 40px !important; font-size: 15px !important; }
  .emp-hi { font-size: 16px !important; }
  .emp-pct div:first-child { font-size: 22px !important; }
  .emp-add { flex-direction: column; align-items: stretch; }
  .emp-add textarea { width: 100%; }
  .emp-add button { width: 100%; padding: 12px !important; height: auto !important; }
  .emp-note { padding-left: 16px; }
  .emp-kids { margin-left: 8px; padding-left: 6px; }
}
`;

const toggleStyle = (on: boolean, c: string): React.CSSProperties => ({ padding: "7px 14px", borderRadius: 8, fontSize: 14, cursor: "pointer", border: `1px solid ${on ? c : "#cbd5e1"}`, background: on ? c : "#fff", color: on ? "#fff" : "#475569", fontWeight: on ? 600 : 400 });
const chipStyle = (on: boolean, c: string): React.CSSProperties => ({ fontSize: 12, padding: "3px 10px", borderRadius: 999, cursor: "pointer", border: `1px solid ${on ? c : "#e2e8f0"}`, background: on ? c : "#fff", color: on ? "#fff" : "#94a3b8", fontWeight: on ? 600 : 400, whiteSpace: "nowrap", flex: "none" });
const noteBtnStyle = (has: boolean): React.CSSProperties => ({ fontSize: 12, padding: "3px 10px", borderRadius: 999, cursor: "pointer", border: `1px solid ${has ? "#0f172a" : "#e2e8f0"}`, background: has ? "#0f172a" : "#fff", color: has ? "#fff" : "#94a3b8", whiteSpace: "nowrap", flex: "none" });
const subBtnStyle: React.CSSProperties = { fontSize: 12, padding: "3px 10px", borderRadius: 999, cursor: "pointer", border: "1px solid #cbd5e1", background: "#fff", color: "#475569", whiteSpace: "nowrap", flex: "none" };
const transferBtnStyle: React.CSSProperties = { fontSize: 12, padding: "3px 10px", borderRadius: 999, cursor: "pointer", border: "1px solid #bfdbfe", background: "#fff", color: "#2563eb", whiteSpace: "nowrap", flex: "none" };
const delBtnStyle: React.CSSProperties = { background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontSize: 13, flex: "none" };
const ackBtnStyle: React.CSSProperties = { background: "#059669", color: "#fff", border: "none", borderRadius: 999, padding: "4px 12px", cursor: "pointer", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", flex: "none" };
const stateBtnStyle = (s: TaskState): React.CSSProperties => ({ background: TASK_TONE[s].bg, color: TASK_TONE[s].color, border: "none", borderRadius: 6, padding: "6px 10px", cursor: "pointer", fontSize: 13, minWidth: 68, fontWeight: 500, flex: "none" });
const stateBadgeStyle = (s: TaskState): React.CSSProperties => ({ background: TASK_TONE[s].bg, color: TASK_TONE[s].color, borderRadius: 6, padding: "6px 10px", fontSize: 13, minWidth: 68, textAlign: "center", fontWeight: 500, flex: "none" });
const assigneeTagStyle: React.CSSProperties = { fontSize: 12, color: "#475569", background: "#f1f5f9", borderRadius: 999, padding: "3px 9px", whiteSpace: "nowrap", flex: "none" };
const ackPendStyle: React.CSSProperties = { fontSize: 11, color: "#b45309", background: "#fffbeb", borderRadius: 999, padding: "2px 8px", whiteSpace: "nowrap", flex: "none" };
const ackDoneStyle: React.CSSProperties = { fontSize: 11, color: "#047857", background: "#ecfdf5", borderRadius: 999, padding: "2px 8px", whiteSpace: "nowrap", flex: "none" };
const startBadgeStyle: React.CSSProperties = { fontSize: 11, color: "#0369a1", background: "#f0f9ff", borderRadius: 999, padding: "2px 8px", whiteSpace: "nowrap", flex: "none" };
const timeBtnStyle = (has: boolean): React.CSSProperties => ({ fontSize: 12, padding: "3px 10px", borderRadius: 999, cursor: "pointer", border: `1px solid ${has ? "#0369a1" : "#e2e8f0"}`, background: has ? "#0369a1" : "#fff", color: has ? "#fff" : "#94a3b8", whiteSpace: "nowrap", flex: "none" });
const fieldStyle: React.CSSProperties = { width: "100%", padding: "9px 10px", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 14, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };
const selectStyle: React.CSSProperties = { padding: "6px 8px", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 13, outline: "none" };
const smallPrimary: React.CSSProperties = { background: "#0f172a", color: "#fff", border: "none", borderRadius: 6, padding: "6px 14px", fontSize: 13, cursor: "pointer" };
const smallGhost: React.CSSProperties = { background: "#fff", color: "#334155", border: "1px solid #cbd5e1", borderRadius: 6, padding: "6px 12px", fontSize: 13, cursor: "pointer" };
const empOverlay: React.CSSProperties = { position: "fixed", inset: 0, background: "rgba(15,23,42,.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, zIndex: 50 };
const empModal: React.CSSProperties = { width: "100%", maxWidth: 380, background: "#fff", borderRadius: 14, padding: 24 };
const empGhostBtn: React.CSSProperties = { background: "#fff", color: "#334155", border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 14px", fontSize: 14, cursor: "pointer" };
const empDangerBtn: React.CSSProperties = { background: "#dc2626", color: "#fff", border: "none", borderRadius: 8, padding: "9px 16px", fontSize: 14, fontWeight: 500, cursor: "pointer" };

export default function EmployeeBoard({ me, tasks: initialTasks, staff, transferTargets = [], notes: initialNotes = [] }: { me: Me; tasks: Task[]; staff: Staff[]; transferTargets?: Target[]; notes?: TaskNote[] }) {
  const router = useRouter();
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const [newTask, setNewTask] = useState("");
  const [important, setImportant] = useState(false);
  const [urgent, setUrgent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [editingNote, setEditingNote] = useState<string | null>(null);
  const [editingName, setEditingName] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<Task | null>(null);
  const [confirmDone, setConfirmDone] = useState<Task | null>(null);
  const [transferTask, setTransferTask] = useState<Task | null>(null);
  const [transferTo, setTransferTo] = useState<string>("");
  const [transferBusy, setTransferBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [addingSubFor, setAddingSubFor] = useState<string | null>(null);
  const [subName, setSubName] = useState("");
  const [subAssignee, setSubAssignee] = useState<string>(me.id);
  const [subImportant, setSubImportant] = useState(false);
  const [subUrgent, setSubUrgent] = useState(false);
  const [subStart, setSubStart] = useState("");
  const [newStart, setNewStart] = useState("");
  const [editingStart, setEditingStart] = useState<string | null>(null);
  const [startDraft, setStartDraft] = useState("");
  const [flash, setFlash] = useState<{ id: string; msg: string } | null>(null);
  const showFlash = (id: string, msg: string) => { setFlash({ id, msg }); setTimeout(() => setFlash((f) => (f && f.id === id ? null : f)), 1500); };
  const [lang, setLang] = useState<"zh" | "en">("zh");
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("gng_lang"); } catch {}
    if (saved === "zh" || saved === "en") { setLang(saved); return; }
    const l = (navigator.language || "zh").toLowerCase();
    setLang(l.startsWith("zh") ? "zh" : "en");
  }, []);
  const t = T[lang];

  useEffect(() => { setTasks(initialTasks); }, [initialTasks]);
  const [notes, setNotes] = useState<TaskNote[]>(initialNotes);
  useEffect(() => { setNotes(initialNotes); }, [initialNotes]);
  const notesByTask = useMemo(() => {
    const m: Record<string, TaskNote[]> = {};
    notes.forEach((n) => { (m[n.task_id] ||= []).push(n); });
    return m;
  }, [notes]);

  const staffMap = useMemo(() => {
    const m: Record<string, string> = {};
    staff.forEach((s) => { m[s.id] = s.name; });
    return m;
  }, [staff]);

  const fmtDate = (iso: string | null) => {
    if (!iso) return "";
    const d = new Date(iso);
    return ddmmyyyy(d);
  };
  const fmtDateTime = (iso: string | null) => {
    if (!iso) return "";
    const d = new Date(iso);
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${ddmmyyyy(d)} ${hh}:${mm}`;
  };
  const toLocalInput = (iso: string | null) => {
    if (!iso) return "";
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const nameById = useMemo(() => { const m: Record<string, string> = {}; tasks.forEach((x) => { m[x.id] = x.name; }); return m; }, [tasks]);
  // —— 点子任务 / 「属于」→ 滚动到那条任务并闪烁高亮（已完成的自动展开）——
  const [hiId, setHiId] = useState<string | null>(null);
  const jumpTo = (id: string) => {
    const target = tasks.find((x) => x.id === id);
    if (!target) return;
    if (target.state === "done") setShowHistory(true);
    setTimeout(() => {
      const el = document.querySelector(`[data-task="${id}"]`) as HTMLElement | null;
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setHiId(id);
      setTimeout(() => setHiId((h) => (h === id ? null : h)), 2200);
    }, 120);
  };

  const localDayKey = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
  const weekZh = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const dayLabel = (iso: string | null) => {
    if (!iso) return t.noDate;
    const d = new Date(iso);
    const today0 = new Date(); today0.setHours(0, 0, 0, 0);
    const d0 = new Date(d); d0.setHours(0, 0, 0, 0);
    const diff = Math.round((d0.getTime() - today0.getTime()) / 86400000);
    if (diff === 0) return t.today;
    if (diff === 1) return t.tomorrow;
    if (diff === -1) return t.yesterday;
    return lang === "zh" ? `${ddmmyyyy(d)} ${weekZh[d.getDay()]}` : `${ddmmyyyy(d)} ${d.toLocaleDateString("en-US", { weekday: "short" })}`;
  };

  const activeTasks = tasks.filter((x) => x.state !== "done");
  const doneTasks = tasks.filter((x) => x.state === "done").sort((a, b) => (b.done_at ?? "").localeCompare(a.done_at ?? ""));
  const groupsMap = new Map<string, Task[]>();
  activeTasks.forEach((x) => {
    const key = x.start_at ? localDayKey(x.start_at) : "";
    if (!groupsMap.has(key)) groupsMap.set(key, []);
    groupsMap.get(key)!.push(x);
  });
  const dayGroups = Array.from(groupsMap.entries()).map(([key, list]) => ({ key, iso: (list.find((x) => x.start_at)?.start_at) ?? null, list: list.slice().sort(byPriority) }));
  dayGroups.sort((a, b) => { if (a.key === "") return 1; if (b.key === "") return -1; return (a.iso ?? "").localeCompare(b.iso ?? ""); });

  const myActive = tasks.filter((x) => x.assignee_id === me.id && (x.state !== "done" || isToday(x.done_at)));
  const total = myActive.length;
  const done = myActive.filter((x) => x.state === "done").length;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);

  // 站内提醒：新任务 / 转交 / DO 分配由数据库实时推送（NotifyBell）；
  // 「已到开始时间」的未完成任务仍在页面上算，作为附加提醒传进去
  const startNotifs = useMemo(() => {
    const now = Date.now();
    const list: ExtraNotif[] = [];
    tasks.forEach((x) => {
      if (x.assignee_id !== me.id || x.state === "done") return;
      if (x.start_at && new Date(x.start_at).getTime() <= now)
        list.push({ key: "start:" + x.id, label: t.notifStarted, name: x.name, at: x.start_at });
    });
    return list;
  }, [tasks, me.id, t.notifStarted]);

  const q: Quadrant = important && urgent ? 1 : important ? 2 : urgent ? 3 : 4;

  const cycle = (task: Task) => {
    // 进行中 → 已完成 需二次确认，防误点
    if (task.state === "doing") { setConfirmDone(task); return; }
    doCycleNow(task);
  };
  const doCycleNow = async (task: Task) => {
    // 已完成再点 → 复制一条新的「进行中」任务（同一层级、归自己），原任务保持已完成
    if (task.state === "done") {
      const temp: Task = { id: "temp-" + Date.now(), name: task.name, state: "doing", done_at: null, important: task.important, urgent: task.urgent, note: null, assignee_id: me.id, parent_id: task.parent_id, created_by: me.id, acknowledged: true, start_at: null };
      setTasks((prev) => [...prev, temp]);
      showFlash(task.id, t.copiedNew);
      const ok = await api({ action: "assign", name: task.name, important: task.important, urgent: task.urgent, parent_id: task.parent_id });
      if (ok) router.refresh();
      else setTasks((prev) => prev.filter((x) => x.id !== temp.id));
      return;
    }
    const order: TaskState[] = ["todo", "doing", "done"];
    const next = order[(order.indexOf(task.state) + 1) % 3];
    const nowIso = new Date().toISOString();
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, state: next, done_at: next === "done" ? nowIso : null } : x)));
    showFlash(task.id, "→ " + t[next]);
    const ok = await api({ action: "setState", task_id: task.id, state: next });
    if (!ok) setTasks((prev) => prev.map((x) => (x.id === task.id ? task : x)));
  };

  const setPriority = async (task: Task, imp: boolean, urg: boolean) => {
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, important: imp, urgent: urg } : x)));
    const ok = await api({ action: "setPriority", task_id: task.id, important: imp, urgent: urg });
    if (!ok) setTasks((prev) => prev.map((x) => (x.id === task.id ? task : x)));
  };

  const acknowledge = async (task: Task) => {
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, acknowledged: true } : x)));
    const ok = await api({ action: "ack", task_id: task.id });
    if (!ok) setTasks((prev) => prev.map((x) => (x.id === task.id ? task : x)));
  };

  const addNote = async (taskId: string, body: string): Promise<boolean> => {
    const res = await fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "addNote", task_id: taskId, body }) });
    const data = await res.json().catch(() => ({} as any));
    if (!res.ok || !data?.note) { alert(t.noteFail + (data?.error || `HTTP ${res.status}`)); return false; }
    setNotes((prev) => [...prev, data.note]);
    // 跟进后日期自动顺延到明天
    if (data.start_at) setTasks((prev) => prev.map((x) => (x.id === taskId ? { ...x, start_at: data.start_at } : x)));
    return true;
  };
  const deleteNote = async (note: TaskNote) => {
    const backup = notes;
    setNotes((prev) => prev.filter((n) => n.id !== note.id));
    const res = await fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "deleteNote", note_id: note.id }) });
    if (!res.ok) { setNotes(backup); const d = await res.json().catch(() => ({} as any)); alert(t.deleteFail + (d?.error || `HTTP ${res.status}`)); }
  };
  const openEditName = (task: Task) => { setEditingName(task.id); setNameDraft(task.name); };
  const saveName = async (task: Task) => {
    const nm = nameDraft.trim();
    if (!nm) return;
    setEditingName(null);
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, name: nm } : x)));
    const ok = await api({ action: "setName", task_id: task.id, name: nm });
    if (!ok) setTasks((prev) => prev.map((x) => (x.id === task.id ? task : x)));
  };

  const openStart = (task: Task) => { setEditingStart(task.id); setStartDraft(toLocalInput(task.start_at)); };
  const saveStart = async (task: Task, override?: string | null) => {
    const iso = override !== undefined ? override : (startDraft ? new Date(startDraft).toISOString() : null);
    setEditingStart(null);
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, start_at: iso } : x)));
    const ok = await api({ action: "setStart", task_id: task.id, start_at: iso });
    if (!ok) setTasks((prev) => prev.map((x) => (x.id === task.id ? task : x)));
  };

  // 收集某任务下所有子孙任务的 id（用于连带删除，深层在前）
  const collectDescendants = (rootId: string): string[] => {
    const out: string[] = [];
    const walk = (pid: string) => {
      tasks.forEach((x) => {
        if (x.parent_id === pid) { out.push(x.id); walk(x.id); }
      });
    };
    walk(rootId);
    return out;
  };

  const removeTask = async (task: Task) => {
    setConfirmDelete(null);
    // 先删子孙、再删自己，避免数据库外键约束导致删除失败
    const ids = [...collectDescendants(task.id).reverse(), task.id];
    const removing = new Set(ids);
    const backup = tasks;
    // 立即从界面移除，操作有即时反馈
    setTasks((prev) => prev.filter((x) => !removing.has(x.id)));
    try {
      for (const id of ids) {
        if (id.startsWith("temp-")) continue; // 临时任务未入库，跳过
        const res = await fetch("/api/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "delete", task_id: id }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({} as any));
          throw new Error(data?.error || `HTTP ${res.status}`);
        }
      }
      router.refresh();
    } catch (err: any) {
      // 失败：恢复界面并把真正的错误告诉用户
      setTasks(backup);
      alert(t.deleteFail + (err?.message || "unknown"));
      router.refresh();
    }
  };

  const openTransfer = (task: Task) => { setTransferTask(task); setTransferTo(transferTargets.find((x) => x.id !== task.assignee_id)?.id ?? ""); };
  const doTransfer = async () => {
    const task = transferTask;
    if (!task || !transferTo) return;
    const target = transferTargets.find((x) => x.id === transferTo);
    setTransferBusy(true);
    const res = await fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "transfer", task_id: task.id, to_assignee_id: transferTo }) });
    setTransferBusy(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({} as any));
      alert(t.transferFail + (data?.error || `HTTP ${res.status}`));
      return;
    }
    setTransferTask(null);
    setToast(`${t.transferDone} ${target?.name ?? ""}`);
    setTimeout(() => setToast(""), 2000);
    router.refresh();
  };

  const openSub = (task: Task) => { setAddingSubFor(task.id); setSubName(""); setSubAssignee(me.id); setSubImportant(false); setSubUrgent(false); setSubStart(""); };
  const submitSub = async (parentId: string) => {
    const name = subName.trim();
    if (!name) return;
    setAddingSubFor(null);
    await api({ action: "assign", name, parent_id: parentId, assignee_id: subAssignee, important: subImportant, urgent: subUrgent, start_at: subStart ? new Date(subStart).toISOString() : null });
    router.refresh();
  };

  const addTask = async () => {
    const names = splitTasks(newTask);
    if (names.length === 0) return;
    setBusy(true);
    setNewTask("");
    const startIso = newStart ? new Date(newStart).toISOString() : null;
    const temps: Task[] = names.map((name, i) => ({ id: "temp-" + Date.now() + "-" + i, name, state: "doing", done_at: null, important, urgent, note: null, assignee_id: me.id, parent_id: null, created_by: me.id, acknowledged: true, start_at: startIso }));
    setTasks((prev) => [...prev, ...temps]);
    let allOk = true;
    for (const name of names) {
      const ok = await api({ action: "assign", name, important, urgent, start_at: startIso });
      if (!ok) allOk = false;
    }
    setBusy(false);
    if (allOk) { setNewStart(""); router.refresh(); }
    else { setNewTask(names.join("\n")); router.refresh(); }
  };

  const logout = async () => { await fetch("/api/logout", { method: "POST" }); router.push("/login"); router.refresh(); };

  const card = (x: Task) => {
    const mine = x.assignee_id === me.id;
    const editing = editingNote === x.id;
    const xNotes: TaskNote[] = notesByTask[x.id] ?? [];
    const needsAck = mine && !!x.created_by && x.created_by !== me.id && !x.acknowledged;
    const kids = tasks.filter((c) => c.parent_id === x.id);
    return (
      <div data-task={x.id} style={{ background: mine ? "#fff" : "#faf5ff", border: `1px solid ${needsAck ? "#f59e0b" : "#e2e8f0"}`, borderLeft: `4px solid ${mine ? "#2563eb" : "#a855f7"}`, borderRadius: 10, overflow: "hidden",
        ...(hiId === x.id ? { outline: "3px solid #2563eb", outlineOffset: 2, boxShadow: "0 0 0 6px rgba(37,99,235,.18)" } : {}) }}>
        <div className="emp-task">
          {x.start_at && <span style={startBadgeStyle}>🕐 {fmtDateTime(x.start_at)}</span>}
          {mine && <button onClick={() => (editingStart === x.id ? setEditingStart(null) : openStart(x))} style={timeBtnStyle(!!x.start_at)}>{t.setTime}</button>}
          {mine && <button onClick={() => setPriority(x, !x.important, x.urgent)} style={chipStyle(x.important, "#1d4ed8")}>{t.important}</button>}
          {mine && <button onClick={() => setPriority(x, x.important, !x.urgent)} style={chipStyle(x.urgent, "#be123c")}>{t.urgent}</button>}
          {mine && needsAck && <button onClick={() => acknowledge(x)} style={ackBtnStyle}>{t.ackReceive}</button>}
          <span className="emp-task-name" style={{ textDecoration: x.state === "done" ? "line-through" : "none", color: x.state === "done" ? "#94a3b8" : "#334155" }}>{x.name}</span>
          <div className="emp-actions">
            {mine ? (
              <>
                <button onClick={() => (editingName === x.id ? setEditingName(null) : openEditName(x))} style={subBtnStyle}>{t.edit}</button>
                <button onClick={() => setEditingNote(editing ? null : x.id)} style={noteBtnStyle(xNotes.length > 0)}>{t.note}</button>
                <button onClick={() => (addingSubFor === x.id ? setAddingSubFor(null) : openSub(x))} style={subBtnStyle}>{t.subAdd}</button>
                {x.state !== "done" && transferTargets.length > 0 && <button onClick={() => openTransfer(x)} style={transferBtnStyle}>{t.transfer}</button>}
                <button onClick={() => setConfirmDelete(x)} style={delBtnStyle}>{t.delete}</button>
              </>
            ) : (
              <>
                <span style={assigneeTagStyle}>→ {staffMap[x.assignee_id] || "?"}</span>
                <span style={x.acknowledged ? ackDoneStyle : ackPendStyle}>{x.acknowledged ? t.confirmed : t.pendingAck}</span>
                {/* 自己派出去的子任务，也可以再转交给别人 */}
                {x.state !== "done" && x.created_by === me.id && transferTargets.length > 0 && <button onClick={() => openTransfer(x)} style={transferBtnStyle}>{t.transfer}</button>}
              </>
            )}
          </div>
          {mine
            ? <>
                <button onClick={() => cycle(x)} style={stateBtnStyle(x.state)}>{t[x.state]}</button>
                {flash && flash.id === x.id && <span style={{ fontSize: 12, fontWeight: 600, color: "#047857", background: "#ecfdf5", border: "1px solid #a7f3d0", borderRadius: 999, padding: "2px 10px", whiteSpace: "nowrap", flex: "none", marginLeft: 8 }}>✓ {flash.msg}</span>}
              </>
            : <span style={stateBadgeStyle(x.state)}>{t[x.state]}</span>}
        </div>

        {x.parent_id && (
          nameById[x.parent_id]
            ? <div className="emp-note" style={{ fontSize: 12, paddingTop: 0 }}>
                <span onClick={() => jumpTo(x.parent_id!)} title={t.gotoTask} style={{ color: "#64748b", cursor: "pointer", textDecoration: "underline dotted", textUnderlineOffset: 3 }}>↳ {t.belongsTo}「{nameById[x.parent_id]}」</span>
              </div>
            : <div className="emp-note" style={{ fontSize: 12, color: "#94a3b8", paddingTop: 0 }}>↳ {t.subtaskGeneric}</div>
        )}
        {kids.length > 0 && (
          <div className="emp-note" style={{ display: "flex", flexDirection: "column", gap: 4, paddingTop: 0 }}>
            {kids.map((c) => (
              <div key={c.id} onClick={() => jumpTo(c.id)} title={t.gotoTask} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, flexWrap: "wrap", cursor: "pointer" }}>
                <span style={{ color: "#94a3b8" }}>↳</span>
                <span style={{ color: c.state === "done" ? "#94a3b8" : "#334155", textDecoration: c.state === "done" ? "line-through" : "underline dotted", textUnderlineOffset: 3, wordBreak: "break-word" }}>{c.name}</span>
                <span style={{ fontSize: 12, color: "#2563eb", background: "#eff6ff", borderRadius: 999, padding: "1px 8px", whiteSpace: "nowrap" }}>{c.assignee_id === me.id ? t.myself : (staffMap[c.assignee_id] || "?")}</span>
                <span style={{ ...stateBadgeStyle(c.state), fontSize: 11, padding: "1px 7px", minWidth: 0, borderRadius: 999 }}>{t[c.state]}</span>
              </div>
            ))}
          </div>
        )}
        <NoteThread
          className="emp-note"
          notes={xNotes}
          editing={editing}
          onCloseEditor={() => setEditingNote(null)}
          onAdd={(body) => addNote(x.id, body)}
          onDelete={deleteNote}
          canDelete={(n) => n.author_id === me.id}
          labels={{ placeholder: t.notePlaceholder, add: t.noteAdd, adding: t.noteAdding, cancel: t.cancel, delete: t.delete, confirmDelete: t.noteDelConfirm, unknownAuthor: t.noteLegacy }}
          lang={lang}
        />
        {editingName === x.id && (
          <div className="emp-note">
            <textarea value={nameDraft} autoFocus onChange={(e) => setNameDraft(e.target.value)} rows={2} placeholder={t.editPlaceholder}
              style={{ width: "100%", padding: 10, border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 14, fontFamily: "inherit", outline: "none", resize: "vertical", boxSizing: "border-box" }} />
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button onClick={() => saveName(x)} disabled={!nameDraft.trim()} style={{ ...smallPrimary, opacity: nameDraft.trim() ? 1 : 0.5 }}>{t.save}</button>
              <button onClick={() => setEditingName(null)} style={smallGhost}>{t.cancel}</button>
            </div>
          </div>
        )}
        {editingStart === x.id && (
          <div className="emp-note" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: 12, color: "#64748b" }}>{t.startTime}</span>
            <input type="datetime-local" value={startDraft} onChange={(e) => setStartDraft(e.target.value)} style={selectStyle} />
            <button onClick={() => saveStart(x)} style={smallPrimary}>{t.save}</button>
            <button onClick={() => saveStart(x, null)} style={smallGhost}>{t.clearTime}</button>
            <button onClick={() => setEditingStart(null)} style={smallGhost}>{t.cancel}</button>
          </div>
        )}
        {addingSubFor === x.id && (
          <div className="emp-note" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <input value={subName} autoFocus onChange={(e) => setSubName(e.target.value)} placeholder={t.subPlaceholder} style={fieldStyle} />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: 12, color: "#64748b" }}>{t.assignTo}</span>
              <select value={subAssignee} onChange={(e) => setSubAssignee(e.target.value)} style={selectStyle}>
                {staff.map((s) => <option key={s.id} value={s.id}>{s.id === me.id ? t.myself : s.name}</option>)}
              </select>
              <button onClick={() => setSubImportant((v) => !v)} style={chipStyle(subImportant, "#1d4ed8")}>{t.important}</button>
              <button onClick={() => setSubUrgent((v) => !v)} style={chipStyle(subUrgent, "#be123c")}>{t.urgent}</button>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: 12, color: "#64748b" }}>{t.startTime}</span>
              <input type="datetime-local" value={subStart} onChange={(e) => setSubStart(e.target.value)} style={selectStyle} />
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={() => submitSub(x.id)} disabled={!subName.trim()} style={{ ...smallPrimary, opacity: subName.trim() ? 1 : 0.5 }}>{t.subConfirm}</button>
              <button onClick={() => setAddingSubFor(null)} style={smallGhost}>{t.cancel}</button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="emp" style={{ minHeight: "100vh", background: "#f8fafc", fontFamily: 'system-ui,-apple-system,"PingFang SC",sans-serif', color: "#1e293b" }}>
      <style>{CSS}</style>
      <header style={{ background: "#0f172a", color: "#f1f5f9", position: "sticky", top: 0, zIndex: 10 }}>
        <div className="emp-head-in">
          <span style={{ color: "#fbbf24", fontFamily: "ui-monospace,monospace", letterSpacing: ".08em", fontSize: 13 }}>● {t.brand}</span>
          <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 14 }}>
            <NotifyBell meId={me.id} extra={startNotifs} />
            <span style={{ color: "#cbd5e1" }}>{me.name}</span>
            <button onClick={logout} style={{ background: "none", border: "none", color: "#cbd5e1", cursor: "pointer", fontSize: 14 }}>{t.logout}</button>
          </div>
        </div>
      </header>

      <main className="emp-wrap">
        <div className="emp-profile" style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 20, marginBottom: 20 }}>
          <div className="emp-avatar" style={{ width: 48, height: 48, flex: "none", borderRadius: "50%", background: "#1e293b", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 500, fontSize: 17 }}>{me.name.slice(-2)}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 className="emp-hi" style={{ fontSize: 19, fontWeight: 700, margin: 0 }}>{t.hi}，{me.name}</h2>
            <p style={{ fontSize: 13, color: "#64748b", margin: "4px 0 0" }}>{me.dept} · {me.role}</p>
          </div>
          <div className="emp-pct" style={{ textAlign: "right" }}>
            <div style={{ fontSize: 26, fontWeight: 700 }}>{pct}%</div>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>{t.todayCount} {done}/{total}</div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "0 0 6px" }}>
          <h3 style={{ fontSize: 15, fontWeight: 600, color: "#475569", margin: 0 }}>{t.myTasks}</h3>
          <a href="/clock" style={{ fontSize: 12, fontWeight: 600, padding: "4px 14px", borderRadius: 999, background: "#059669", color: "#fff", textDecoration: "none", whiteSpace: "nowrap" }}>{t.clock}</a>
          {!me.hide_do && <a href="/admin/do" style={{ fontSize: 12, padding: "3px 12px", borderRadius: 999, border: "1px solid #cbd5e1", background: "#fff", color: "#334155", textDecoration: "none", whiteSpace: "nowrap" }}>{t.doFlow}</a>}
        </div>
        <p style={{ fontSize: 12, color: "#94a3b8", margin: "0 0 14px" }}>{t.hint}</p>

        <div className="emp-add">
          <textarea value={newTask} onChange={(e) => setNewTask(e.target.value)} placeholder={t.addPlaceholder} rows={3}
            style={{ padding: "12px", border: "1px solid #cbd5e1", borderRadius: 8, outline: "none", fontSize: 16, resize: "vertical", fontFamily: "inherit", lineHeight: 1.5 }} />
          <button onClick={addTask} disabled={busy || !newTask.trim()}
            style={{ background: "#0f172a", color: "#fff", border: "none", borderRadius: 8, padding: "0 18px", height: 46, fontSize: 15, fontWeight: 500, cursor: "pointer", opacity: busy || !newTask.trim() ? 0.5 : 1, whiteSpace: "nowrap" }}>
            {busy ? t.adding : t.add}
          </button>
        </div>

        <div className="emp-prio">
          <span style={{ fontSize: 13, color: "#64748b" }}>{t.priority}：</span>
          <button type="button" onClick={() => setImportant((v) => !v)} style={toggleStyle(important, "#1d4ed8")}>{important ? "✓ " : ""}{t.important}</button>
          <button type="button" onClick={() => setUrgent((v) => !v)} style={toggleStyle(urgent, "#be123c")}>{urgent ? "✓ " : ""}{t.urgent}</button>
          <span style={{ fontSize: 12, color: "#94a3b8" }}>→</span>
          <span style={{ fontSize: 11, padding: "1px 8px", borderRadius: 999, color: QUAD_META[q].color, background: QUAD_META[q].bg }}>{t[QUAD_META[q].key]}</span>
        </div>

        <div className="emp-prio" style={{ marginTop: 8 }}>
          <span style={{ fontSize: 13, color: "#64748b" }}>{t.startTime}：</span>
          <input type="datetime-local" value={newStart} onChange={(e) => setNewStart(e.target.value)} style={selectStyle} />
          {newStart && <button type="button" onClick={() => setNewStart("")} style={{ ...smallGhost, padding: "4px 10px" }}>{t.clearTime}</button>}
          <span style={{ fontSize: 11, color: "#94a3b8" }}>{t.optional}</span>
        </div>

        <div style={{ display: "flex", gap: 16, fontSize: 12, color: "#64748b", margin: "0 0 12px" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: "#2563eb", display: "inline-block" }} />{t.mineLegend}</span>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: "#a855f7", display: "inline-block" }} />{t.delegatedLegend}</span>
        </div>

        {activeTasks.length === 0 ? (
          <div style={{ textAlign: "center", color: "#94a3b8", padding: 40, background: "#fff", border: "1px dashed #e2e8f0", borderRadius: 12 }}>{t.empty}</div>
        ) : (
          dayGroups.map((g) => (
            <div key={g.key || "none"} style={{ marginBottom: 22 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 0 10px" }}>
                <span style={{ fontSize: 14, fontWeight: 700, color: g.key === "" ? "#94a3b8" : "#0369a1" }}>{dayLabel(g.iso)}</span>
                <span style={{ fontSize: 12, color: "#94a3b8" }}>{g.list.length}</span>
                <div style={{ flex: 1, height: 1, background: "#eef2f7" }} />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {g.list.map((x) => <div key={x.id}>{card(x)}</div>)}
              </div>
            </div>
          ))
        )}

        {doneTasks.length > 0 && (
          <div style={{ marginTop: 20 }}>
            <button onClick={() => setShowHistory((v) => !v)}
              style={{ display: "flex", alignItems: "center", gap: 8, background: "none", border: "none", cursor: "pointer", fontSize: 15, fontWeight: 600, color: "#475569", padding: 0 }}>
              <span style={{ transform: showHistory ? "rotate(90deg)" : "none", transition: "transform .2s" }}>▶</span>
              {t.completed}（{doneTasks.length}）
            </button>
            {showHistory && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
                {doneTasks.map((x) => <div key={x.id}>{card(x)}</div>)}
              </div>
            )}
          </div>
        )}
      </main>

      {confirmDelete && (
        <div style={empOverlay} onClick={() => setConfirmDelete(null)}>
          <div style={empModal} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{t.deleteTitle}</h3>
            <p style={{ fontSize: 14, color: "#64748b", margin: "10px 0 4px" }}>{t.deleteMsg}</p>
            <p style={{ fontSize: 15, fontWeight: 600, margin: "0 0 20px", wordBreak: "break-word" }}>{confirmDelete.name}</p>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button onClick={() => setConfirmDelete(null)} style={empGhostBtn}>{t.cancel}</button>
              <button onClick={() => removeTask(confirmDelete)} style={empDangerBtn}>{t.delete}</button>
            </div>
          </div>
        </div>
      )}
      {transferTask && (
        <div style={empOverlay} onClick={() => setTransferTask(null)}>
          <div style={empModal} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{t.transferTitle}</h3>
            <p style={{ fontSize: 15, fontWeight: 600, margin: "10px 0 14px", wordBreak: "break-word" }}>{transferTask.name}</p>
            <p style={{ fontSize: 13, color: "#64748b", margin: "0 0 6px" }}>{t.transferTo}</p>
            <select value={transferTo} onChange={(e) => setTransferTo(e.target.value)} style={fieldStyle}>
              {transferTargets.filter((x) => x.id !== transferTask.assignee_id).map((x) => (
                <option key={x.id} value={x.id}>{x.name}{x.is_admin ? ` · ${t.adminTag}` : x.is_manager ? ` · ${t.managerTag}` : x.role ? ` · ${x.role}` : ""}</option>
              ))}
            </select>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 20 }}>
              <button onClick={() => setTransferTask(null)} style={empGhostBtn}>{t.cancel}</button>
              <button disabled={transferBusy || !transferTo} onClick={doTransfer} style={{ ...empDangerBtn, background: "#2563eb", opacity: transferBusy ? 0.6 : 1 }}>{transferBusy ? t.transferring : t.transferConfirm}</button>
            </div>
          </div>
        </div>
      )}
      {toast && (
        <div style={{ position: "fixed", left: "50%", top: 72, transform: "translateX(-50%)", background: "#0f172a", color: "#fff", padding: "12px 22px", borderRadius: 999, fontSize: 15, fontWeight: 600, zIndex: 100, boxShadow: "0 10px 30px rgba(15,23,42,.35)" }}>✓ {toast}</div>
      )}
      {confirmDone && (
        <div style={empOverlay} onClick={() => setConfirmDone(null)}>
          <div style={empModal} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{t.doneTitle}</h3>
            <p style={{ fontSize: 14, color: "#64748b", margin: "10px 0 4px" }}>{t.doneMsg}</p>
            <p style={{ fontSize: 15, fontWeight: 600, margin: "0 0 20px", wordBreak: "break-word" }}>{confirmDone.name}</p>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button onClick={() => setConfirmDone(null)} style={empGhostBtn}>{t.cancel}</button>
              <button onClick={() => { const task = confirmDone; setConfirmDone(null); doCycleNow(task); }} style={{ ...empDangerBtn, background: "#0f172a" }}>{t.doneConfirm}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
