"use client";

import Link from "next/link";
import { useAccount, displayName } from "@/components/storefront/account-shell";

export function ProfileDetails() {
  const { user } = useAccount();
  const rows = [
    ["Full name", displayName(user)],
    ["Email ID", user.email ?? "Not added"],
    ["Mobile number", user.phone ?? "Not added"],
    ["Email verified", user.emailVerifiedAt ? "Yes" : "No"],
    [
      "Member since",
      user.createdAt ? new Date(user.createdAt).toLocaleDateString() : "—",
    ],
  ];
  return (
    <div>
      <dl className="divide-y divide-[#e5e2da] border border-[#e5e2da] bg-white">
        {rows.map(([label, value]) => (
          <div key={label} className="grid gap-1 px-5 py-4 sm:grid-cols-[200px_1fr]">
            <dt className="text-sm text-[#6b7280]">{label}</dt>
            <dd className="break-words text-[#111]">{value}</dd>
          </div>
        ))}
      </dl>
      <Link
        href="/my-account/edit-profile"
        className="mt-5 inline-block border border-[#35483a] px-5 py-3 text-sm"
      >
        Edit Profile
      </Link>
    </div>
  );
}
