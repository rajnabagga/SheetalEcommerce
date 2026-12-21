import { PasswordResetForm } from "@/components/storefront/password-reset-form";
import { PageIntro } from "@/components/storefront/page-intro";

export default function StaffInvitationPage() {
  return (
    <div className="mx-auto max-w-[900px] px-5 py-10 sm:px-8 sm:py-14">
      <PageIntro align="center" eyebrow="Staff access" title="Activate your account."
        description="Set a password using your private, single-use invitation. The link expires after one hour." />
      <div className="mt-8"><PasswordResetForm invitation /></div>
    </div>
  );
}
