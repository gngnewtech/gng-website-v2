"use client";

import React, { useState, useMemo, useEffect } from "react";
import NotifyBell from "../_shared/NotifyBell";
import { useRouter } from "next/navigation";
import NoteThread, { type TaskNote } from "../_shared/NoteThread";
import { createClient } from "@/lib/supabase/client";
import { mergeDoPdf, pickMergeFiles } from "@/lib/mergeDoPdf";
import { photosToPdf } from "@/lib/photoToPdf";
import { ddmmyyyy, ddmmyyyyHM } from "@/lib/fmtDate";
import VisaCard from "./VisaCard";
import AttendanceCard from "./AttendanceCard";

const NOTE_LABELS = { placeholder: "写进一步的进展或消息…", add: "添加跟进", adding: "保存中…", cancel: "取消", delete: "删除", confirmDelete: "删除这条跟进？", unknownAuthor: "（原备注）" };

type TaskState = "todo" | "doing" | "done";
type Task = { id: string; assignee_id: string; parent_id?: string | null; name: string; state: TaskState; important: boolean; urgent: boolean; note: string | null; is_private?: boolean; start_at?: string | null; recur?: Recur | null; sort_order?: number | null };
type DoOrder = { id: string; title: string; do_no: string | null; invoice_no: string | null; assignee_id: string; created_at: string; done_at: string | null; returned_at?: string | null; return_reason?: string | null; returned_by_name?: string | null };
type DoFile = { id: string; order_id: string; path: string; name: string; mime: string | null; uploaded_by_name: string | null; created_at: string; step_id?: string | null };
const DO_BUCKET = "do-files";
const DO_MAX_MB = 10;
const isImgFile = (f: { mime: string | null; name: string }) => (f.mime ?? "").startsWith("image/") || /\.(png|jpe?g|webp|gif|heic|heif)$/i.test(f.name);
type DoStep = { id: string; order_id: string; step_no: number; name: string; done_at: string | null; done_by_name: string | null; assignee_id?: string | null };
type Employee = { id: string; name: string; role: string | null; dept: string | null; email: string; absent: boolean; is_admin?: boolean; is_manager?: boolean; user_id?: string | null; username?: string | null; hide_do?: boolean };

function stats(tasks: Task[]) {
  const total = tasks.length;
  const done = tasks.filter((t) => t.state === "done").length;
  const doing = tasks.filter((t) => t.state === "doing").length;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  return { total, done, doing, pct };
}
type Status = "completed" | "ontrack" | "behind" | "absent";
function statusOf(emp: Employee, tasks: Task[]): Status {
  if (emp.absent) return "absent";
  const { pct, doing } = stats(tasks);
  if (pct === 100 && tasks.length > 0) return "completed";
  if (pct < 40 && doing === 0) return "behind";
  return "ontrack";
}
const META: Record<Status, { label: string; color: string; bg: string; bar: string }> = {
  completed: { label: "已完成", color: "#047857", bg: "#ecfdf5", bar: "#10b981" },
  ontrack: { label: "进行中", color: "#b45309", bg: "#fffbeb", bar: "#f59e0b" },
  behind: { label: "进度落后", color: "#be123c", bg: "#fff1f2", bar: "#f43f5e" },
  absent: { label: "未打卡", color: "#64748b", bg: "#f1f5f9", bar: "#cbd5e1" },
};
const TASK_LABEL: Record<TaskState, string> = { todo: "待开始", doing: "进行中", done: "已完成" };
// —— 重复规则 ——
type Recur = "daily" | "weekly" | "monthly" | "bimonthly" | "quarterly" | "yearly";
const RECUR_LABEL: Record<Recur, string> = { daily: "每天", weekly: "每周", monthly: "每月", bimonthly: "每2个月", quarterly: "每3个月", yearly: "每年" };
const RECUR_OPTIONS: { v: Recur | ""; label: string }[] = [
  { v: "", label: "不重复" }, { v: "daily", label: "每天" }, { v: "weekly", label: "每周" }, { v: "monthly", label: "每月" }, { v: "bimonthly", label: "每2个月" }, { v: "quarterly", label: "每3个月" }, { v: "yearly", label: "每年" },
];
const pad2 = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
// 是否是「今天」的未完成任务（按本地日期）
function isToday(t: Task) {
  return !!t.start_at && t.state !== "done" && dayKey(new Date(t.start_at)) === dayKey(new Date());
}
// 开始日期在明天及以后 → 自动排到下面（到了那天自动回到上面）
function isFuture(t: Task) {
  return !!t.start_at && dayKey(new Date(t.start_at)) > dayKey(new Date());
}
// 排序分组：今天/过期/没日期 为一组；以后的按日期各成一组
const sortBucket = (t: Task) => (isFuture(t) ? dayKey(new Date(t.start_at as string)) : "");
// 开始日期标签（按本地日期显示）；今天的任务用醒目的橙色「今天」
function StartBadge({ t }: { t: Task }) {
  if (!t.start_at) return null;
  const d = new Date(t.start_at);
  const txt = ddmmyyyy(d);
  const recur = t.recur ? ` · 🔁${RECUR_LABEL[t.recur]}` : "";
  if (isToday(t)) {
    return <span style={{ fontSize: 12, fontWeight: 700, color: "#fff", background: "#f59e0b", borderRadius: 999, padding: "2px 10px", whiteSpace: "nowrap", flex: "none" }}>📅 今天 {txt}{recur}</span>;
  }
  return <span style={{ fontSize: 11, color: "#0369a1", background: "#f0f9ff", borderRadius: 999, padding: "2px 8px", whiteSpace: "nowrap", flex: "none" }}>📅 {txt}{recur}</span>;
}
const TASK_TONE: Record<TaskState, { color: string; bg: string }> = {
  todo: { color: "#64748b", bg: "#f1f5f9" },
  doing: { color: "#b45309", bg: "#fffbeb" },
  done: { color: "#047857", bg: "#ecfdf5" },
};

// —— 四象限（重要 × 紧急）——
type Quadrant = 1 | 2 | 3 | 4;
function quadrantOf(t: Task): Quadrant {
  if (t.important && t.urgent) return 1;
  if (t.important) return 2;
  if (t.urgent) return 3;
  return 4;
}
const QUAD_META: Record<Quadrant, { label: string; color: string; bg: string; rank: number }> = {
  1: { label: "重要紧急", color: "#be123c", bg: "#fff1f2", rank: 0 },
  2: { label: "重要不急", color: "#1d4ed8", bg: "#eff6ff", rank: 1 },
  3: { label: "紧急不重要", color: "#c2410c", bg: "#fff7ed", rank: 2 },
  4: { label: "一般", color: "#64748b", bg: "#f1f5f9", rank: 3 },
};
// 排序：先按重要，后按紧急（象限一 → 二 → 三 → 四）
function byPriority(a: Task, b: Task) {
  return QUAD_META[quadrantOf(a)].rank - QUAD_META[quadrantOf(b)].rank;
}
// 排序：有时间的按时间从早到晚在前 → 没时间的在后 → 同一时间/都没时间时紧急优先，再按重要紧急
function byTimeUrgent(a: Task, b: Task) {
  const at = a.start_at ? 0 : 1, bt = b.start_at ? 0 : 1;
  if (at !== bt) return at - bt;                                   // 没时间的沉到后面
  if (a.start_at && b.start_at && a.start_at !== b.start_at)        // 有时间的按时间从早到晚
    return a.start_at < b.start_at ? -1 : 1;
  const au = a.urgent ? 0 : 1, bu = b.urgent ? 0 : 1;              // 同一时间/都没时间：紧急优先
  if (au !== bu) return au - bu;
  return byPriority(a, b);
}
// 今天的任务排最前，其余按原规则
function byTodayFirst(a: Task, b: Task) {
  const at = isToday(a) ? 0 : 1, bt = isToday(b) ? 0 : 1;
  return at !== bt ? at - bt : byTimeUrgent(a, b);
}
// —— 去重：任务名归一化（去首尾空格、合并空白、去编号前缀、忽略大小写和全/半角标点差异）——
function normName(s: string) {
  return (s ?? "")
    .normalize("NFKC")
    .trim()
    .replace(/^(?:[（(]\d{1,3}[)）]\s*|\d{1,3}(?:[)）、:：]|\.(?!\d))\s*|[-*•·]\s+)/, "")
    .replace(/[\s。．.,，;；!！?？]+$/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}
// 找出同一员工名下「名字相同的未完成任务」，每组保留一条（进行中 > 有跟进 > 有子任务 > 排在前面的）
function findDuplicates(tasks: Task[], allTasks: Task[], notesByTask: Record<string, TaskNote[]>) {
  const groups: Record<string, Task[]> = {};
  tasks.filter((t) => t.state !== "done").forEach((t) => { const k = normName(t.name); if (k) (groups[k] ||= []).push(t); });
  const hasKids = (t: Task) => allTasks.some((x) => x.parent_id === t.id);
  const score = (t: Task) => (t.state === "doing" ? 4 : 0) + ((notesByTask[t.id]?.length ?? 0) > 0 ? 2 : 0) + (hasKids(t) ? 1 : 0);
  const dupIds = new Set<string>();      // 所有属于重复组的任务（用于打标记）
  const removable: Task[] = [];          // 可以安全删掉的多余任务（无跟进、无子任务）
  const kept: Task[] = [];               // 有跟进/子任务、不自动删的多余任务
  let groupCount = 0;
  Object.values(groups).forEach((list) => {
    if (list.length < 2) return;
    groupCount++;
    list.forEach((t) => dupIds.add(t.id));
    const [, ...extras] = [...list].sort((a, b) => score(b) - score(a));
    extras.forEach((t) => ((notesByTask[t.id]?.length ?? 0) > 0 || hasKids(t) ? kept : removable).push(t));
  });
  return { dupIds, removable, kept, groupCount };
}
// 私密任务标记（只有管理员会拿到私密任务，经理那边数据库已过滤）
function PrivateBadge({ t }: { t: Task }) {
  if (!t.is_private) return null;
  return <span style={{ fontSize: 11, padding: "1px 7px", borderRadius: 999, color: "#7c3aed", background: "#f5f3ff", whiteSpace: "nowrap", flex: "none" }}>🔒 私密</span>;
}
function QuadBadge({ t }: { t: Task }) {
  const q = QUAD_META[quadrantOf(t)];
  return <span style={{ fontSize: 11, padding: "1px 7px", borderRadius: 999, color: q.color, background: q.bg, whiteSpace: "nowrap" }}>{q.label}</span>;
}
const chipStyle = (on: boolean, c: string): React.CSSProperties => ({ fontSize: 12, padding: "3px 10px", borderRadius: 999, cursor: "pointer", border: `1px solid ${on ? c : "#e2e8f0"}`, background: on ? c : "#fff", color: on ? "#fff" : "#94a3b8", fontWeight: on ? 600 : 400, whiteSpace: "nowrap", flex: "none" });
const actBtn = (color: string = "#475569", border: string = "#cbd5e1"): React.CSSProperties => ({ fontSize: 13, padding: "3px 12px", borderRadius: 6, cursor: "pointer", border: `1px solid ${border}`, background: "#fff", color, whiteSpace: "nowrap", flex: "none" });
const sortBtn = (disabled: boolean): React.CSSProperties => ({ width: 24, height: 24, padding: 0, borderRadius: 6, border: "1px solid #e2e8f0", background: "#fff", color: disabled ? "#cbd5e1" : "#475569", cursor: disabled ? "default" : "pointer", fontSize: 13, lineHeight: "22px" });
const noteBtnStyle = (has: boolean): React.CSSProperties => ({ fontSize: 12, padding: "3px 10px", borderRadius: 999, cursor: "pointer", border: `1px solid ${has ? "#0f172a" : "#e2e8f0"}`, background: has ? "#0f172a" : "#fff", color: has ? "#fff" : "#94a3b8", whiteSpace: "nowrap", flex: "none" });

