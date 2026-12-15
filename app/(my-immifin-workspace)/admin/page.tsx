import { redirect } from "next/navigation";
import { ADMIN_DASHBOARD_OVERVIEW_PATH } from "@/lib/admin/admin-dashboard-nav";
import { requireAdminPage } from "@/lib/admin/requireAdminPage";
import { createMetadata } from "@/lib/metadata";

export const metadata = createMetadata({
  title: "Admin Dashboard",
  description: "Internal IMMIFIN admin dashboard.",
  path: "/admin",
});

/**
 * Compatibility redirect for legacy /admin bookmarks and direct URLs.
 * Enforces requireAdmin() and Universal Disclaimer gating before redirecting
 * to the canonical DS2 Admin landing page (/admin/overview).
 */
export default async function AdminDashboardPage() {
  await requireAdminPage(ADMIN_DASHBOARD_OVERVIEW_PATH);
  redirect(ADMIN_DASHBOARD_OVERVIEW_PATH);
}
