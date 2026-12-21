import Link from "next/link";
import Image from "next/image";
import { ShieldCheck } from "lucide-react";

export type CheckoutStep = "bag" | "address" | "payment";

export function CheckoutHeader({ step }: { step: CheckoutStep }) {
  const steps: { id: CheckoutStep; label: string }[] = [
    { id: "bag", label: "Bag" },
    { id: "address", label: "Address" },
    { id: "payment", label: "Payment" },
  ];

  return (
    <header className="border-b border-[#e9e5db] bg-[#faf9f7]">
      <div className="mx-auto flex min-h-20 max-w-[1440px] flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-4 sm:px-8">
        <Link
          href="/"
          aria-label="Sheetal home"
          className="block w-20 shrink-0 sm:w-24"
        >
          <Image
            src="/logo.png"
            alt=""
            width={350}
            height={289}
            className="h-auto w-full"
          />
        </Link>
        <nav
          aria-label="Checkout progress"
          className="order-3 w-full sm:order-none sm:w-auto"
        >
          <ol className="flex items-center justify-center text-[11px] font-medium uppercase tracking-wide sm:text-sm">
            {steps.map((item, index) => (
              <li key={item.id} className="flex items-center">
                {index > 0 && (
                  <span
                    aria-hidden="true"
                    className="mx-2 w-6 border-t border-dashed border-[#c7a86c] sm:mx-3 sm:w-12"
                  />
                )}
                <span
                  aria-current={step === item.id ? "step" : undefined}
                  className={step === item.id ? "text-[#23955c]" : "text-[#343530]"}
                >
                  {item.label}
                </span>
              </li>
            ))}
          </ol>
        </nav>
        <div className="flex items-center gap-2 text-xs font-semibold uppercase text-[#505544] sm:w-36 sm:justify-end">
          <ShieldCheck size={23} className="text-[#83774c]" aria-hidden="true" />
          Secure checkout
        </div>
      </div>
    </header>
  );
}