async function api(body: any) {
  const res = await fetch("/api/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.ok;
}
// 员工账号管理接口，返回 {ok, error?, created?}
async function empApi(body: any): Promise<{ ok: boolean; error?: string; created?: boolean; warning?: string }> {
  const res = await fetch("/api/employees", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, error: data?.error, created: data?.created, warning: data?.warning };
}

export default function AdminBoard({ employees, tasks: tasksProp, notes: notesProp = [], doOrders = [], doSteps: doStepsProp = [], doFiles = [], meId = null, adminEmail, isAdmin }: { employees: Employee[]; tasks: Task[]; notes?: TaskNote[]; doOrders?: DoOrder[]; doSteps?: DoStep[]; doFiles?: DoFile[]; meId?: string | null; adminEmail: string; isAdmin: boolean }) {
  const router = useRouter();
  const [doSteps, setDoSteps] = useState<DoStep[]>(doStepsProp);
  useEffect(() => { setDoSteps(doStepsProp); }, [doStepsProp]);
  const stepsByOrder = useMemo(() => {
    const m: Record<string, DoStep[]> = {};
    doSteps.forEach((s) => { (m[s.order_id] ||= []).push(s); });
    Object.values(m).forEach((l) => l.sort((a, b) => a.step_no - b.step_no));
    return m;
  }, [doSteps]);
  const myName = employees.find((e) => e.id === meId)?.name ?? null;
  const doToggleStep = async (st: DoStep) => {
    const next = !st.done_at;
    const dt = DO_T[doLangNow()]; const stName = doStepName(st.name, doLangNow());
    if (!next && !confirm(dt.undoConfirm(stName))) return;
    const backup = doSteps;
    setDoSteps((prev) => prev.map((x) => (x.id === st.id ? { ...x, done_at: next ? new Date().toISOString() : null, done_by_name: next ? myName : null } : x)));
    const res = await fetch("/api/do", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "toggleStep", step_id: st.id, done: next }) });
    if (!res.ok) { setDoSteps(backup); const d = await res.json().catch(() => ({} as any)); showToast(d?.error || dt.opFail); return; }
    router.refresh();
  };
  // 分配 DO 某一步的负责人（toId 为空 = 取消分配）
  const doAssignStep = async (st: DoStep, toId: string | null) => {
    const dt = DO_T[doLangNow()]; const stName = doStepName(st.name, doLangNow());
    const backup = doSteps;
    setDoSteps((prev) => prev.map((x) => (x.id === st.id ? { ...x, assignee_id: toId } : x)));
    const res = await fetch("/api/do", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "assignStep", step_id: st.id, to_assignee_id: toId }) });
    if (!res.ok) { setDoSteps(backup); const d = await res.json().catch(() => ({} as any)); showToast(d?.error || dt.assignFail); return; }
    showToast(toId ? dt.assigned(stName, employees.find((e) => e.id === toId)?.name ?? "") : dt.unassigned(stName));
    router.refresh();
  };
  const [tasks, setTasks] = useState<Task[]>(tasksProp);
  useEffect(() => { setTasks(tasksProp); }, [tasksProp]);
  const [notes, setNotes] = useState<TaskNote[]>(notesProp);
  useEffect(() => { setNotes(notesProp); }, [notesProp]);
  const notesByTask = useMemo(() => {
    const m: Record<string, TaskNote[]> = {};
    notes.forEach((n) => { (m[n.task_id] ||= []).push(n); });
    return m;
  }, [notes]);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignFor, setAssignFor] = useState<string | undefined>(undefined);
  const [subFor, setSubFor] = useState<Task | null>(null);
  // 点子任务 / 「属于」→ 跳到该任务负责人的页面并定位到那条任务
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Task | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(null), 1800); };
  const [credsFor, setCredsFor] = useState<Employee | null>(null);
  const [removeEmp, setRemoveEmp] = useState<Employee | null>(null);
  const [staffOpen, setStaffOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [editTask, setEditTask] = useState<Task | null>(null);

  const tasksOf = (empId: string) => tasks.filter((t) => t.assignee_id === empId);
  const selected = employees.find((e) => e.id === selectedId) ?? null;
  const jumpToTask = (t: Task) => {
    if (!employees.some((e) => e.id === t.assignee_id)) { showToast("找不到这条任务的负责人"); return; }
    setSelectedId(t.assignee_id);
    setFocusTaskId(t.id);
  };

  const overview = useMemo(() => {
    const c: Record<Status, number> = { completed: 0, ontrack: 0, behind: 0, absent: 0 };
    employees.forEach((e) => (c[statusOf(e, tasksOf(e.id))] += 1));
    return c;
  }, [employees, tasks]);

  const filtered = employees.filter((e) => e.name.includes(query) || (e.role ?? "").includes(query) || (e.dept ?? "").includes(query));

  // 批量分配：names 每一项建一条独立任务，按顺序逐条提交（保持原顺序）
  const doAssign = async (empId: string, names: string[], important: boolean, urgent: boolean, isPrivate: boolean, startAt: string, recur: Recur | "") => {
    // 去重：同一批里重复的、以及 TA 名下已有同名未完成任务的，都跳过
    const existing = new Set(tasks.filter((t) => t.assignee_id === empId && t.state !== "done").map((t) => normName(t.name)));
    const seen = new Set<string>();
    const toCreate = names.filter((n) => { const k = normName(n); if (!k || existing.has(k) || seen.has(k)) return false; seen.add(k); return true; });
    const skipped = names.length - toCreate.length;
    const who = employees.find((e) => e.id === empId)?.name ?? "";
    if (toCreate.length === 0) { setAssignOpen(false); showToast(`${who} 已有这些任务，未重复创建`); return; }
    setBusy(true);
    // 设了重复但没选日期 → 从今天开始
    const day = startAt || (recur ? dayKey(new Date()) : "");
    const start_at = day ? new Date(`${day}T00:00`).toISOString() : null;
    let ok = 0;
    for (const name of toCreate) {
      const r = await api({ action: "assign", assignee_id: empId, name, important, urgent, is_private: isAdmin && isPrivate, start_at, recur: recur || null });
      if (r) ok++;
    }
    setBusy(false); setAssignOpen(false);
    const skipTxt = skipped > 0 ? `，跳过重复 ${skipped} 条` : "";
    showToast(ok === toCreate.length ? `已分配 ${ok} 条任务给 ${who}${skipTxt}` : `成功 ${ok} 条，失败 ${toCreate.length - ok} 条${skipTxt}`);
    router.refresh();
  };
  // 去重：批量删除多余的重复任务（只删没有跟进、没有子任务的那些）
  const doDedupe = async (list: Task[]) => {
    if (list.length === 0) return;
    const ids = new Set(list.map((t) => t.id));
    const backup = tasks;
    setTasks((prev) => prev.filter((x) => !ids.has(x.id)));
    let ok = 0;
    for (const t of list) if (await api({ action: "delete", task_id: t.id })) ok++;
    if (ok < list.length) { setTasks(backup); showToast(`已删除 ${ok} 条，失败 ${list.length - ok} 条`); }
    else showToast(`已去重，删除 ${ok} 条重复任务`);
    router.refresh();
  };
  // 子任务：原任务留在原负责人名下，给选中的同事新建一条子任务（parent_id = 原任务）
  const doSubtask = async (parent: Task, toId: string, name: string, startDay: string, important: boolean, urgent: boolean) => {
    setBusy(true);
    const ok = await api({ action: "assign", parent_id: parent.id, assignee_id: toId, name, important, urgent, is_private: isAdmin && !!parent.is_private, start_at: startDay ? new Date(`${startDay}T00:00`).toISOString() : null });
    setBusy(false);
    if (ok) { setSubFor(null); showToast(`已分派子任务给 ${employees.find((e) => e.id === toId)?.name ?? ""}`); }
    else showToast("分派失败");
    router.refresh();
  };
  const doCycle = async (task: Task) => {
    // 已完成再点 → 复制一条新的「进行中」任务给同一员工，原任务保持已完成
    if (task.state === "done") {
      if (task.recur) { showToast("重复任务已自动生成下一次"); return; }
      await api({ action: "assign", assignee_id: task.assignee_id, name: task.name, important: task.important, urgent: task.urgent, is_private: isAdmin && !!task.is_private });
      router.refresh();
      return;
    }
    const order: TaskState[] = ["todo", "doing", "done"];
    const next = order[(order.indexOf(task.state) + 1) % 3];
    // 先本地立即切换，点一下马上变；再同步后端
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, state: next, done_at: next === "done" ? new Date().toISOString() : null } : x)));
    const ok = await api({ action: "setState", task_id: task.id, state: next });
    if (!ok) setTasks((prev) => prev.map((x) => (x.id === task.id ? task : x)));
    else if (next === "done" && task.recur) showToast(`已生成下一次（${RECUR_LABEL[task.recur]}）`);
    router.refresh();
  };
  // 每日任务手动排序：ids = 未完成任务的新顺序，依次写入 sort_order
  const doReorder = async (ids: string[]) => {
    const backup = tasks;
    const pos: Record<string, number> = Object.fromEntries(ids.map((id, i) => [id, i]));
    setTasks((prev) => prev.map((x) => (x.id in pos ? { ...x, sort_order: pos[x.id] } : x)));
    const ok = await api({ action: "reorder", ids });
    if (!ok) { setTasks(backup); showToast("排序保存失败"); }
  };
  // 主任务卡片里的子任务：直接「开始」/「完成」（不用二次确认）
  const doSetState = async (task: Task, next: TaskState) => {
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, state: next, done_at: next === "done" ? new Date().toISOString() : null } : x)));
    const ok = await api({ action: "setState", task_id: task.id, state: next });
    if (!ok) { setTasks((prev) => prev.map((x) => (x.id === task.id ? task : x))); showToast("操作失败"); }
    else if (next === "done" && task.recur) showToast(`已生成下一次（${RECUR_LABEL[task.recur]}）`);
    router.refresh();
  };
  const doSetPriority = async (task: Task, important: boolean, urgent: boolean) => {
    await api({ action: "setPriority", task_id: task.id, important, urgent });
    router.refresh();
  };
  const doAddNote = async (taskId: string, body: string): Promise<boolean> => {
    const res = await fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "addNote", task_id: taskId, body }) });
    const data = await res.json().catch(() => ({} as any));
    if (!res.ok || !data?.note) { showToast(data?.error || "保存失败"); return false; }
    setNotes((prev) => [...prev, data.note]);
    // 跟进后日期自动顺延到明天
    if (data.start_at) { setTasks((prev) => prev.map((x) => (x.id === taskId ? { ...x, start_at: data.start_at } : x))); router.refresh(); }
    return true;
  };
  const doDeleteNote = async (note: TaskNote) => {
    const backup = notes;
    setNotes((prev) => prev.filter((n) => n.id !== note.id));
    const res = await fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "deleteNote", note_id: note.id }) });
    if (!res.ok) { setNotes(backup); const d = await res.json().catch(() => ({} as any)); showToast(d?.error || "删除失败"); }
  };
  const doSetStart = async (taskId: string, startIso: string | null, recur: Recur | null) => {
    setTasks((prev) => prev.map((x) => (x.id === taskId ? { ...x, start_at: startIso, recur: startIso ? recur : null } : x)));
    await api({ action: "setStart", task_id: taskId, start_at: startIso, recur });
    router.refresh();
  };
  const doSetCredentials = async (employeeId: string, username: string, password: string) => {
    const r = await empApi({ action: "setCredentials", employee_id: employeeId, username, password });
    if (r.ok) {
      setCredsFor(null);
      showToast(r.created ? "已开通登录账号" : "账号已更新");
      router.refresh();
    } else {
      showToast(r.error || "操作失败");
    }
  };
  const doAddEmployee = async (name: string, username: string, password: string, role: string, dept: string) => {
    const r = await empApi({ action: "addEmployee", name, username, password, role, dept });
    if (r.ok) { setAddOpen(false); showToast("已添加员工"); router.refresh(); }
    else { showToast(r.error || "添加失败"); }
  };
  const doDeleteEmployee = async (emp: Employee) => {
    setBusy(true);
    const r = await empApi({ action: "deleteEmployee", employee_id: emp.id });
    setBusy(false);
    if (r.ok) {
      setRemoveEmp(null); setSelectedId(null);
      showToast(r.warning || `已删除员工 ${emp.name}`);
      router.refresh();
    } else {
      showToast(r.error || "删除失败");
    }
  };
  const doDelete = async (task: Task) => {
    setConfirmDelete(null);
    // 先删子孙任务（深层在前），再删自己
    const ids: string[] = [];
    const walk = (pid: string) => tasks.forEach((x) => { if (x.parent_id === pid) { walk(x.id); ids.push(x.id); } });
    walk(task.id);
    for (const id of [...ids, task.id]) await api({ action: "delete", task_id: id });
    router.refresh();
  };
  const doEditTask = async (original: Task, name: string, assigneeId: string, important: boolean, urgent: boolean) => {
    setEditTask(null);
    const nm = name.trim();
    setTasks((prev) => prev.map((x) => (x.id === original.id ? { ...x, name: nm || x.name, assignee_id: assigneeId, important, urgent } : x)));
    const calls: Promise<boolean>[] = [];
    if (nm && nm !== original.name) calls.push(api({ action: "setName", task_id: original.id, name: nm }));
    if (assigneeId && assigneeId !== original.assignee_id) calls.push(api({ action: "transfer", task_id: original.id, to_assignee_id: assigneeId }));
    if (important !== original.important || urgent !== original.urgent) calls.push(api({ action: "setPriority", task_id: original.id, important, urgent }));
    await Promise.all(calls);
    router.refresh();
  };
  const logout = async () => { await fetch("/api/logout", { method: "POST" }); router.push("/login"); router.refresh(); };

  const bar = (pct: number, color: string) => (
    <div style={{ width: "100%", height: 8, background: "#f1f5f9", borderRadius: 999, overflow: "hidden" }}>
      <div style={{ width: `${pct}%`, height: "100%", background: color, borderRadius: 999, transition: "width .5s" }} />
    </div>
  );

  return (
    <div style={{ minHeight: "100vh", background: "#f8fafc", fontFamily: 'system-ui,-apple-system,"PingFang SC",sans-serif', color: "#1e293b" }}>
      <style>{`
        .ab-dosteps { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; margin-top: 10px; }
        @media (max-width: 600px) { .ab-dosteps { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
        .ab-cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 24px; align-items: start; }
        @media (max-width: 1100px) { .ab-cols { grid-template-columns: minmax(0, 1fr); } }
        @media (max-width: 600px) {
          .ab-head { padding: 0 12px !important; }
          .ab-brand { font-size: 11px !important; letter-spacing: .06em !important; }
          .ab-head-right { gap: 10px !important; font-size: 13px !important; }
          .ab-email { display: none !important; }
          .ab-main { padding: 16px 12px !important; }
          .ab-tname { min-width: 100% !important; flex-basis: 100% !important; }
        }
      `}</style>
      <header style={{ background: "#0f172a", color: "#f1f5f9", position: "sticky", top: 0, zIndex: 10 }}>
        <div className="ab-head" style={{ maxWidth: selected && !selected.hide_do ? 1360 : 960, margin: "0 auto", padding: "0 24px", height: 56, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span className="ab-brand" style={{ color: "#fbbf24", fontFamily: "ui-monospace,monospace", letterSpacing: ".16em", fontSize: 13, whiteSpace: "nowrap" }}>● ADMIN.GNGNT.COM</span>
          <div className="ab-head-right" style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 14 }}>
            <NotifyBell meId={meId} />
            <span style={{ fontSize: 12, padding: "2px 8px", borderRadius: 999, border: "1px solid #334155", color: "#fbbf24", whiteSpace: "nowrap", flex: "none" }}>{isAdmin ? "管理员" : "经理"}</span>
            <a href="/clock" style={{ color: "#cbd5e1", textDecoration: "none", whiteSpace: "nowrap", flex: "none" }}>打卡</a>
            {!isAdmin && <a href="/employee" style={{ color: "#cbd5e1", textDecoration: "none", whiteSpace: "nowrap", flex: "none" }}>我的任务</a>}
            <span className="ab-email" style={{ color: "#cbd5e1", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 200 }}>{adminEmail}</span>
            <button onClick={logout} style={{ background: "none", border: "none", color: "#cbd5e1", cursor: "pointer", fontSize: 14, whiteSpace: "nowrap", flex: "none" }}>退出</button>
          </div>
        </div>
      </header>

      <main className="ab-main" style={{ maxWidth: selected && !selected.hide_do ? 1360 : 960, margin: "0 auto", padding: 24 }}>
        {selected ? (
          <Detail emp={selected} tasks={tasksOf(selected.id)} onBack={() => setSelectedId(null)}
            onCycle={doCycle} onSetState={doSetState} onReorder={doReorder} onSetPriority={doSetPriority} notesByTask={notesByTask} onAddNote={doAddNote} onDeleteNote={doDeleteNote} meId={meId} onSetStart={doSetStart} onDelete={(t: Task) => setConfirmDelete(t)} onEdit={(t: Task) => setEditTask(t)} isAdmin={isAdmin} onManageAccount={(e: Employee) => setCredsFor(e)} canRemove={isAdmin && !selected.is_admin && selected.id !== meId} onRemove={() => setRemoveEmp(selected)}
            onAssignHere={() => { setAssignFor(selected.id); setAssignOpen(true); }} onSubtask={(t: Task) => setSubFor(t)} onDedupe={doDedupe} allTasks={tasks} bar={bar}
            onJump={jumpToTask} focusId={focusTaskId} onFocused={() => setFocusTaskId(null)}
            doOrders={doOrders} doFiles={doFiles} employees={employees} stepsByOrder={stepsByOrder} onToggleStep={doToggleStep} onAssignStep={doAssignStep} />
        ) : (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginBottom: 20 }}>
              <div>
                <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>每日工作</h2>
                <p style={{ fontSize: 14, color: "#64748b", marginTop: 2 }}>数据实时来自数据库</p>
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {isAdmin && <button onClick={() => setStaffOpen(true)} style={btnGhost}>设置员工</button>}
                {isAdmin && <button onClick={() => setAddOpen(true)} style={btnGhost}>+ 添加员工</button>}
                <a href="/admin/do" style={{ ...btnGhost, textDecoration: "none", display: "inline-block" }}>DO 流程</a>
                {isAdmin && <a href="https://soxiba.com/admin/visa" target="_blank" rel="noreferrer" style={{ ...btnGhost, textDecoration: "none", display: "inline-block" }}>签证</a>}
                {isAdmin && <a href="/admin/logins" style={{ ...btnGhost, textDecoration: "none", display: "inline-block" }}>登录记录</a>}
                <button onClick={() => { setAssignFor(undefined); setAssignOpen(true); }} style={btnPrimary}>+ 分配任务</button>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 12, marginBottom: 24 }}>
              {[["员工总数", employees.length, "#475569", "#f1f5f9"], ["已完成", overview.completed, "#059669", "#ecfdf5"], ["进行中", overview.ontrack, "#d97706", "#fffbeb"], ["落后/未打卡", overview.behind + overview.absent, "#e11d48", "#fff1f2"]].map(([l, v, c, b], i) => (
                <div key={i} style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 16 }}>
                  <div style={{ fontSize: 22, fontWeight: 700, color: c as string }}>{v as number}</div>
                  <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>{l as string}</div>
                </div>
              ))}
            </div>

            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索姓名、岗位或部门…"
              style={{ width: "100%", padding: "11px 12px", border: "1px solid #e2e8f0", borderRadius: 8, marginBottom: 16, boxSizing: "border-box", outline: "none" }} />

            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {filtered.map((emp) => {
                const t = tasksOf(emp.id); const s = stats(t); const m = META[statusOf(emp, t)];
                const pending = t.filter((x) => x.state !== "done").sort(byTodayFirst);
                return (
                  <button key={emp.id} onClick={() => setSelectedId(emp.id)} style={{ ...rowStyle, alignItems: "stretch", flexDirection: "column", gap: 10 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 16, width: "100%" }}>
                      <div style={avatar}>{emp.name.slice(-2)}</div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontWeight: 600 }}>{emp.name}</span>
                          <span style={{ fontSize: 12, color: "#94a3b8" }}>{emp.role}</span>
                        </div>
                        <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 12 }}>
                          <div style={{ flex: 1 }}>{bar(s.pct, m.bar)}</div>
                          <span style={{ fontSize: 13, color: "#64748b", width: 56, textAlign: "right" }}>{s.done}/{s.total} 项</span>
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                        <span style={{ fontSize: 18, fontWeight: 700, width: 48, textAlign: "right" }}>{s.pct}%</span>
                        <span style={{ ...pill, color: m.color, background: m.bg, borderColor: m.bg }}>{m.label}</span>
                      </div>
                    </div>
                    {pending.length > 0 && (() => {
                      const todayN = pending.filter(isToday).length;
                      const doingN = pending.filter((x) => x.state === "doing").length;
                      return (
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13, color: "#475569", paddingLeft: 60 }}>
                          <span>未完成任务 <b style={{ color: "#0f172a" }}>{pending.length}</b> 项</span>
                          {todayN > 0 && <span style={{ fontSize: 12, padding: "1px 8px", borderRadius: 999, color: "#c2410c", background: "#fff7ed" }}>今天 {todayN}</span>}
                          {doingN > 0 && <span style={{ fontSize: 12, padding: "1px 8px", borderRadius: 999, color: TASK_TONE.doing.color, background: TASK_TONE.doing.bg }}>进行中 {doingN}</span>}
                          <span style={{ marginLeft: "auto", fontSize: 12, color: "#94a3b8" }}>点击查看 ›</span>
                        </div>
                      );
                    })()}
                    {t.length > 0 && pending.length === 0 && (
                      <div style={{ fontSize: 12, color: "#059669", paddingLeft: 60 }}>✓ 今日任务已全部完成</div>
                    )}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </main>

      {assignOpen && <AssignModal employees={employees} tasks={tasks} defaultId={assignFor} busy={busy} canPrivate={isAdmin} onClose={() => setAssignOpen(false)} onAssign={doAssign} />}
      {subFor && <SubtaskModal task={subFor} employees={employees} busy={busy} onClose={() => setSubFor(null)} onConfirm={doSubtask} />}
      {confirmDelete && (
        <div style={overlay} onClick={() => setConfirmDelete(null)}>
          <div style={modal} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>确认删除</h3>
            <p style={{ fontSize: 14, color: "#64748b", margin: "10px 0 4px" }}>确定删除这条任务吗？（子任务会一起删除）此操作不可撤销。</p>
            <p style={{ fontSize: 15, fontWeight: 600, margin: "0 0 20px" }}>{confirmDelete.name}</p>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button onClick={() => setConfirmDelete(null)} style={btnGhost}>取消</button>
              <button onClick={() => doDelete(confirmDelete)} style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 8, padding: "9px 16px", fontSize: 14, fontWeight: 500, cursor: "pointer" }}>删除</button>
            </div>
          </div>
        </div>
      )}
      {toast && (
        <div style={{ position: "fixed", left: "50%", top: 72, transform: "translateX(-50%)", background: "#0f172a", color: "#fff", padding: "12px 22px", borderRadius: 999, fontSize: 15, fontWeight: 600, zIndex: 100, boxShadow: "0 10px 30px rgba(15,23,42,.35)", display: "flex", alignItems: "center", gap: 8 }}>✓ {toast}</div>
      )}
      {staffOpen && (
        <StaffModal employees={employees} meId={meId} countOf={(id: string) => tasksOf(id).length}
          onClose={() => setStaffOpen(false)} onAdd={() => setAddOpen(true)}
          onAccount={(e: Employee) => setCredsFor(e)} onRemove={(e: Employee) => setRemoveEmp(e)} />
      )}
      {credsFor && <CredentialsModal emp={credsFor} busy={busy} onClose={() => setCredsFor(null)} onSave={doSetCredentials} />}
      {addOpen && <AddEmployeeModal onClose={() => setAddOpen(false)} onSave={doAddEmployee} />}
      {removeEmp && (
        <div style={overlay} onClick={() => !busy && setRemoveEmp(null)}>
          <div style={modal} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>删除员工</h3>
            <p style={{ fontSize: 15, fontWeight: 600, margin: "12px 0 8px" }}>{removeEmp.name}{removeEmp.email ? ` · ${removeEmp.email}` : ""}</p>
            <p style={{ fontSize: 14, color: "#64748b", margin: "0 0 20px", lineHeight: 1.6 }}>
              将同时删除 TA 名下的 <b style={{ color: "#dc2626" }}>{tasksOf(removeEmp.id).length}</b> 条任务和登录账号，TA 将无法再登录。此操作不可撤销。
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button disabled={busy} onClick={() => setRemoveEmp(null)} style={btnGhost}>取消</button>
              <button disabled={busy} onClick={() => doDeleteEmployee(removeEmp)} style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 8, padding: "9px 16px", fontSize: 14, fontWeight: 500, cursor: "pointer", opacity: busy ? 0.5 : 1 }}>{busy ? "删除中…" : "确认删除"}</button>
            </div>
          </div>
        </div>
      )}
      {editTask && <EditTaskModal task={editTask} employees={employees} onClose={() => setEditTask(null)} onSave={doEditTask} />}
    </div>
  );
}

