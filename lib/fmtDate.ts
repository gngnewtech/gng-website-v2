// 统一日期显示格式：DD/MM/YYYY（带时间：DD/MM/YYYY HH:mm）
const p2 = (n: number) => String(n).padStart(2, "0");
export const ddmmyyyy = (d: Date) => `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`;
export const ddmmyyyyHM = (d: Date) => `${ddmmyyyy(d)} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
