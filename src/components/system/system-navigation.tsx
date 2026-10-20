import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const pages = [
  { href: "/admin", label: "ภาพรวม" },
  { href: "/admin/system/cohorts", label: "รุ่น" },
  { href: "/admin/system/academic-year", label: "ปีการศึกษา" },
  { href: "/admin/system/admins", label: "ผู้ดูแล" },
  { href: "/admin/system/students", label: "นักศึกษา" },
  { href: "/admin/system/pending", label: "คิวรอตรวจ" },
  { href: "/admin/system/settings", label: "ตั้งค่าระบบ" },
];

export function SystemNavigation({ activePath }: { activePath: string }) {
  return <nav aria-label="เมนูผู้ดูแลระบบ" className="flex flex-wrap gap-2">
    {pages.map((page) => <Link key={page.href} href={page.href} aria-current={activePath === page.href ? "page" : undefined} className={cn(buttonVariants({ size: "sm", variant: activePath === page.href ? "default" : "outline" }))}>{page.label}</Link>)}
  </nav>;
}