function Detail({ emp, tasks, doOrders = [], doFiles = [], employees = [], stepsByOrder = {}, onToggleStep, onAssignStep, onBack, onCycle, onSetState, onReorder, onSetPriority, notesByTask, onAddNote, onDeleteNote, meId, onSetStart, onDelete, onEdit, onAssignHere, onSubtask, onDedupe, allTasks = [], bar, isAdmin, onJump, focusId = null, onFocused, onManageAccount, canRemove, onRemove }: any) {
  const s = stats(tasks); const m = META[statusOf(emp, tasks)];
  const sorted = [...tasks].sort((a, b) => {
    // 已完成的排到最后（按原规则）
    const ad = a.state === "done" ? 1 : 0, bd = b.state === "done" ? 1 : 0;
    if (ad !== bd) return ad - bd;
    if (ad === 1) return byTodayFirst(a, b);
    // 未完成：明天及以后的排到下面，按日期先后
    const ak = sortBucket(a), bk = sortBucket(b);
    if (ak !== bk) return ak < bk ? -1 : 1;
    // 同一组内：手动排过的按 sort_order；还没排过的（新任务）在最上面，按原规则
    const ao = a.sort_order ?? null, bo = b.sort_order ?? null;
    if (ao === null && bo === null) return byTodayFirst(a, b);
    if (ao === null) return -1;
    if (bo === null) return 1;
    return ao !== bo ? ao - bo : byTodayFirst(a, b);
  });
  const [editingNote, setEditingNote] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ id: string; msg: string } | null>(null);
  const cycleOrder: TaskState[] = ["todo", "doing", "done"];
  const [confirmDone, setConfirmDone] = useState<Task | null>(null);
  const runCycle = (t: Task) => {
    const msg = t.state === "done" ? "已复制" : "→ " + TASK_LABEL[cycleOrder[(cycleOrder.indexOf(t.state) + 1) % 3]];
    setFlash({ id: t.id, msg });
    setTimeout(() => setFlash((f) => (f && f.id === t.id ? null : f)), 1500);
    onCycle(t);
  };
  // 「完成」按钮：不管待开始还是进行中，确认后直接标为已完成
  const finishTask = (t: Task) => {
    setFlash({ id: t.id, msg: "→ " + TASK_LABEL.done });
    setTimeout(() => setFlash((f) => (f && f.id === t.id ? null : f)), 1500);
    onSetState(t, "done");
  };
  const clickStatus = (t: Task) => {
    // 进行中 → 已完成 需二次确认，防误点
    if (t.state === "doing") { setConfirmDone(t); return; }
    runCycle(t);
  };
  const [editingStart, setEditingStart] = useState<string | null>(null);
  const [startDraft, setStartDraft] = useState("");
  const [recurDraft, setRecurDraft] = useState<Recur | "">("");
  const toLocalInput = (iso?: string | null) => {
    if (!iso) return "";
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const openStart = (t: Task) => { setEditingStart(t.id); setStartDraft(toLocalInput(t.start_at)); setRecurDraft(t.recur ?? ""); };
  const saveStart = (t: Task, override?: string | null) => {
    // 选了重复但没选日期 → 从今天开始
    const day = startDraft || (recurDraft ? dayKey(new Date()) : "");
    const iso = override !== undefined ? override : (day ? new Date(`${day}T00:00`).toISOString() : null);
    setEditingStart(null); onSetStart(t.id, iso, iso ? (recurDraft || null) : null);
  };
  const taskName: Record<string, string> = useMemo(() => Object.fromEntries(allTasks.map((x: Task) => [x.id, x.name])), [allTasks]);
  const empName: Record<string, string> = useMemo(() => Object.fromEntries(employees.map((e: Employee) => [e.id, e.name])), [employees]);
  // —— 检索：按任务名、跟进内容、子任务名/负责人、所属主任务名匹配，空格分隔多个关键词（全部命中）——
  const [search, setSearch] = useState("");
  useEffect(() => { setSearch(""); }, [emp.id]);
  const terms = normName(search).split(" ").filter(Boolean);
  const matches = (t: Task) => {
    if (terms.length === 0) return true;
    const hay = normName([
      t.name,
      ...(notesByTask[t.id] ?? []).map((n: TaskNote) => n.body),
      ...allTasks.filter((x: Task) => x.parent_id === t.id).map((x: Task) => `${x.name} ${empName[x.assignee_id] ?? ""}`),
      t.parent_id ? taskName[t.parent_id] ?? "" : "",
    ].join(" "));
    return terms.every((w) => hay.includes(w));
  };
  const shown = sorted.filter(matches);
  const activeTasks = shown.filter((t: Task) => t.state !== "done");
  const doneTasks = shown.filter((t: Task) => t.state === "done");
  const [doneOpen, setDoneOpen] = useState(false);
  useEffect(() => { if (search.trim()) setDoneOpen(true); }, [search]); // 检索时自动展开「已完成」
  const doneExpanded = doneOpen;
  // —— 去重 ——
  const dup = useMemo(() => findDuplicates(tasks, allTasks, notesByTask), [tasks, allTasks, notesByTask]);
  const [dupOnly, setDupOnly] = useState(false);
  const [confirmDedupe, setConfirmDedupe] = useState(false);
  useEffect(() => { if (dup.groupCount === 0) setDupOnly(false); }, [dup.groupCount]);
  // —— 跳转定位：清掉检索/筛选，已完成的自动展开，滚动到那条任务并闪烁高亮 ——
  const [hiId, setHiId] = useState<string | null>(null);
  useEffect(() => {
    if (!focusId) return;
    const target = tasks.find((x: Task) => x.id === focusId);
    if (!target) { onFocused?.(); return; }
    setSearch(""); setDupOnly(false);
    if (target.state === "done") setDoneOpen(true);
    const timer = setTimeout(() => {
      const el = document.querySelector(`[data-row="${focusId}"]`) as HTMLElement | null;
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        setHiId(focusId);
        setTimeout(() => setHiId((h) => (h === focusId ? null : h)), 2200);
      }
      onFocused?.();
    }, 120);
    return () => clearTimeout(timer);
  }, [focusId, emp.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const activeShown = dupOnly ? activeTasks.filter((t: Task) => dup.dupIds.has(t.id)).sort((a: Task, b: Task) => normName(a.name).localeCompare(normName(b.name))) : activeTasks;
  // —— 手动排序：拖动 ⋮⋮ 或点 ↑ ↓（检索中 / 只看重复时不能排序）——
  const canReorder = terms.length === 0 && !dupOnly;
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const moveTo = (id: string, toIndex: number) => {
    const ids = activeTasks.map((x: Task) => x.id);
    const from = ids.indexOf(id);
    if (from < 0 || toIndex < 0 || toIndex >= ids.length || from === toIndex) return;
    ids.splice(from, 1);
    ids.splice(toIndex, 0, id);
    onReorder(ids);
  };
  const dropOn = (targetId: string) => {
    const id = dragId;
    setDragId(null); setOverId(null);
    if (!id || id === targetId) return;
    const dragged = activeTasks.find((x: Task) => x.id === id), target = activeTasks.find((x: Task) => x.id === targetId);
    if (!dragged || !target || sortBucket(dragged) !== sortBucket(target)) return; // 只能在同一天的组内排
    moveTo(id, activeTasks.findIndex((x: Task) => x.id === targetId));
  };
  const renderRow = (t: Task) => {
    const editing = editingNote === t.id;
    const activeIdx = t.state !== "done" ? activeTasks.findIndex((x: Task) => x.id === t.id) : -1;
    const sortable = canReorder && activeIdx >= 0;
    const dragTask = dragId ? activeTasks.find((x: Task) => x.id === dragId) : null;
    const dropTarget = sortable && !!dragTask && overId === t.id && dragId !== t.id && sortBucket(dragTask) === sortBucket(t);
    // ↑ ↓ 只在同一组内移动（今天的不会被移到明天的后面）
    const upOff = activeIdx <= 0 || sortBucket(activeTasks[activeIdx - 1]) !== sortBucket(t);
    const downOff = activeIdx < 0 || activeIdx >= activeTasks.length - 1 || sortBucket(activeTasks[activeIdx + 1]) !== sortBucket(t);
    // ↓ 直接移到同一组（今天）的最后
    let groupLast = activeIdx;
    while (groupLast >= 0 && groupLast + 1 < activeTasks.length && sortBucket(activeTasks[groupLast + 1]) === sortBucket(t)) groupLast++;
    const tNotes: TaskNote[] = notesByTask[t.id] ?? [];
    const today = isToday(t);
    const children: Task[] = allTasks.filter((x: Task) => x.parent_id === t.id);
    return (
      <div key={t.id} data-row={t.id}
        onDragOver={sortable && dragId ? (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (overId !== t.id) setOverId(t.id); } : undefined}
        onDrop={sortable && dragId ? (e) => { e.preventDefault(); dropOn(t.id); } : undefined}
        style={{
          ...(today
            ? { background: "#fffbeb", border: "2px solid #f59e0b", borderLeft: "6px solid #f59e0b", borderRadius: 8, overflow: "hidden", boxShadow: "0 4px 14px rgba(245,158,11,.25)" }
            : { background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8, overflow: "hidden" }),
          ...(dragId === t.id ? { opacity: 0.4 } : {}),
          ...(dropTarget ? { outline: "2px dashed #2563eb", outlineOffset: 2 } : {}),
          ...(hiId === t.id ? { outline: "3px solid #2563eb", outlineOffset: 2, boxShadow: "0 0 0 6px rgba(37,99,235,.18)", transition: "box-shadow .3s" } : {}),
        }}>
        <div className="ab-trow" style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px 6px", flexWrap: "wrap" }}>
          <StartBadge t={t} />
          <button onClick={() => (editingStart === t.id ? setEditingStart(null) : openStart(t))} style={{ fontSize: 13, padding: "3px 10px", borderRadius: 6, cursor: "pointer", border: `1px solid ${t.start_at ? "#0369a1" : "#cbd5e1"}`, background: t.start_at ? "#0369a1" : "#fff", color: t.start_at ? "#fff" : "#475569", flex: "none" }}>日期</button>
          <button onClick={() => onSetPriority(t, !t.important, t.urgent)} style={chipStyle(t.important, "#1d4ed8")}>重要</button>
          <button onClick={() => onSetPriority(t, t.important, !t.urgent)} style={chipStyle(t.urgent, "#be123c")}>紧急</button>
          <PrivateBadge t={t} />
          {dup.dupIds.has(t.id) && <span style={{ fontSize: 11, padding: "1px 7px", borderRadius: 999, color: "#c2410c", background: "#fff7ed", border: "1px solid #fed7aa", whiteSpace: "nowrap", flex: "none" }}>⚠ 重复</span>}
          {sortable && (
            <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 4, flex: "none" }}>
              <button onClick={() => moveTo(t.id, activeIdx - 1)} disabled={upOff} title="上移" style={sortBtn(upOff)}>↑</button>
              <button onClick={() => moveTo(t.id, groupLast)} disabled={downOff} title="移到今天最后" style={sortBtn(downOff)}>↓</button>
              <span draggable title="拖动排序"
                onDragStart={(e) => {
                  setDragId(t.id);
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", t.id);
                  const row = (e.currentTarget as HTMLElement).closest("[data-row]") as HTMLElement | null;
                  if (row) e.dataTransfer.setDragImage(row, 24, 20);
                }}
                onDragEnd={() => { setDragId(null); setOverId(null); }}
                style={{ cursor: "grab", userSelect: "none", fontSize: 16, lineHeight: "24px", color: "#94a3b8", padding: "0 6px", letterSpacing: -3 }}>⋮⋮</span>
            </span>
          )}
        </div>
        {/* 第二行：任务标题（整行宽度） */}
        <div className="ab-tname" style={{ padding: "0 16px 8px", fontSize: 15, lineHeight: 1.4, wordBreak: "break-word", textDecoration: t.state === "done" ? "line-through" : "none", color: t.state === "done" ? "#94a3b8" : today ? "#0f172a" : "#334155", fontWeight: today ? 700 : 400 }}>{t.name}</div>
        {/* 第三行：操作按钮 */}
        <div className="ab-tacts" style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 16px 12px", flexWrap: "wrap" }}>
          <button onClick={() => setEditingNote(editing ? null : t.id)} style={tNotes.length ? { ...actBtn("#fff", "#0f172a"), background: "#0f172a" } : actBtn()}>{tNotes.length ? "跟进 ●" : "跟进"}</button>
          <button onClick={() => onEdit(t)} style={actBtn()}>编辑</button>
          <button onClick={() => onSubtask(t)} style={actBtn("#2563eb", "#bfdbfe")}>子任务</button>
          <button onClick={() => onDelete(t)} style={actBtn("#dc2626", "#fecaca")}>删除</button>
          <button onClick={() => clickStatus(t)} style={{ background: TASK_TONE[t.state].bg, color: TASK_TONE[t.state].color, border: "none", borderRadius: 6, padding: "4px 8px", cursor: "pointer", fontSize: 12, width: 60, flex: "none" }}>{TASK_LABEL[t.state]}</button>
          {t.state !== "done" && <button onClick={() => setConfirmDone(t)} style={actBtn("#047857", "#a7f3d0")}>完成</button>}
          {flash && flash.id === t.id && <span style={{ fontSize: 12, fontWeight: 600, color: "#047857", background: "#ecfdf5", border: "1px solid #a7f3d0", borderRadius: 999, padding: "2px 10px", whiteSpace: "nowrap", flex: "none" }}>✓ {flash.msg}</span>}
        </div>
        {(t.parent_id || children.length > 0) && (
          <div style={{ padding: "0 16px 10px", display: "flex", flexDirection: "column", gap: 4 }}>
            {t.parent_id && (
              taskName[t.parent_id] && onJump
                ? <button onClick={() => { const p = allTasks.find((x: Task) => x.id === t.parent_id); if (p) onJump(p); }} title="跳到主任务" style={{ alignSelf: "flex-start", fontSize: 12, color: "#64748b", background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left", textDecoration: "underline dotted", textUnderlineOffset: 3 }}>↳ 属于「{taskName[t.parent_id]}」</button>
                : <div style={{ fontSize: 12, color: "#94a3b8" }}>↳ {taskName[t.parent_id] ? `属于「${taskName[t.parent_id]}」` : "子任务"}</div>
            )}
            {children.map((c: Task) => (
              <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, flexWrap: "wrap" }}>
                <span style={{ color: "#94a3b8" }}>↳</span>
                <span onClick={() => onJump?.(c)} title={`跳到 ${empName[c.assignee_id] ?? ""} 的这条子任务`} style={{ cursor: "pointer", color: c.state === "done" ? "#94a3b8" : "#334155", textDecoration: c.state === "done" ? "line-through" : "underline dotted", textUnderlineOffset: 3, wordBreak: "break-word" }}>{c.name}</span>
                <span onClick={() => onJump?.(c)} style={{ cursor: "pointer", fontSize: 12, color: "#2563eb", background: "#eff6ff", borderRadius: 999, padding: "1px 8px", whiteSpace: "nowrap" }}>{empName[c.assignee_id] ?? "?"} →</span>
                <span style={{ fontSize: 11, padding: "1px 7px", borderRadius: 999, whiteSpace: "nowrap", color: TASK_TONE[c.state].color, background: TASK_TONE[c.state].bg }}>{TASK_LABEL[c.state]}</span>
                {c.state === "todo" && <button onClick={() => onSetState(c, "doing")} style={{ fontSize: 11, padding: "1px 9px", borderRadius: 999, cursor: "pointer", whiteSpace: "nowrap", border: "1px solid #bfdbfe", background: "#fff", color: "#2563eb" }}>开始</button>}
                {c.state === "doing" && <button onClick={() => onSetState(c, "done")} style={{ fontSize: 11, padding: "1px 9px", borderRadius: 999, cursor: "pointer", whiteSpace: "nowrap", border: "1px solid #a7f3d0", background: "#fff", color: "#047857" }}>完成</button>}
              </div>
            ))}
          </div>
        )}
        <NoteThread
          notes={tNotes}
          editing={editing}
          onCloseEditor={() => setEditingNote(null)}
          onAdd={(body) => onAddNote(t.id, body)}
          onDelete={onDeleteNote}
          canDelete={(n) => isAdmin || (!!meId && n.author_id === meId)}
          labels={NOTE_LABELS}
        />
        {editingStart === t.id && (
          <div style={{ padding: "0 16px 14px 88px", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: 12, color: "#64748b" }}>开始日期</span>
            <input type="date" value={startDraft} onChange={(e) => setStartDraft(e.target.value)} style={{ padding: "6px 8px", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 13, outline: "none" }} />
            <span style={{ fontSize: 12, color: "#64748b" }}>重复</span>
            <select value={recurDraft} onChange={(e) => setRecurDraft(e.target.value as Recur | "")} style={{ padding: "6px 8px", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 13, outline: "none", background: "#fff" }}>
              {RECUR_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
            </select>
            <button onClick={() => saveStart(t)} style={{ background: "#0f172a", color: "#fff", border: "none", borderRadius: 6, padding: "6px 14px", fontSize: 13, cursor: "pointer" }}>保存</button>
            <button onClick={() => saveStart(t, null)} style={{ background: "#fff", color: "#334155", border: "1px solid #cbd5e1", borderRadius: 6, padding: "6px 12px", fontSize: 13, cursor: "pointer" }}>清除</button>
            <button onClick={() => setEditingStart(null)} style={{ background: "#fff", color: "#334155", border: "1px solid #cbd5e1", borderRadius: 6, padding: "6px 12px", fontSize: 13, cursor: "pointer" }}>取消</button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      <button onClick={onBack} style={{ background: "none", border: "none", color: "#64748b", cursor: "pointer", marginBottom: 16 }}>← 返回列表</button>
      <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 24, display: "flex", gap: 16, alignItems: "flex-start" }}>
        <div style={{ ...avatar, width: 56, height: 56, fontSize: 18 }}>{emp.name.slice(-2)}</div>
        <div style={{ flex: 1 }}>
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <h3 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>{emp.name}</h3>
            <span style={{ ...pill, color: m.color, background: m.bg, borderColor: m.bg }}>{m.label}</span>
            {isAdmin && !emp.is_admin && (
              <button onClick={() => onManageAccount(emp)} style={{ fontSize: 13, padding: "4px 12px", borderRadius: 999, border: "1px solid #cbd5e1", background: "#fff", color: "#475569", cursor: "pointer" }}>
                {emp.user_id ? "账号设置" : "开通登录"}
              </button>
            )}
            {canRemove && (
              <button onClick={onRemove} style={{ fontSize: 13, padding: "4px 12px", borderRadius: 999, border: "1px solid #fecaca", background: "#fff", color: "#dc2626", cursor: "pointer" }}>
                删除员工
              </button>
            )}
          </div>
          <p style={{ fontSize: 14, color: "#64748b", marginTop: 6 }}>{[emp.dept, emp.role, emp.username ? `@${emp.username}` : emp.email].filter(Boolean).join(" · ")}</p>
          <div style={{ marginTop: 16 }}>{bar(s.pct, m.bar)}</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 30, fontWeight: 700 }}>{s.pct}%</div>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>完成 {s.done}/{s.total}</div>
        </div>
      </div>
      {isAdmin && emp.id === meId && <VisaCard />}
      {isAdmin && <AttendanceCard emp={emp} />}
      <div className={emp.hide_do ? undefined : "ab-cols"} style={{ marginTop: 24 }}>
      <section style={{ minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "0 0 12px" }}>
        <h4 style={{ fontSize: 14, fontWeight: 600, color: "#475569", margin: 0 }}>每日任务</h4>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button onClick={onAssignHere} style={btnPrimary}>+ 给 {emp.name} 派任务</button>
        </div>
      </div>
      <p style={{ fontSize: 12, color: "#94a3b8", margin: "0 0 12px" }}>拖动右侧 ⋮⋮ 或点 ↑ ↓ 调整顺序（↓ 直接移到当天最后；新任务出现在最上面；明天及以后的自动排到下面，到那天自动回到上面）· 今天的任务以橙色突出 · 点状态字切换进度（已完成再点复制新任务）· 点「日期」可设每天/每周/每月/每2个月/每3个月/每年重复，完成后自动生成下一次 · 点「重要」「紧急」调优先级</p>
      {sorted.length > 0 && (
        <div style={{ position: "relative", marginBottom: 12 }}>
          <input value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setSearch(""); }}
            placeholder="检索任务：任务名、跟进内容、子任务…（空格分隔多个关键词）"
            style={{ width: "100%", padding: "10px 34px 10px 12px", border: `1px solid ${search ? "#0f172a" : "#e2e8f0"}`, borderRadius: 8, boxSizing: "border-box", outline: "none", fontSize: 14, background: "#fff" }} />
          {search && <button onClick={() => setSearch("")} aria-label="清除" style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", width: 24, height: 24, border: "none", borderRadius: 999, background: "#f1f5f9", color: "#64748b", cursor: "pointer", fontSize: 14, lineHeight: "24px", padding: 0 }}>×</button>}
        </div>
      )}
      {terms.length > 0 && (
        <div style={{ fontSize: 12, color: "#64748b", margin: "-4px 0 12px" }}>
          找到 <b style={{ color: "#0f172a" }}>{shown.length}</b> 条（未完成 {activeTasks.length} · 已完成 {doneTasks.length}）
        </div>
      )}
      {dup.groupCount > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 12, padding: "10px 12px", background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: 8, fontSize: 13, color: "#9a3412" }}>
          <span>⚠ 发现 <b>{dup.groupCount}</b> 组重复的未完成任务（共 {dup.dupIds.size} 条）</span>
          <span style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button onClick={() => setDupOnly((v) => !v)} style={dupOnly ? { ...actBtn("#fff", "#c2410c"), background: "#9a3412" } : actBtn("#c2410c", "#fdba74")}>{dupOnly ? "显示全部" : "只看重复"}</button>
            {dup.removable.length > 0 && <button onClick={() => setConfirmDedupe(true)} style={{ ...actBtn("#fff", "#c2410c"), background: "#c2410c" }}>一键去重（删 {dup.removable.length} 条）</button>}
          </span>
        </div>
      )}
      {sorted.length === 0 ? <div style={{ textAlign: "center", color: "#94a3b8", padding: 32, background: "#fff", border: "1px dashed #e2e8f0", borderRadius: 8 }}>还没有任务</div>
        : terms.length > 0 && shown.length === 0 ? <div style={{ textAlign: "center", color: "#94a3b8", padding: 32, background: "#fff", border: "1px dashed #e2e8f0", borderRadius: 8 }}>没有找到包含「{search.trim()}」的任务</div> : (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {activeShown.length === 0
              ? <div style={{ textAlign: "center", color: "#94a3b8", padding: 24, background: "#fff", border: "1px dashed #e2e8f0", borderRadius: 8 }}>{terms.length > 0 ? "没有匹配的未完成任务" : "没有未完成的任务"}</div>
              : activeShown.map(renderRow)}
          </div>
          {doneTasks.length > 0 && !dupOnly && (
            <div style={{ marginTop: 20, background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, overflow: "hidden" }}>
              <button onClick={() => setDoneOpen((v) => !v)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "12px 16px", background: "none", border: "none", cursor: "pointer", textAlign: "left" }}>
                <span style={{ fontSize: 12, color: "#64748b", width: 12, display: "inline-block", transform: doneExpanded ? "rotate(90deg)" : "none", transition: "transform .15s" }}>▶</span>
                <span style={{ fontSize: 14, fontWeight: 600, color: "#047857" }}>已完成</span>
                <span style={{ fontSize: 12, fontWeight: 600, color: "#047857", background: "#ecfdf5", border: "1px solid #a7f3d0", borderRadius: 999, padding: "1px 8px" }}>{doneTasks.length}</span>
                <span style={{ marginLeft: "auto", fontSize: 12, color: "#94a3b8" }}>{doneExpanded ? "收起" : "展开"}</span>
              </button>
              {doneExpanded && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "0 12px 12px" }}>
                  {doneTasks.map(renderRow)}
                </div>
              )}
            </div>
          )}
        </>
      )}
      </section>
      {!emp.hide_do && <DoColumn emp={emp} orders={doOrders} files={doFiles} employees={employees} stepsByOrder={stepsByOrder} onToggle={onToggleStep} onAssign={onAssignStep} />}
      </div>

      {confirmDedupe && (
        <div style={overlay} onClick={() => setConfirmDedupe(false)}>
          <div style={modal} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>一键去重</h3>
            <p style={{ fontSize: 14, color: "#64748b", margin: "10px 0 8px", lineHeight: 1.6 }}>同名的未完成任务每组保留一条（优先保留进行中、有跟进、有子任务的），以下 <b style={{ color: "#dc2626" }}>{dup.removable.length}</b> 条将被删除，不可撤销：</p>
            <ol style={{ margin: "0 0 12px", paddingLeft: 20, maxHeight: 200, overflowY: "auto", fontSize: 14, color: "#334155", lineHeight: 1.7 }}>
              {dup.removable.map((t: Task) => <li key={t.id} style={{ wordBreak: "break-word" }}>{t.name} <span style={{ fontSize: 11, color: TASK_TONE[t.state].color }}>（{TASK_LABEL[t.state]}）</span></li>)}
            </ol>
            {dup.kept.length > 0 && <p style={{ fontSize: 12, color: "#9a3412", background: "#fff7ed", borderRadius: 6, padding: "6px 10px", margin: "0 0 12px" }}>另有 {dup.kept.length} 条重复任务带有跟进记录或子任务，不会自动删除，请手动处理（已标「⚠ 重复」）。</p>}
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 8 }}>
              <button onClick={() => setConfirmDedupe(false)} style={btnGhost}>取消</button>
              <button onClick={() => { setConfirmDedupe(false); onDedupe(dup.removable); }} style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 8, padding: "9px 16px", fontSize: 14, fontWeight: 500, cursor: "pointer" }}>确认删除 {dup.removable.length} 条</button>
            </div>
          </div>
        </div>
      )}
      {confirmDone && (
        <div style={overlay} onClick={() => setConfirmDone(null)}>
          <div style={modal} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>确认完成</h3>
            <p style={{ fontSize: 14, color: "#64748b", margin: "10px 0 4px" }}>确定把这条任务标记为「已完成」吗？</p>
            <p style={{ fontSize: 15, fontWeight: 600, margin: "0 0 20px", wordBreak: "break-word" }}>{confirmDone.name}</p>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button onClick={() => setConfirmDone(null)} style={btnGhost}>取消</button>
              <button onClick={() => { const t = confirmDone; setConfirmDone(null); finishTask(t); }} style={btnPrimary}>确认完成</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// —— DO 栏中英文（跟登录时选的语言一致：localStorage gng_lang）——
type DoLang = "zh" | "en";
function useDoLang(): DoLang {
  const [lang, setLang] = useState<DoLang>("zh");
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("gng_lang"); } catch {}
    if (saved === "zh" || saved === "en") { setLang(saved); return; }
    const l = (navigator.language || "zh").toLowerCase();
    setLang(l.startsWith("zh") ? "zh" : "en");
  }, []);
  return lang;
}
const DO_STEP_EN: Record<string, string> = {
  "DO": "DO", "DO BACK": "DO BACK", "递交发票": "Submit Invoice", "收款": "Payment Received",
  "采购": "Purchase", "入库": "Stock In", "付款": "Payment", "完成": "Done",
};
const doStepName = (name: string, lang: DoLang) => (lang === "en" ? DO_STEP_EN[name] ?? name : name);
// DO 单号里的日期：DO-EL-HAOHU-261125-1 → 261125（2026-11-25），末尾 -1/-2 是当天序号
// 排序键 "261125|0001|创建时间"；单号里没日期就用创建日期
const doSortKey = (o: { title: string; do_no: string | null; created_at: string }) => {
  const src = `${o.do_no ?? ""} ${o.title}`;
  const m = src.match(/(?:^|\D)(\d{2})(\d{2})(\d{2})(?:-(\d+))?(?!\d)/);
  const okDate = m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31;
  const c = new Date(o.created_at);
  const ymd = okDate ? `${m![1]}${m![2]}${m![3]}`
    : `${String(c.getFullYear() % 100).padStart(2, "0")}${String(c.getMonth() + 1).padStart(2, "0")}${String(c.getDate()).padStart(2, "0")}`;
  const seq = okDate && m![4] ? m![4].padStart(4, "0") : "0000";
  return `${ymd}|${seq}|${o.created_at}`;
};
// 新日期在上；同一天序号大的在上
const byDoDate = (a: { title: string; do_no: string | null; created_at: string }, b: { title: string; do_no: string | null; created_at: string }) => doSortKey(b).localeCompare(doSortKey(a));
const DO_T = {
  zh: {
    title: "DO 单", flow: "DO 流程 →", all: "全部", only: (n: string) => `只看 ${n}`,
    hint: "点步骤格子：分配给谁 / 标记完成 · 蓝框是下一步 · 橙色名字是当前员工负责的",
    noActive: "没有进行中的 DO", completed: "已完成", collapse: "收起", expand: "展开",
    invoice: "发票", attachments: "📎 附件", openFail: "打开失败", mergePdf: "⤓ 合并 PDF", merging: "合并中…", mergeTip: "签字 DO + 发票 合成一个 PDF 下载", mergeFail: "合并失败：", addFile: "+ 截图 / PDF", uploading: "上传中…",
    onlyImgPdf: "只能上传图片或 PDF：", tooBig: (mb: number) => `文件超过 ${mb}MB：`, uploadFail: "上传失败：", saveFail: "保存失败：", clickTip: "点击分配 / 标记完成",
    assignTo: (s: string) => `「${s}」分配给谁？`, unassign: "不分配", markDone: "✓ 标记完成", undoDone: "取消完成", close: "关闭",
    undoConfirm: (s: string) => `取消「${s}」这一步？`, opFail: "操作失败", assignFail: "分配失败",
    assigned: (s: string, n: string) => `「${s}」已分配给 ${n}`, unassigned: (s: string) => `「${s}」已取消分配`,
    returnedTag: "已退货", retReason: "退货原因",
    ret: "↩ 退货", undoRet: "撤销退货", retTitle: "↩ 退货", retReasonPh: "例如：客户拒收 / 型号不对 / 货物损坏…",
    retMsg: "确认后这张 DO 直接算完成，收到「已完成」里。", retOk: "确认退货", cancel: "取消", saving: "保存中…",
    retDone: "已标记退货", undoRetConfirm: "撤销退货？这张 DO 会回到进行中（如果步骤没全部完成）。", undoRetDone: "已撤销退货",
  },
  en: {
    title: "DOs", flow: "DO Flow →", all: "All", only: (n: string) => `Only ${n}`,
    hint: "Tap a step: assign it / mark done · Blue box = next step · Orange name = this employee",
    noActive: "No DOs in progress", completed: "Completed", collapse: "Hide", expand: "Show",
    invoice: "Invoice", attachments: "📎 Attachments", openFail: "Could not open file", mergePdf: "⤓ Merge PDF", merging: "Merging…", mergeTip: "Signed DO + invoice as one PDF", mergeFail: "Merge failed: ", addFile: "+ Photo / PDF", uploading: "Uploading…",
    onlyImgPdf: "Only images or PDF allowed: ", tooBig: (mb: number) => `File larger than ${mb}MB: `, uploadFail: "Upload failed: ", saveFail: "Save failed: ", clickTip: "Tap to assign / mark done",
    assignTo: (s: string) => `Assign "${s}" to whom?`, unassign: "Unassign", markDone: "✓ Mark done", undoDone: "Undo done", close: "Close",
    undoConfirm: (s: string) => `Uncheck "${s}"?`, opFail: "Action failed", assignFail: "Assign failed",
    assigned: (s: string, n: string) => `"${s}" assigned to ${n}`, unassigned: (s: string) => `"${s}" unassigned`,
    returnedTag: "Returned", retReason: "Return reason",
    ret: "↩ Return", undoRet: "Undo Return", retTitle: "↩ Return", retReasonPh: "e.g. Customer refused / wrong model / damaged goods…",
    retMsg: "After confirming, this DO counts as completed and moves to Completed.", retOk: "Confirm Return", cancel: "Cancel", saving: "Saving…",
    retDone: "Marked as returned", undoRetConfirm: "Undo return? This DO goes back to in progress (unless all steps are done).", undoRetDone: "Return undone",
  },
};
const doLangNow = (): DoLang => {
  try { const v = localStorage.getItem("gng_lang"); if (v === "zh" || v === "en") return v; } catch {}
  return typeof navigator !== "undefined" && !(navigator.language || "zh").toLowerCase().startsWith("zh") ? "en" : "zh";
};

