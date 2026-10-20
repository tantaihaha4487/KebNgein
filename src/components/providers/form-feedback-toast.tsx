"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

/**
 * Turns `?error=` / `?ok=` redirects into toasts.
 *
 * Ten admin dialogs are plain `<form action="/api/..." method="POST">` server components
 * with no client JS at all. They reported success and failure by redirecting back with a
 * query param that, on most pages, nothing ever rendered — the user submitted a form and
 * the screen simply looked the same.
 *
 * Mounting this in the route-group layout gives every one of them real feedback without
 * converting a single dialog into a client component. The param is stripped afterwards so
 * a refresh or a back-navigation doesn't replay a stale message.
 */
const ERROR_MESSAGES: Record<string, string> = {
  // Student records
  "invalid-student-id": "รหัสนักศึกษาต้องเป็นตัวเลข 11 หลัก",
  "missing-full-name": "กรุณาระบุชื่อ-นามสกุล",
  "duplicate-student-id": "รหัสนักศึกษานี้มีอยู่ในระบบแล้ว",
  // Notifications
  "not-retryable": "รายการนี้ลองส่งใหม่ไม่ได้ในสถานะปัจจุบัน",
  // Billing cycles
  "missing-name": "กรุณาระบุชื่อรอบ",
  "missing-title-template": "กรุณาระบุหัวข้อรายการเก็บเงิน",
  "invalid-amount": "จำนวนเงินไม่ถูกต้อง",
  "invalid-interval": "ระยะเวลารอบต้องเป็นจำนวนเต็มตั้งแต่ 1 วันขึ้นไป",
  "invalid-due-in-days": "จำนวนวันครบกำหนดต้องเป็นจำนวนเต็มตั้งแต่ 1 วันขึ้นไป",
  "invalid-start-date": "วันที่เริ่มรอบไม่ถูกต้อง",
  // Shared
  "not-found": "ไม่พบข้อมูลที่ต้องการ",
  forbidden: "คุณไม่มีสิทธิ์ดำเนินการนี้",
  invalid: "ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง",
};

const SUCCESS_MESSAGES: Record<string, string> = {
  "student-id-linked": "เชื่อมรหัสนักศึกษาเรียบร้อย บัญชีพร้อมใช้งานแล้ว — ดูรายการที่ต้องชำระได้ที่หน้าแรก",
  "admin-ready": "ตั้งค่าบัญชีผู้ดูแลเรียบร้อย — เริ่มจัดการรายการได้ที่หน้าแรก",
  created: "เพิ่มข้อมูลเรียบร้อย",
  updated: "บันทึกการแก้ไขเรียบร้อย",
  deleted: "ลบข้อมูลเรียบร้อย",
  approved: "อนุมัติเรียบร้อย",
  rejected: "ปฏิเสธเรียบร้อย",
  toggled: "เปลี่ยนสถานะเรียบร้อย",
  imported: "นำเข้าข้อมูลเรียบร้อย",
  queued: "เพิ่มเข้าคิวเรียบร้อย",
  "1": "ดำเนินการเรียบร้อย",
};

export function FormFeedbackToast() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Guards against React 18 StrictMode double-invoking the effect and firing two toasts.
  const lastHandled = useRef<string | null>(null);

  const error = searchParams.get("error");
  const ok = searchParams.get("ok");

  useEffect(() => {
    if (!error && !ok) return;

    const key = `${pathname}?error=${error ?? ""}&ok=${ok ?? ""}`;
    if (lastHandled.current === key) return;
    lastHandled.current = key;

    if (error) {
      toast.error(ERROR_MESSAGES[error] ?? "เกิดข้อผิดพลาด กรุณาลองใหม่");
    } else if (ok) {
      toast.success(SUCCESS_MESSAGES[ok] ?? "ดำเนินการเรียบร้อย");
    }

    const next = new URLSearchParams(searchParams.toString());
    next.delete("error");
    next.delete("ok");
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [error, ok, pathname, router, searchParams]);

  return null;
}
