import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { systemAuditLogMessages as messages } from "@/i18n/messages/th/admin/system-audit-logs";
import { SystemAuditLogExplorer } from "@/components/system/system-audit-log-explorer";

export default async function SystemAuditLogsPage() {
  await requireSuperAdminPage();

  return (
    <AdminPage width="wide">
      <AdminPageHeader
        scope={{ kind: "system" }}
        crumbs={[{ href: "/admin/system/settings", label: messages.systemSettings }]}
        title={messages.title}
        description={messages.description}
      />
      <SystemAuditLogExplorer />
    </AdminPage>
  );
}