function DoColumn({ emp, orders: ordersProp, files = [], employees, stepsByOrder, onToggle, onAssign }: { emp: Employee; orders: DoOrder[]; files?: DoFile[]; employees: Employee[]; stepsByOrder: Record<string, DoStep[]>; onToggle: (s: DoStep) => void; onAssign: (s: DoStep, toId: string | null) => void }) {
  const [doneOpen, setDoneOpen] = useState(false);
  const lang = useDoLang(); const t = DO_T[lang];
  const router = useRouter();
  // 退货：先在本地改（立刻显示），服务器刷新回来后以服务器数据为准
  const [retPatch, setRetPatch] = useState<Record<string, Partial<DoOrder>>>({});
  useEffect(() => { setRetPatch({}); }, [ordersProp]);
  const allOrders = useMemo(() => ordersProp.map((o) => (retPatch[o.id] ? { ...o, ...retPatch[o.id] } : o)), [ordersProp, retPatch]);
  const [retForm, setRetForm] = useState<null | { order: DoOrder; reason: string }>(null);
  const [retBusy, setRetBusy] = useState(false);
  const [retToast, setRetToast] = useState("");
  const flash = (m: string) => { setRetToast(m); setTimeout(() => setRetToast(""), 1800); };
  const callReturn = async (body: any) => {
    const res = await fetch("/api/do", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "setReturn", ...body }) });
    const d = await res.json().catch(() => ({} as any));
    return { ok: res.ok, error: d?.error as string | undefined };
  };
  const saveReturn = async () => {
    if (!retForm || !retForm.reason.trim()) return;
    const { order, reason } = retForm;
    setRetBusy(true);
    const r = await callReturn({ order_id: order.id, returned: true, reason: reason.trim() });
    setRetBusy(false);
    if (!r.ok) { alert(r.error || t.opFail); return; }
    setRetPatch((p) => ({ ...p, [order.id]: { returned_at: new Date().toISOString(), return_reason: reason.trim(), returned_by_name: null } }));
    setRetForm(null);
    flash(t.retDone);
    router.refresh();
  };
  const undoReturn = async (o: DoOrder) => {
    if (!confirm(t.undoRetConfirm)) return;
    const r = await callReturn({ order_id: o.id, returned: false });
    if (!r.ok) { alert(r.error || t.opFail); return; }
    setRetPatch((p) => ({ ...p, [o.id]: { returned_at: null, return_reason: null, returned_by_name: null } }));
    flash(t.undoRetDone);
    router.refresh();
  };
  // 点步骤格子 → 弹出「分配给谁」（也可以在弹窗里标记完成）
  const [stepMenu, setStepMenu] = useState<{ step: DoStep; title: string } | null>(null);
  // 管理员 / 经理默认看全部 DO，可切换只看当前员工的
  const [onlyEmp, setOnlyEmp] = useState(false);
  const empName: Record<string, string> = useMemo(() => Object.fromEntries(employees.map((e) => [e.id, e.name])), [employees]);
  // 「只看某员工」：DO 单负责人是 TA，或某一步分配给了 TA
  const isEmpDo = (o: DoOrder) => o.assignee_id === emp.id || (stepsByOrder[o.id] ?? []).some((st) => st.assignee_id === emp.id);
  const empCount = allOrders.filter(isEmpDo).length;
  const orders = onlyEmp ? allOrders.filter(isEmpDo) : allOrders;
  // 附件：私有桶，图片用 1 小时签名链接做缩略图；点击用 10 分钟签名链接打开
  const sb = useMemo(() => createClient(), []);
  // 在这里新上传的附件先放本地，跟父组件传进来的合并（按 id 去重）
  const [added, setAdded] = useState<DoFile[]>([]);
  const allFiles = useMemo(() => { const ids = new Set(files.map((f) => f.id)); return [...files, ...added.filter((f) => !ids.has(f.id))]; }, [files, added]);
  const filesOf = useMemo(() => {
    const m: Record<string, DoFile[]> = {};
    // 没挂到步骤上的（旧附件）还显示在卡片下面
    allFiles.forEach((f) => { if (!f.step_id) (m[f.order_id] ||= []).push(f); });
    return m;
  }, [allFiles]);
  const stepFilesOf = useMemo(() => {
    const m: Record<string, DoFile[]> = {};
    allFiles.forEach((f) => { if (f.step_id) (m[f.step_id] ||= []).push(f); });
    return m;
  }, [allFiles]);
  const [uploading, setUploading] = useState<string | null>(null);
  // 规则跟 DO 流程页一样：图片 / PDF，单个 ≤10MB，能看到这张 DO 的人都能传（数据库权限把关）
  const upload = async (o: DoOrder, list: FileList | null, stepId: string | null = null) => {
    if (!list || !list.length) return;
    const raw = Array.from(list);
    const bad = raw.find((f) => !(f.type.startsWith("image/") || f.type === "application/pdf" || /\.(pdf|png|jpe?g|webp|gif|heic|heif)$/i.test(f.name)));
    if (bad) { alert(`${t.onlyImgPdf}${bad.name}`); return; }
    setUploading(stepId ?? o.id);
    // 照片自动转成 PDF（一次选的几张合成一个），文件名：DO 号 + 步骤名
    const stName = stepId ? (stepsByOrder[o.id] ?? []).find((x) => x.id === stepId)?.name ?? "" : "";
    const picked = await photosToPdf(raw, `${o.do_no || o.title}${stName ? ` ${stName}` : ""}`);
    const big = picked.find((f) => f.size > DO_MAX_MB * 1024 * 1024);
    if (big) { setUploading(null); alert(`${t.tooBig(DO_MAX_MB)}${big.name}`); return; }
    for (const f of picked) {
      const ext = (f.name.match(/\.([a-z0-9]+)$/i)?.[1] ?? (f.type === "application/pdf" ? "pdf" : "png")).toLowerCase();
      const path = `${o.id}/${crypto.randomUUID()}.${ext}`;
      const mime = f.type || (ext === "pdf" ? "application/pdf" : `image/${ext === "jpg" ? "jpeg" : ext}`);
      const up = await sb.storage.from(DO_BUCKET).upload(path, f, { contentType: mime, upsert: false });
      if (up.error) { alert(`${t.uploadFail}${up.error.message}`); continue; }
      const row: any = { order_id: o.id, path, name: f.name, mime, size: f.size };
      if (stepId) row.step_id = stepId;
      let { data, error } = await sb.from("do_files").insert(row).select("*").single();
      // 数据库还没加 step_id 列时，先按整张 DO 的附件保存
      if (error && stepId && /step_id/.test(error.message ?? "")) {
        delete row.step_id;
        ({ data, error } = await sb.from("do_files").insert(row).select("*").single());
      }
      if (error || !data) { await sb.storage.from(DO_BUCKET).remove([path]); alert(`${t.saveFail}${error?.message ?? ""}`); continue; }
      setAdded((prev) => [...prev, data as DoFile]);
    }
    setUploading(null);
  };
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  useEffect(() => {
    const need = allFiles.filter((f) => isImgFile(f) && !thumbs[f.path]).map((f) => f.path);
    if (!need.length) return;
    let alive = true;
    sb.storage.from(DO_BUCKET).createSignedUrls(need, 3600).then(({ data }: any) => {
      if (!alive || !data) return;
      setThumbs((prev) => { const n = { ...prev }; data.forEach((d: any) => { if (d.signedUrl && d.path) n[d.path] = d.signedUrl; }); return n; });
    });
    return () => { alive = false; };
  }, [allFiles, sb]); // eslint-disable-line react-hooks/exhaustive-deps
  const openFile = async (f: DoFile) => {
    const w = window.open("", "_blank"); // 先同步开窗口，避免手机浏览器拦截
    const { data, error } = await sb.storage.from(DO_BUCKET).createSignedUrl(f.path, 600);
    if (error || !data?.signedUrl) { w?.close(); alert(t.openFail); return; }
    if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl;
  };
  // 已完成：7 步全勾，或最后一步「完成」已勾 → 跟已完成任务一样收到最下面
  const finishStep = (o: DoOrder) => (stepsByOrder[o.id] ?? []).find((s) => s.name === "完成");
  // 「完成」这一格不再显示：前面 7 步全部完成就算完成（以前手动勾过「完成」的单子也算）
  // 已退货 → 直接算完成
  const isDone = (o: DoOrder) => { if (o.returned_at) return true; const l = (stepsByOrder[o.id] ?? []).filter((s) => s.name !== "完成"); return l.length > 0 && (l.every((s) => s.done_at) || !!finishStep(o)?.done_at); };
  const active = orders.filter((o) => !isDone(o)).sort(byDoDate);
  const done = orders.filter(isDone).sort(byDoDate);
  const fmtT = (iso: string) => ddmmyyyyHM(new Date(iso));
  // 签字 DO + 发票 合成一个 PDF
  const [merging, setMerging] = useState<string | null>(null);
  const mergeOrder = async (o: DoOrder) => {
    const list = pickMergeFiles(o.id, allFiles, stepsByOrder[o.id] ?? []);
    if (!list.length) return;
    setMerging(o.id);
    try { await mergeDoPdf(sb, list, o.do_no || o.title); }
    catch (e: any) { alert(`${t.mergeFail}${e?.message ?? ""}`); }
    finally { setMerging(null); }
  };
  const card = (o: DoOrder) => {
    const steps = (stepsByOrder[o.id] ?? []).filter((s) => s.name !== "完成"); // 不显示「完成」格子
    const nextIdx = steps.findIndex((s) => !s.done_at);
    const doneCount = steps.filter((s) => s.done_at).length;
    return (
      <div key={o.id} style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "12px 14px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ flex: 1, minWidth: 120, fontWeight: 600, color: "#0f172a", wordBreak: "break-word" }}>{o.title}</span>
          <span style={{ fontSize: 12, padding: "1px 8px", borderRadius: 999, flex: "none", border: `1px solid ${o.assignee_id === emp.id ? "#f59e0b" : "#e2e8f0"}`, background: o.assignee_id === emp.id ? "#fffbeb" : "#f8fafc", color: o.assignee_id === emp.id ? "#b45309" : "#64748b" }}>{empName[o.assignee_id] ?? "—"}</span>
          {o.returned_at && <span style={{ fontSize: 12, fontWeight: 600, color: "#b91c1c", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 999, padding: "1px 8px", whiteSpace: "nowrap", flex: "none" }}>↩ {t.returnedTag}</span>}
          <span style={{ fontSize: 12, color: "#64748b", flex: "none" }}>{doneCount}/{steps.length}</span>
          {allFiles.some((f) => f.order_id === o.id) && (
            <button onClick={() => mergeOrder(o)} disabled={merging === o.id} title={t.mergeTip}
              style={{ fontSize: 12, padding: "2px 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", color: "#334155", whiteSpace: "nowrap", flex: "none", opacity: merging === o.id ? 0.5 : 1, cursor: merging === o.id ? "default" : "pointer" }}>
              {merging === o.id ? t.merging : t.mergePdf}
            </button>
          )}
          {o.returned_at
            ? <button onClick={() => undoReturn(o)} style={{ fontSize: 12, padding: "2px 10px", borderRadius: 6, border: "1px solid #fecaca", background: "#fff", color: "#b91c1c", whiteSpace: "nowrap", flex: "none", cursor: "pointer" }}>{t.undoRet}</button>
            : <button onClick={() => setRetForm({ order: o, reason: "" })} style={{ fontSize: 12, padding: "2px 10px", borderRadius: 6, border: "1px solid #fecaca", background: "#fff", color: "#b91c1c", whiteSpace: "nowrap", flex: "none", cursor: "pointer" }}>{t.ret}</button>}
        </div>
        {(o.do_no || o.invoice_no) && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
            {o.do_no && <span style={doChip}>DO {o.do_no}</span>}
            {o.invoice_no && <span style={doChip}>{t.invoice} {o.invoice_no}</span>}
          </div>
        )}
        {o.returned_at && (
          <div style={{ marginTop: 8, padding: "6px 8px", borderRadius: 6, background: "#fef2f2", border: "1px solid #fecaca", fontSize: 12, color: "#7f1d1d", lineHeight: 1.5, wordBreak: "break-word" }}>
            <b>{t.retReason}：</b>{o.return_reason || "—"}
            <span style={{ fontSize: 10, color: "#b91c1c", marginLeft: 6, whiteSpace: "nowrap" }}>{o.returned_by_name ?? ""} {fmtT(o.returned_at)}</span>
          </div>
        )}
        <div className="ab-dosteps">
          {steps.map((s, i) => {
            const on = !!s.done_at; const isNext = i === nextIdx;
            const sf = stepFilesOf[s.id] ?? [];
            const busyStep = uploading === s.id;
            // 只有 DO BACK（签字 DO）和 递交发票 这两步要附件；其他步骤不显示上传，已有的旧附件照常显示
            const canAttach = s.name === "DO BACK" || s.name === "递交发票";
            return (
              <div key={s.id} role="button" onClick={() => setStepMenu({ step: s, title: o.title })} title={on ? `${s.done_by_name ?? ""} ${fmtT(s.done_at!)}` : t.clickTip}
                style={{ padding: "6px 4px", borderRadius: 6, cursor: "pointer", fontSize: 12, lineHeight: 1.3, textAlign: "center", minWidth: 0, display: "flex", flexDirection: "column", alignItems: "stretch",
                  border: `${isNext ? 2 : 1}px solid ${on ? "#10b981" : isNext ? "#2563eb" : "#e2e8f0"}`,
                  background: on ? "#ecfdf5" : "#fff", color: on ? "#047857" : isNext ? "#1d4ed8" : "#94a3b8", fontWeight: on || isNext ? 600 : 400 }}>
                <div style={{ overflowWrap: "anywhere" }}>{on ? "✓ " : ""}{doStepName(s.name, lang)}</div>
                {on && <div style={{ fontSize: 10, fontWeight: 400, color: "#64748b", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{fmtT(s.done_at!)}</div>}
                {s.assignee_id && <div style={{ fontSize: 10, fontWeight: 600, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: s.assignee_id === emp.id ? "#b45309" : "#1d4ed8" }}>👤 {empName[s.assignee_id] ?? "?"}</div>}
                {/* 这一步的附件 */}
                {(canAttach || sf.length > 0) && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 3, justifyContent: "center", marginTop: 5 }}>
                  {sf.map((f) => (
                    <button key={f.id} onClick={(e) => { e.stopPropagation(); openFile(f); }} title={`${f.name}\n${f.uploaded_by_name ?? ""} ${fmtT(f.created_at)}`}
                      style={{ width: 26, height: 26, padding: 0, borderRadius: 4, border: "1px solid #e2e8f0", background: "#f8fafc", overflow: "hidden", cursor: "pointer", flex: "none" }}>
                      {isImgFile(f)
                        ? (thumbs[f.path]
                            ? <img src={thumbs[f.path]} alt={f.name} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                            : <span style={{ fontSize: 12 }}>🖼</span>)
                        : <span style={{ display: "flex", height: "100%", alignItems: "center", justifyContent: "center", fontSize: 8, fontWeight: 700, color: "#dc2626", background: "#fef2f2" }}>PDF</span>}
                    </button>
                  ))}
                  {canAttach && (
                  <label onClick={(e) => e.stopPropagation()} title={t.addFile}
                    style={{ width: 26, height: 26, borderRadius: 4, border: "1px dashed #cbd5e1", background: "#fff", color: "#64748b", fontSize: 12, fontWeight: 400, display: "flex", alignItems: "center", justifyContent: "center", flex: "none", opacity: busyStep ? 0.5 : 1, cursor: busyStep ? "default" : "pointer" }}>
                    {busyStep ? "…" : "📎"}
                    <input type="file" accept="image/*,application/pdf" multiple disabled={busyStep} style={{ display: "none" }}
                      onChange={(e) => { const l = e.target.files; upload(o, l, s.id); e.target.value = ""; }} />
                  </label>
                  )}
                </div>
                )}
              </div>
            );
          })}
        </div>
        {(() => {
          // 只剩没挂到步骤上的旧附件；新附件都在各步骤格子里上传
          const fl = filesOf[o.id] ?? [];
          if (!fl.length) return null;
          return (
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px dashed #e2e8f0" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: "#475569" }}>{t.attachments} {fl.length}</span>
            </div>
            {fl.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {fl.map((f) => (
                <button key={f.id} onClick={() => openFile(f)} title={`${f.name}\n${f.uploaded_by_name ?? ""} ${fmtT(f.created_at)}`}
                  style={{ width: 60, height: 60, padding: 0, borderRadius: 6, border: "1px solid #e2e8f0", background: "#f8fafc", overflow: "hidden", cursor: "pointer", flex: "none" }}>
                  {isImgFile(f)
                    ? (thumbs[f.path]
                        ? <img src={thumbs[f.path]} alt={f.name} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                        : <span style={{ fontSize: 20 }}>🖼</span>)
                    : (
                      <span style={{ display: "flex", flexDirection: "column", height: "100%", alignItems: "center", justifyContent: "center", gap: 2, padding: "0 4px", background: "#fef2f2" }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: "#dc2626" }}>PDF</span>
                        <span style={{ fontSize: 9, color: "#64748b", width: "100%", textAlign: "center", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{f.name}</span>
                      </span>
                    )}
                </button>
              ))}
            </div>
            )}
          </div>
          );
        })()}
      </div>
    );
  };
  return (
    <section style={{ minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "0 0 12px", minHeight: 38 }}>
        <h4 style={{ fontSize: 14, fontWeight: 600, color: "#475569", margin: 0 }}>{t.title}</h4>
        <a href="/admin/do" style={{ ...btnGhost, textDecoration: "none", display: "inline-block" }}>{t.flow}</a>
      </div>
      <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        <button onClick={() => setOnlyEmp(false)} style={chipStyle(!onlyEmp, "#0f172a")}>{t.all} {allOrders.length}</button>
        <button onClick={() => setOnlyEmp(true)} style={chipStyle(onlyEmp, "#0f172a")}>{t.only(emp.name)} {empCount}</button>
      </div>
      <p style={{ fontSize: 12, color: "#94a3b8", margin: "0 0 12px" }}>{t.hint}</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {active.length === 0
          ? <div style={{ textAlign: "center", color: "#94a3b8", padding: 24, background: "#fff", border: "1px dashed #e2e8f0", borderRadius: 8 }}>{t.noActive}</div>
          : active.map(card)}
      </div>
      {done.length > 0 && (
        <div style={{ marginTop: 16, background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, overflow: "hidden" }}>
          <button onClick={() => setDoneOpen((v) => !v)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "12px 16px", background: "none", border: "none", cursor: "pointer", textAlign: "left" }}>
            <span style={{ fontSize: 12, color: "#64748b", width: 12, display: "inline-block", transform: doneOpen ? "rotate(90deg)" : "none", transition: "transform .15s" }}>▶</span>
            <span style={{ fontSize: 14, fontWeight: 600, color: "#047857" }}>{t.completed}</span>
            <span style={{ fontSize: 12, fontWeight: 600, color: "#047857", background: "#ecfdf5", border: "1px solid #a7f3d0", borderRadius: 999, padding: "1px 8px" }}>{done.length}</span>
            <span style={{ marginLeft: "auto", fontSize: 12, color: "#94a3b8" }}>{doneOpen ? t.collapse : t.expand}</span>
          </button>
          {doneOpen && <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "0 12px 12px" }}>{done.map(card)}</div>}
        </div>
      )}
      {retForm && (
        <div style={overlay} onClick={() => setRetForm(null)}>
          <div style={modal} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{t.retTitle}</h3>
            <p style={{ fontSize: 15, fontWeight: 600, margin: "10px 0 0", wordBreak: "break-word" }}>{retForm.order.title}</p>
            <div style={{ fontSize: 13, color: "#64748b", margin: "14px 0 6px" }}>{t.retReason}</div>
            <textarea autoFocus rows={3} value={retForm.reason} onChange={(e) => setRetForm({ ...retForm, reason: e.target.value })} placeholder={t.retReasonPh}
              style={{ width: "100%", boxSizing: "border-box", padding: "9px 10px", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 14, fontFamily: "inherit", outline: "none", resize: "vertical" }} />
            <p style={{ fontSize: 12, color: "#64748b", margin: "8px 0 0" }}>{t.retMsg}</p>
            <div style={{ display: "flex", gap: 10, marginTop: 20, justifyContent: "flex-end" }}>
              <button onClick={() => setRetForm(null)} style={btnGhost}>{t.cancel}</button>
              <button disabled={retBusy || !retForm.reason.trim()} onClick={saveReturn}
                style={{ background: "#b91c1c", color: "#fff", border: "none", borderRadius: 8, padding: "9px 16px", fontSize: 14, fontWeight: 500, cursor: "pointer", opacity: retBusy || !retForm.reason.trim() ? 0.5 : 1 }}>
                {retBusy ? t.saving : t.retOk}
              </button>
            </div>
          </div>
        </div>
      )}
      {retToast && (
        <div style={{ position: "fixed", left: "50%", top: 72, transform: "translateX(-50%)", background: "#0f172a", color: "#fff", padding: "12px 22px", borderRadius: 999, fontSize: 15, fontWeight: 600, zIndex: 100, boxShadow: "0 10px 30px rgba(15,23,42,.35)" }}>✓ {retToast}</div>
      )}
      {stepMenu && (() => {
        const st = stepMenu.step;
        const on = !!st.done_at;
        const pick = (id: string | null) => { setStepMenu(null); if ((st.assignee_id ?? null) !== id) onAssign(st, id); };
        return (
          <div style={overlay} onClick={() => setStepMenu(null)}>
            <div style={{ ...modal, maxHeight: "85vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{t.assignTo(doStepName(st.name, lang))}</h3>
              <p style={{ fontSize: 13, color: "#64748b", margin: "4px 0 16px", wordBreak: "break-word" }}>{stepMenu.title}</p>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {employees.filter((e) => !e.hide_do || st.assignee_id === e.id).map((e) => {
                  const cur = st.assignee_id === e.id;
                  return (
                    <button key={e.id} onClick={() => pick(e.id)}
                      style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 8, cursor: "pointer", textAlign: "left", fontSize: 15,
                        border: `1px solid ${cur ? "#2563eb" : "#e2e8f0"}`, background: cur ? "#eff6ff" : "#fff", color: cur ? "#1d4ed8" : "#334155", fontWeight: cur ? 600 : 400 }}>
                      <span style={{ flex: 1 }}>{e.name}{e.role ? <span style={{ fontSize: 12, color: "#94a3b8", fontWeight: 400 }}> · {e.role}</span> : null}</span>
                      {cur && <span>✓</span>}
                    </button>
                  );
                })}
                {st.assignee_id && (
                  <button onClick={() => pick(null)} style={{ padding: "10px 12px", borderRadius: 8, cursor: "pointer", fontSize: 14, border: "1px dashed #cbd5e1", background: "#fff", color: "#64748b" }}>{t.unassign}</button>
                )}
              </div>
              <div style={{ display: "flex", gap: 10, marginTop: 20, justifyContent: "space-between" }}>
                <button onClick={() => { setStepMenu(null); onToggle(st); }} style={on ? btnGhost : { ...btnGhost, borderColor: "#10b981", color: "#047857" }}>{on ? t.undoDone : t.markDone}</button>
                <button onClick={() => setStepMenu(null)} style={btnGhost}>{t.close}</button>
              </div>
            </div>
          </div>
        );
      })()}
    </section>
  );
}
const doChip: React.CSSProperties = { fontSize: 12, padding: "2px 9px", borderRadius: 999, border: "1px solid #bfdbfe", background: "#eff6ff", color: "#1d4ed8", whiteSpace: "nowrap" };

