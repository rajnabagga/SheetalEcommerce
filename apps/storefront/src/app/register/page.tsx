import { AuthForm } from "@/components/storefront/auth-form";
import { PageIntro } from "@/components/storefront/page-intro";

export default function RegisterPage() {
  return (
    <div className="mx-auto max-w-[900px] px-5 py-10 sm:px-8 sm:py-14">
      <PageIntro
        align="center"
        eyebrow="A little more personal"
        title="Make yourself at home."
        description="Create an account to keep your order history and favorite pieces close."
      />
      <div className="mt-8">
        <AuthForm mode="register" />
      </div>
    </div>
  );
}
