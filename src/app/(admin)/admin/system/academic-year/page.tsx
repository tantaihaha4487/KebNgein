import { redirect } from "next/navigation";
import { requireSuperAdminPage } from "@/lib/auth/page-session";

/** The academic year now lives in system settings; old links and bookmarks land there. */
export default async function SystemAcademicYearPage() {
  await requireSuperAdminPage();
  redirect("/admin/system/settings#academic-year");
}
