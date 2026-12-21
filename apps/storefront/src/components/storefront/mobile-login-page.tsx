import Image from "next/image";
import Link from "next/link";
import { MobileAuthForm } from "@/components/storefront/mobile-auth-form";
import { SocialAuthButtons } from "@/components/storefront/social-auth-buttons";

export function MobileLoginPage({
  fromCheckout = false,
  existingSession = false,
  socialResult,
}: {
  fromCheckout?: boolean;
  existingSession?: boolean;
  socialResult?: string;
}) {
  return (
    <div className="mx-auto max-w-[1100px] px-4 py-8 sm:px-8 sm:py-12">
      <div className="grid overflow-hidden bg-white shadow-lg md:grid-cols-2">
        <div className="relative hidden min-h-[620px] bg-[#f0dfc5] md:block">
          <Image
            src="/banners/about-sbs-model.png"
            alt=""
            fill
            priority
            sizes="(min-width: 768px) 50vw, 0px"
            className="object-cover object-top"
          />
        </div>
        <section className="flex flex-col justify-center px-6 py-10 sm:px-12">
          <Link
            href="/"
            aria-label="Sheetal home"
            className="mx-auto flex flex-col items-center text-[#a47b28]"
          >
            <span className="font-[var(--font-heading)] text-3xl italic leading-7">
              S
            </span>
            <span className="font-[var(--font-heading)] text-[9px] italic">
              Studio By Sheetal
            </span>
          </Link>
          <h1 className="mt-10 font-[var(--font-heading)] text-3xl text-[#252a2b]">
            Login or Signup
          </h1>
          <p className="mt-3 text-sm text-[#66675f]">
            Sign in or create an account with your mobile number or a social account.
          </p>
          {existingSession && (
            <p role="status" className="mt-3 text-sm text-[#765522]">
              A customer account is required. Signing in here will replace the existing
              admin or staff login in this browser.
            </p>
          )}
          <div className="mt-6">
            <MobileAuthForm mode="login" returnTo={fromCheckout ? "/checkout" : "/account"} />
          </div>
          <div className="my-5 flex items-center gap-3 text-xs text-[#77776f]">
            <span className="h-px flex-1 bg-[#e6e3dd]" /> OR <span className="h-px flex-1 bg-[#e6e3dd]" />
          </div>
          <SocialAuthButtons mode="login" returnTo={fromCheckout ? "checkout" : "account"} result={socialResult} />
          <p className="mt-6 text-xs leading-5 text-[#77776f]">
            To use an existing email account,{" "}
            <Link href="/login/email" className="underline">sign in to your account</Link>{" "}
            and link your preferred sign-in method first.
          </p>
          <Link href="/contact" className="mt-5 text-sm text-[#765522] underline">
            Have trouble logging in? Get help
          </Link>
          <Link href={fromCheckout ? "/cart" : "/"} className="mt-4 text-sm text-[#765522] underline">
            {fromCheckout ? "Back to bag" : "Back to shop"}
          </Link>
        </section>
      </div>
    </div>
  );
}