// 多行文本 → 任务列表：一行一条，去掉开头编号（1. / 1、 / 1) / （1） / - / •），忽略空行
function parseTaskLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^(?:[（(]\d{1,3}[)）]\s*|\d{1,3}(?:[)）、:：]|\.(?!\d))\s*|[-*•·]\s+)/, "").trim())
    .filter(Boolean);
}

function AssignModal({ employees, tasks = [], defaultId, busy, canPrivate, onClose, onAssign }: any) {
  const [empId, setEmpId] = useState(defaultId ?? employees[0]?.id);
  const [name, setName] = useState("");
  const names = parseTaskLines(name);
  // 去重提示：同一批里重复的 / TA 名下已有同名未完成任务的 → 提交时自动跳过
  const existingKeys = new Set((tasks as Task[]).filter((t) => t.assignee_id === empId && t.state !== "done").map((t) => normName(t.name)));
  const dupMark: ("" | "batch" | "exists")[] = (() => { const seen = new Set<string>(); return names.map((n) => { const k = normName(n); if (existingKeys.has(k)) return "exists"; if (seen.has(k)) return "batch"; seen.add(k); return ""; }); })();
  const newCount = dupMark.filter((d) => !d).length;
  const skipCount = names.length - newCount;
  const [important, setImportant] = useState(false);
  const [urgent, setUrgent] = useState(false);
  const [isPrivate, setIsPrivate] = useState(false);
  const [startAt, setStartAt] = useState("");
  const [recur, setRecur] = useState<Recur | "">("");
  const q: Quadrant = important && urgent ? 1 : important ? 2 : urgent ? 3 : 4;
  return (
    <div style={overlay} onClick={onClose}>
      <div style={modal} onClick={(e) => e.stopPropagation()}>
        <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>分配任务</h3>
        <p style={{ fontSize: 13, color: "#64748b", margin: "4px 0 20px" }}>选择员工并填写任务内容，一行一条可一次分配多条。</p>
        <label style={lbl}>分配给</label>
        <select value={empId} onChange={(e) => setEmpId(e.target.value)} style={field}>
          {employees.map((e: Employee) => <option key={e.id} value={e.id}>{e.name} · {e.role}</option>)}
        </select>
        <div style={{ height: 16 }} />
        <label style={lbl}>任务内容</label>
        <textarea value={name} autoFocus rows={Math.min(10, Math.max(3, name.split("\n").length))} onChange={(e) => setName(e.target.value)} placeholder={"一行一条，例如：\n1. 整理销售数据\n2. 跟进客户应收款"} style={{ ...field, height: "auto", resize: "vertical", lineHeight: 1.5, fontFamily: "inherit" }} />
        {(names.length > 1 || skipCount > 0) && (
          <div style={{ marginTop: 8, border: "1px solid #dbeafe", background: "#f8fbff", borderRadius: 8, padding: "8px 10px" }}>
            <div style={{ fontSize: 12, color: "#1d4ed8", marginBottom: 4 }}>将创建 {newCount} 条任务（优先级、日期、重复对每条都生效）{skipCount > 0 && <span style={{ color: "#c2410c" }}> · 跳过重复 {skipCount} 条</span>}</div>
            <ol style={{ margin: 0, paddingLeft: 20, maxHeight: 140, overflowY: "auto", fontSize: 13, color: "#334155", lineHeight: 1.6 }}>
              {names.map((n, i) => (
                <li key={i} style={dupMark[i] ? { color: "#94a3b8", textDecoration: "line-through" } : undefined}>
                  {n}{dupMark[i] && <span style={{ marginLeft: 6, fontSize: 11, color: "#c2410c", textDecoration: "none", display: "inline-block" }}>{dupMark[i] === "exists" ? "已有同名未完成任务" : "本批重复"}</span>}
                </li>
              ))}
            </ol>
          </div>
        )}
        <div style={{ height: 16 }} />
        <label style={lbl}>优先级（四象限）</label>
        <div style={{ display: "flex", gap: 10 }}>
          <button type="button" onClick={() => setImportant((v) => !v)} style={toggleStyle(important, "#1d4ed8")}>{important ? "✓ " : ""}重要</button>
          <button type="button" onClick={() => setUrgent((v) => !v)} style={toggleStyle(urgent, "#be123c")}>{urgent ? "✓ " : ""}紧急</button>
        </div>
        <div style={{ marginTop: 10, fontSize: 12, color: "#64748b", display: "flex", alignItems: "center", gap: 6 }}>
          归入象限：<span style={{ fontSize: 11, padding: "1px 8px", borderRadius: 999, color: QUAD_META[q].color, background: QUAD_META[q].bg }}>{QUAD_META[q].label}</span>
        </div>
        <div style={{ height: 16 }} />
        <div style={{ display: "flex", gap: 12 }}>
          <div style={{ flex: 1 }}>
            <label style={lbl}>开始日期（可留空）</label>
            <input type="date" value={startAt} onChange={(e) => setStartAt(e.target.value)} style={field} />
          </div>
          <div style={{ width: 120, flex: "none" }}>
            <label style={lbl}>重复</label>
            <select value={recur} onChange={(e) => setRecur(e.target.value as Recur | "")} style={field}>
              {RECUR_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
            </select>
          </div>
        </div>
        {recur && !startAt && <p style={{ fontSize: 12, color: "#94a3b8", margin: "6px 0 0" }}>未选日期时从今天开始</p>}
        {canPrivate && (
          <label style={{ marginTop: 16, display: "flex", alignItems: "center", gap: 8, fontSize: 14, color: "#475569", cursor: "pointer" }}>
            <input type="checkbox" checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} style={{ width: 16, height: 16, accentColor: "#7c3aed" }} />
            🔒 私密（经理看不到）
          </label>
        )}
        <div style={{ display: "flex", gap: 10, marginTop: 24, justifyContent: "flex-end" }}>
          <button onClick={onClose} style={btnGhost}>取消</button>
          <button disabled={busy || newCount === 0} onClick={() => onAssign(empId, names, important, urgent, isPrivate, startAt, recur)} style={{ ...btnPrimary, opacity: busy || newCount === 0 ? 0.5 : 1 }}>{busy ? "提交中…" : newCount > 1 ? `确认分配 ${newCount} 条` : "确认分配"}</button>
        </div>
      </div>
    </div>
  );
}

