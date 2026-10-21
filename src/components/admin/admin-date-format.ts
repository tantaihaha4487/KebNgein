const thaiDateFormatter = new Intl.DateTimeFormat("th-TH", { timeZone: "UTC", dateStyle: "full" });

/** "2026-10-20" → "วันอังคารที่ 20 ตุลาคม พ.ศ. 2569"; empty for anything that is not a full date. */
export function formatAdminDateInputValue(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? "" : thaiDateFormatter.format(date);
}
