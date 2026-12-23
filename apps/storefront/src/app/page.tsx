import localFont from "next/font/local";
import { Homepage } from "@/components/storefront/homepage";

export const dynamic = "force-dynamic";

const headingFont = localFont({
  src: "./fonts/Belleza-Regular.ttf",
  variable: "--font-home-heading",
  weight: "400",
  display: "swap",
});

export default function HomePage() {
  return (
    <div className={`homepage ${headingFont.variable}`}>
      <Homepage />
    </div>
  );
}