function EditTaskModal({ task, employees, onClose, onSave }: any) {
  const [name, setName] = useState(task.name ?? "");
  const [assigneeId, setAssigneeId] = useState(task.assignee_id);
  const [important, setImportant] = useState(!!task.important);
  const [urgent, setUrgent] = useState(!!task.urgent);
  const [saving, setSaving] = useState(false);
  const submit = async () => { setSaving(true); await onSave(task, name, assigneeId, important, urgent); setSaving(false); };
  return (
    <div style={overlay} onClick={onClose}>
      <div style={modal} onClick={(e) => e.stopPropagation()}>
        <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>编辑任务</h3>
        <p style={{ fontSize: 13, color: "#64748b", margin: "4px 0 20px" }}>可修改任务内容、负责人和优先级。</p>
        <label style={lbl}>任务内容</label>
        <textarea value={name} autoFocus onChange={(e) => setName(e.target.value)} rows={2} style={{ ...field, fontFamily: "inherit", resize: "vertical" }} />
        <div style={{ height: 16 }} />
        <label style={lbl}>负责人</label>
        <select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} style={field}>
          {employees.map((e: Employee) => <option key={e.id} value={e.id}>{e.name}{e.role ? " · " + e.role : ""}</option>)}
        </select>
        <div style={{ height: 16 }} />
        <label style={lbl}>优先级（四象限）</label>
        <div style={{ display: "flex", gap: 10 }}>
          <button type="button" onClick={() => setImportant((v) => !v)} style={toggleStyle(important, "#1d4ed8")}>{important ? "✓ " : ""}重要</button>
          <button type="button" onClick={() => setUrgent((v) => !v)} style={toggleStyle(urgent, "#be123c")}>{urgent ? "✓ " : ""}紧急</button>
        </div>
        <div style={{ display: "flex", gap: 10, marginTop: 24, justifyContent: "flex-end" }}>
          <button onClick={onClose} style={btnGhost}>取消</button>
          <button disabled={saving || !name.trim()} onClick={submit} style={{ ...btnPrimary, opacity: saving || !name.trim() ? 0.5 : 1 }}>{saving ? "保存中…" : "保存"}</button>
        </div>
      </div>
    </div>
  );
}

