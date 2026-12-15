import { PortalShell } from "@/components/layout/portal-shell";
import { CampusMateAI } from "@/components/ai/campus-mate-ai";

export default function CampusMateAIPage() {
  return (
    <PortalShell
      allowedRoles={["student"]}
      pageTitle="Campus Mate AI"
      pageSubtitle="A free-tier academic assistant for tutoring, study planning, and exam preparation"
    >
      <CampusMateAI />
    </PortalShell>
  );
}
