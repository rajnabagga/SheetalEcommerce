import { AccountEmailForm } from "@/components/storefront/account-email-form";
import { PageIntro } from "@/components/storefront/page-intro";

export default function ForgotPasswordPage() {
  return (
    <div className="mx-auto max-w-[900px] px-5 py-10 sm:px-8 sm:py-14">
      <PageIntro
        align="center"
        eyebrow="Account recovery"
        title="Reset your password."
        description="Enter your email and, if it belongs to an active account, we’ll send a secure reset link."
      />
      <div className="mt-8">
        <AccountEmailForm mode="forgot-password" />
      </div>
    </div>
  );
}
