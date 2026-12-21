import { PasswordResetForm } from "@/components/storefront/password-reset-form";
import { PageIntro } from "@/components/storefront/page-intro";

export default function ResetPasswordPage() {
  return (
    <div className="mx-auto max-w-[900px] px-5 py-10 sm:px-8 sm:py-14">
      <PageIntro
        align="center"
        eyebrow="Account recovery"
        title="Choose a new password."
        description="Reset links are private, single-use, and expire after one hour."
      />
      <div className="mt-8">
        <PasswordResetForm />
      </div>
    </div>
  );
}
