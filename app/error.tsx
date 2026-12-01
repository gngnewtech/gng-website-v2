"use client";

import { useEffect } from "react";

// 页面出错时显示的内容（代替 Next.js 默认的 “Application error: a client-side exception…” 白屏）
// · 网站刚部署过、手机上还开着旧页面 → 旧的 JS 文件已不存在（ChunkLoadError），自动刷新一次即可恢复
// · 其他错误：显示错误信息 + 「重新加载」按钮，方便截图排查
const isChunkError = (e: Error) =>
  /ChunkLoadError|Loading chunk|Loading CSS chunk|Failed to fetch dynamically imported module|importing a module script failed/i.test(
    `${e?.name ?? ""} ${e?.message ?? ""}`
  );

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
    if (!isChunkError(error)) return;
    // 只自动刷新一次，避免死循环
    try {
      const k = "gng_chunk_reload";
      const last = Number(sessionStorage.getItem(k) || 0);
      if (Date.now() - last > 30_000) {
        sessionStorage.setItem(k, String(Date.now()));
        window.location.reload();
      }
    } catch {
      window.location.reload();
    }
  }, [error]);

  let zh = true;
  try {
    const v = localStorage.getItem("gng_lang");
    zh = v ? v === "zh" : (navigator.language || "zh").toLowerCase().startsWith("zh");
  } catch {}

  const msg = `${error?.name ?? "Error"}: ${error?.message ?? ""}${error?.digest ? ` (${error.digest})` : ""}`;

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, background: "#f1f5f9", fontFamily: "system-ui,-apple-system,sans-serif" }}>
      <div style={{ width: "100%", maxWidth: 420, background: "#fff", border: "1px solid #e2e8f0", borderRadius: 14, padding: 24, textAlign: "center" }}>
        <div style={{ fontSize: 18, fontWeight: 700, color: "#0f172a" }}>{zh ? "页面出错了" : "Something went wrong"}</div>
        <p style={{ fontSize: 14, color: "#64748b", margin: "8px 0 16px" }}>
          {zh ? "请点「重新加载」。如果还是不行，把这个页面截图发给管理员。" : "Tap Reload. If it keeps happening, send a screenshot of this page to the admin."}
        </p>
        <pre style={{ textAlign: "left", fontSize: 12, color: "#b91c1c", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 8, padding: 10, whiteSpace: "pre-wrap", wordBreak: "break-word", margin: "0 0 16px", maxHeight: 200, overflow: "auto" }}>
          {msg}
        </pre>
        <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
          <button onClick={() => window.location.reload()}
            style={{ padding: "10px 18px", borderRadius: 10, border: "none", background: "#0f172a", color: "#fff", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
            {zh ? "重新加载" : "Reload"}
          </button>
          <button onClick={() => reset()}
            style={{ padding: "10px 18px", borderRadius: 10, border: "1px solid #cbd5e1", background: "#fff", color: "#334155", fontSize: 14, cursor: "pointer" }}>
            {zh ? "重试" : "Retry"}
          </button>
        </div>
      </div>
    </div>
  );
}
