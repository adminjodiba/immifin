import { VisaBulletinDashboard2 } from "@/components/VisaBulletinDashboard2";
import { VisaBulletinUnderstanding } from "@/components/VisaBulletinUnderstanding";
import { requireUniversalDisclaimerForPage } from "@/lib/auth/requireUniversalDisclaimerPage";
import { createMetadata } from "@/lib/metadata";
import {
  formatVisaBulletinMonthShort,
  getLatestVisaBulletinMonth,
} from "@/lib/visaBulletinHistory";

export const metadata = {
  ...createMetadata({
    title: "Current Visa Bulletin",
    description:
      "View the current employment-based Visa Bulletin Dashboard, including Final Action Dates and Dates for Filing.",
    path: "/immigration/visa-bulletin",
  }),
  robots: {
    index: false,
    follow: false,
  },
};

export default async function ImmigrationVisaBulletinPage() {
  await requireUniversalDisclaimerForPage("/immigration/visa-bulletin");
  const latestMonth = await getLatestVisaBulletinMonth();
  const bulletinMonthLabel = latestMonth ? formatVisaBulletinMonthShort(latestMonth) : null;

  return (
    <div className="ds2-imm-v4-body">
      <VisaBulletinDashboard2 bulletinMonthLabel={bulletinMonthLabel} href="/immigration">
        <VisaBulletinUnderstanding />
      </VisaBulletinDashboard2>
    </div>
  );
}