// 员工管理列表：所有员工一览，可添加、改账号/密码、删除（仅管理员可见）
function StaffModal({ employees, meId, countOf, onClose, onAdd, onAccount, onRemove }: any) {
  const [q, setQ] = useState("");
  const rank = (e: Employee) => (e.is_admin ? 0 : e.is_manager ? 1 : 2);
  const list = [...employees]
    .filter((e: Employee) => !q || e.name.includes(q) || (e.username ?? "").includes(q.toLowerCase()) || (e.email ?? "").toLowerCase().includes(q.toLowerCase()) || (e.role ?? "").includes(q) || (e.dept ?? "").includes(q))
    .sort((a: Employee, b: Employee) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const tag = (text: string, color: string, bg: string) => (
    <span style={{ fontSize: 11, padding: "1px 8px", borderRadius: 999, color, background: bg, whiteSpace: "nowrap", flex: "none" }}>{text}</span>
  );
  return (
    <div style={overlay} onClick={onClose}>
      <div style={{ ...modal, maxWidth: 640, maxHeight: "86vh", display: "flex", flexDirection: "column" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>设置员工</h3>
            <p style={{ fontSize: 13, color: "#64748b", margin: "4px 0 0" }}>共 {employees.length} 人 · 可添加员工、修改用户名和密码、删除员工</p>
          </div>
          <button onClick={onAdd} style={{ ...btnPrimary, flex: "none" }}>+ 添加员工</button>
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索姓名、用户名、岗位或部门…"
          style={{ ...field, margin: "16px 0 12px", fontSize: 14 }} />
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, margin: "0 -4px", padding: "0 4px" }}>
          {list.length === 0 && <div style={{ textAlign: "center", color: "#94a3b8", padding: 24 }}>没有匹配的员工</div>}
          {list.map((e: Employee) => {
            const isMe = e.id === meId;
            return (
              <div key={e.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", border: "1px solid #e2e8f0", borderRadius: 10, flexWrap: "wrap" }}>
                <div style={{ ...avatar, width: 36, height: 36, fontSize: 13 }}>{e.name.slice(-2)}</div>
                <div style={{ flex: 1, minWidth: 160 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 600 }}>{e.name}</span>
                    {e.is_admin && tag("管理员", "#b45309", "#fffbeb")}
                    {!e.is_admin && e.is_manager && tag("经理", "#1d4ed8", "#eff6ff")}
                    {isMe && tag("我", "#475569", "#f1f5f9")}
                    {!e.user_id && tag("未开通登录", "#be123c", "#fff1f2")}
                  </div>
                  <div style={{ fontSize: 12, color: "#64748b", marginTop: 2, wordBreak: "break-all" }}>
                    <span style={{ color: "#0f172a", fontFamily: "ui-monospace,monospace" }}>{e.username ? `@${e.username}` : "未设用户名"}</span>
                    {[e.role, e.dept].filter(Boolean).length > 0 && ` · ${[e.role, e.dept].filter(Boolean).join(" · ")}`} · {countOf(e.id)} 条任务
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flex: "none" }}>
                  {!e.is_admin && (
                    <button onClick={() => onAccount(e)} style={actBtn()}>{e.user_id ? "账号设置" : "开通登录"}</button>
                  )}
                  {!e.is_admin && !isMe && (
                    <button onClick={() => onRemove(e)} style={actBtn("#dc2626", "#fecaca")}>删除</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
          <button onClick={onClose} style={btnGhost}>关闭</button>
        </div>
      </div>
    </div>
  );
}

function AddEmployeeModal({ onClose, onSave }: any) {
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("");
  const [dept, setDept] = useState("");
  const [saving, setSaving] = useState(false);
  const uOk = /^[a-z0-9._-]{2,32}$/.test(username.trim());
  const canSave = name.trim() && uOk && password.length >= 6;
  const submit = async () => { setSaving(true); await onSave(name.trim(), username.trim(), password, role.trim(), dept.trim()); setSaving(false); };
  return (
    <div style={overlay} onClick={onClose}>
      <div style={modal} onClick={(e) => e.stopPropagation()}>
        <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>添加员工</h3>
        <p style={{ fontSize: 13, color: "#64748b", margin: "4px 0 20px" }}>新建普通员工，并同时开通登录账号。</p>
        <label style={lbl}>姓名</label>
        <input value={name} autoFocus onChange={(e) => setName(e.target.value)} placeholder="例如：张伟" style={field} />
        <div style={{ height: 14 }} />
        <div style={{ display: "flex", gap: 12 }}>
          <div style={{ flex: 1 }}><label style={lbl}>岗位（可留空）</label><input value={role} onChange={(e) => setRole(e.target.value)} placeholder="例如：销售" style={field} /></div>
          <div style={{ flex: 1 }}><label style={lbl}>部门（可留空）</label><input value={dept} onChange={(e) => setDept(e.target.value)} placeholder="例如：业务部" style={field} /></div>
        </div>
        <div style={{ height: 14 }} />
        <label style={lbl}>登录用户名</label>
        <input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, ""))} placeholder="例如：vineetha" autoCapitalize="none" autoCorrect="off" style={field} />
        <p style={{ fontSize: 12, color: username && !uOk ? "#dc2626" : "#94a3b8", margin: "6px 0 0" }}>2–32 位，只能用英文字母、数字、. _ -</p>
        <div style={{ height: 14 }} />
        <label style={lbl}>初始密码（至少 6 位）</label>
        <input type="text" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="至少 6 位" style={field} />
        <p style={{ fontSize: 12, color: "#94a3b8", margin: "8px 0 0" }}>创建后请把用户名和初始密码告知该员工。</p>
        <div style={{ display: "flex", gap: 10, marginTop: 24, justifyContent: "flex-end" }}>
          <button onClick={onClose} style={btnGhost}>取消</button>
          <button disabled={saving || !canSave} onClick={submit} style={{ ...btnPrimary, opacity: saving || !canSave ? 0.5 : 1 }}>{saving ? "提交中…" : "创建"}</button>
        </div>
      </div>
    </div>
  );
}

function CredentialsModal({ emp, busy, onClose, onSave }: any) {
  const hasLogin = !!emp.user_id;
  const [username, setUsername] = useState(emp.username ?? "");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const uOk = /^[a-z0-9._-]{2,32}$/.test(username.trim());
  const canSave = uOk && (hasLogin || password.length >= 6) && (!password || password.length >= 6);
  const submit = async () => { setSaving(true); await onSave(emp.id, username.trim(), password); setSaving(false); };
  return (
    <div style={overlay} onClick={onClose}>
      <div style={modal} onClick={(e) => e.stopPropagation()}>
        <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{hasLogin ? "账号设置" : "开通登录"}</h3>
        <p style={{ fontSize: 13, color: "#64748b", margin: "4px 0 20px" }}>
          {emp.name} · {hasLogin ? "可修改用户名或重设密码" : "为该员工开通登录账号"}
        </p>
        <label style={lbl}>登录用户名</label>
        <input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, ""))} placeholder="例如：vineetha" autoCapitalize="none" autoCorrect="off" style={field} />
        <p style={{ fontSize: 12, color: username && !uOk ? "#dc2626" : "#94a3b8", margin: "6px 0 0" }}>2–32 位，只能用英文字母、数字、. _ -</p>
        <div style={{ height: 16 }} />
        <label style={lbl}>{hasLogin ? "新密码（留空=不修改）" : "初始密码（至少 6 位）"}</label>
        <input type="text" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={hasLogin ? "留空则不改密码" : "至少 6 位"} style={field} />
        <p style={{ fontSize: 12, color: "#94a3b8", margin: "8px 0 0" }}>
          {hasLogin ? "填写新密码即为该员工重设密码；修改后请把用户名和新密码告知本人。" : "开通后请把用户名和初始密码告知该员工。"}
        </p>
        <div style={{ display: "flex", gap: 10, marginTop: 24, justifyContent: "flex-end" }}>
          <button onClick={onClose} style={btnGhost}>取消</button>
          <button disabled={busy || saving || !canSave} onClick={submit} style={{ ...btnPrimary, opacity: busy || saving || !canSave ? 0.5 : 1 }}>{saving ? "提交中…" : "保存"}</button>
        </div>
      </div>
    </div>
  );
}

