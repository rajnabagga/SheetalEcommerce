import { redirect } from "next/navigation";

export default function CheckoutRegisterPage() {
  redirect("/login?next=checkout");
}
