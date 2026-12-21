import { Heart, RotateCcw, Sparkles, Truck } from "lucide-react";

const benefits = [
  { icon: Truck, label: "Free shipping over ₹2,500" },
  { icon: Sparkles, label: "Made to be lived in" },
  { icon: RotateCcw, label: "Easy 7-day returns" },
  { icon: Heart, label: "A little more considered" },
];

export function BenefitsStrip() {
  return (
    <section className="border-y border-[#e5e2da] bg-[#f3f1eb]">
      <div className="mx-auto grid max-w-[1440px] grid-cols-2 divide-x divide-y divide-[#e3dfd6] sm:grid-cols-4 sm:divide-y-0">
        {benefits.map(({ icon: Icon, label }) => (
          <div
            className="flex items-center justify-center gap-3 px-3 py-5 sm:py-6"
            key={label}
          >
            <Icon size={17} strokeWidth={1.5} className="text-[#67735e]" />
            <span className="text-[9px] font-medium uppercase tracking-[0.1em] text-[#55574f] sm:text-[10px]">
              {label}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