function SubtaskModal({ task, employees, busy, onClose, onConfirm }: any) {
  const others = employees.filter((e: Employee) => e.id !== task.assignee_id);
  const [toId, setToId] = useState(others[0]?.id ?? task.assignee_id);
  const [name, setName] = useState("");
  const [day, setDay] = useState(task.start_at ? dayKey(new Date(task.start_at)) : "");
  const [important, setImportant] = useState(false);
  const [urgent, setUrgent] = useState(false);
  const canSave = !!name.trim() && !!toId;
  return (
    <div style={overlay} onClick={onClose}>
      <div style={modal} onClick={(e) => e.stopPropagation()}>
        <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>分派子任务</h3>
        <p style={{ fontSize: 13, color: "#64748b", margin: "4px 0 16px", wordBreak: "break-word" }}>属于「{task.name}」（原任务保留不动）</p>
        <label style={lbl}>子任务内容</label>
        <textarea value={name} autoFocus onChange={(e) => setName(e.target.value)} rows={2} placeholder="写要对方做的事…" style={{ ...field, fontFamily: "inherit", resize: "vertical" }} />
        <div style={{ height: 14 }} />
        <label style={lbl}>分派给</label>
        <select value={toId} onChange={(e) => setToId(e.target.value)} style={field}>
          {employees.map((e: Employee) => <option key={e.id} value={e.id}>{e.name}{e.role ? ` · ${e.role}` : ""}</option>)}
        </select>
        <div style={{ height: 14 }} />
        <label style={lbl}>日期（可留空）</label>
        <input type="date" value={day} onChange={(e) => setDay(e.target.value)} style={field} />
        <div style={{ height: 14 }} />
        <div style={{ display: "flex", gap: 10 }}>
          <button onClick={() => setImportant((v) => !v)} style={toggleStyle(important, "#1d4ed8")}>重要</button>
          <button onClick={() => setUrgent((v) => !v)} style={toggleStyle(urgent, "#be123c")}>紧急</button>
        </div>
        <div style={{ display: "flex", gap: 10, marginTop: 24, justifyContent: "flex-end" }}>
          <button onClick={onClose} style={btnGhost}>取消</button>
          <button disabled={busy || !canSave} onClick={() => onConfirm(task, toId, name.trim(), day, important, urgent)} style={{ ...btnPrimary, opacity: busy || !canSave ? 0.5 : 1 }}>{busy ? "提交中…" : "确认分派"}</button>
        </div>
      </div>
    </div>
  );
}

const avatar: React.CSSProperties = { width: 44, height: 44, flex: "none", borderRadius: "50%", background: "#1e293b", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 500 };
const rowStyle: React.CSSProperties = { width: "100%", textAlign: "left", background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 16, display: "flex", alignItems: "center", gap: 16, cursor: "pointer" };
const pill: React.CSSProperties = { fontSize: 12, padding: "3px 8px", borderRadius: 999, whiteSpace: "nowrap", border: "1px solid" };
const btnPrimary: React.CSSProperties = { background: "#0f172a", color: "#fff", border: "none", borderRadius: 8, padding: "9px 14px", fontSize: 14, fontWeight: 500, cursor: "pointer" };
const btnGhost: React.CSSProperties = { background: "#fff", color: "#334155", border: "1px solid #cbd5e1", borderRadius: 8, padding: "8px 12px", fontSize: 14, cursor: "pointer" };
const toggleStyle = (on: boolean, c: string): React.CSSProperties => ({ flex: 1, padding: "9px 12px", borderRadius: 8, fontSize: 14, cursor: "pointer", border: `1px solid ${on ? c : "#cbd5e1"}`, background: on ? c : "#fff", color: on ? "#fff" : "#475569", fontWeight: on ? 600 : 400 });
const overlay: React.CSSProperties = { position: "fixed", inset: 0, background: "rgba(15,23,42,.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, zIndex: 50 };
const modal: React.CSSProperties = { width: "100%", maxWidth: 420, background: "#fff", borderRadius: 14, padding: 24 };
const field: React.CSSProperties = { width: "100%", border: "1px solid #cbd5e1", borderRadius: 8, padding: "10px 12px", fontSize: 15, outline: "none", boxSizing: "border-box" };
const lbl: React.CSSProperties = { fontSize: 13, fontWeight: 500, color: "#475569", marginBottom: 6, display: "block" };
