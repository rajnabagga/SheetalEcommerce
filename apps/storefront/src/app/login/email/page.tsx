import { AuthForm } from "@/components/storefront/auth-form";
import { PageIntro } from "@/components/storefront/page-intro";

export default function EmailLoginPage() {
  return (
    <div className="mx-auto max-w-[900px] px-5 py-10 sm:px-8 sm:py-14">
      <PageIntro
        align="center"
        eyebrow="Good to see you"
        title="Welcome back."
        description="Sign in to find your orders, saved pieces, and account details."
      />
      <div className="mt-8">
        <AuthForm mode="login" />
      </div>
    </div>
  );
}
