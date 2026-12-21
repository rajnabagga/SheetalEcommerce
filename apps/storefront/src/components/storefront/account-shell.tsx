"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { z } from "zod";
import { apiGet, StorefrontApiError } from "@/lib/storefront-api";

const accountUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().nullable(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  phone: z.string().nullable(),
  emailVerifiedAt: z.string().nullable().optional(),
  createdAt: z.string().optional(),
  roles: z.array(z.object({ role: z.object({ key: z.string() }) })),
});

export type AccountUser = z.infer<typeof accountUserSchema>;

type AccountContextValue = { user: AccountUser; refresh: () => Promise<void> };

const AccountContext = createContext<AccountContextValue | null>(null);

export function useAccount() {
  const value = useContext(AccountContext);
  if (!value) throw new Error("useAccount must be used inside AccountShell.");
  return value;
}

export function displayName(user: AccountUser) {
  return (
    [user.firstName, user.lastName].filter(Boolean).join(" ") ||
    user.email ||
    "Customer"
  );
}

const navGroups = [
  { links: [{ label: "Overview", href: "/my-account" }] },
  {
    heading: "Orders",
    links: [{ label: "Orders & Returns", href: "/my-account/orders" }],
  },
  {
    heading: "Account",
    links: [
      { label: "Profile", href: "/my-account/profile" },
      { label: "Edit Profile", href: "/my-account/edit-profile" },
      { label: "Saved Cards", href: "/my-account/saved-cards" },
      { label: "Addresses", href: "/my-account/addresses" },
    ],
  },
  {
    heading: "Legal",
    links: [
      { label: "Terms Of Use", href: "/my-account/terms-of-use" },
      { label: "Privacy Center", href: "/my-account/privacy-center" },
    ],
  },
];

const publicPaths = ["/my-account/terms-of-use", "/my-account/privacy-center"];

function isActive(pathname: string, href: string) {
  return href === "/my-account"
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`);
}

function Initials({ user }: { user: AccountUser }) {
  const letters = [user.firstName, user.lastName]
    .filter(Boolean)
    .map((part) => part![0])
    .join("");
  return (
    <span
      aria-hidden="true"
      className="flex size-20 shrink-0 items-center justify-center rounded-full border border-[#d9d4c6] bg-[#35483a] text-2xl font-medium uppercase text-white"
    >
      {letters || (user.email?.[0] ?? "S")}
    </span>
  );
}

export function AccountShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = useState<AccountUser | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "signed-out" | "error">(
    "loading",
  );

  const load = useCallback(async () => {
    try {
      const parsed = accountUserSchema.safeParse(await apiGet<unknown>("/auth/me"));
      if (!parsed.success) throw new Error("Invalid account response.");
      setUser(parsed.data);
      setStatus("ready");
    } catch (caught) {
      setUser(null);
      setStatus(
        caught instanceof StorefrontApiError && caught.status === 401
          ? "signed-out"
          : "error",
      );
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const value = useMemo(() => (user ? { user, refresh: load } : null), [user, load]);
  const isPublic = publicPaths.includes(pathname);

  let content: ReactNode;
  if (value) {
    content = children;
  } else if (isPublic) {
    content = children;
  } else if (status === "loading") {
    content = <p role="status">Loading your account…</p>;
  } else if (status === "signed-out") {
    content = (
      <div className="space-y-4" role="status">
        <p>Sign in to see your account.</p>
        <Link
          className="inline-block border border-[#35483a] px-5 py-3 text-sm"
          href="/login"
        >
          Sign in
        </Link>
      </div>
    );
  } else {
    content = (
      <div className="space-y-4" role="alert">
        <p>Your account could not be loaded.</p>
        <button
          type="button"
          className="border border-[#35483a] px-5 py-3 text-sm"
          onClick={() => {
            setStatus("loading");
            void load();
          }}
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="bg-[#fafafa]">
      <div className="mx-auto max-w-[1320px] px-5 py-10 sm:px-8 lg:px-12 lg:py-14">
        <header className="flex min-h-24 flex-wrap items-center gap-5 border-b border-[#e5e2da] pb-6">
          {user ? <Initials user={user} /> : null}
          <div>
            <h1 className="text-2xl font-semibold uppercase tracking-wide text-[#111]">
              Account
            </h1>
            {user && (
              <>
                <p className="mt-1 text-[#222]">
                  {displayName(user)}
                  {user.email && (
                    <>
                      <span className="ml-5 font-semibold">Email ID:</span>
                      <span className="ml-3">{user.email}</span>
                    </>
                  )}
                </p>
                <Link
                  href="/my-account/edit-profile"
                  className="mt-3 inline-block border border-[#e5e2da] bg-white px-3 py-1.5 text-sm hover:border-[#35483a]"
                >
                  Edit Profile
                </Link>
              </>
            )}
          </div>
        </header>
        <div className="mt-6 grid gap-8 lg:grid-cols-[280px_1fr] lg:gap-12">
          <nav aria-label="Account navigation">
            {navGroups.map((group, index) => (
              <div
                key={group.heading ?? "overview"}
                className={index === 0 ? "pb-4" : "border-t border-[#e5e2da] py-4"}
              >
                {group.heading && (
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#6b7280]">
                    {group.heading}
                  </p>
                )}
                <ul className="space-y-1">
                  {group.links.map((link) => {
                    const active = isActive(pathname, link.href);
                    return (
                      <li key={link.href}>
                        <Link
                          href={link.href}
                          aria-current={active ? "page" : undefined}
                          className={`block py-2 text-[17px] ${
                            active
                              ? "font-semibold text-[#a67c00]"
                              : "text-[#111] hover:text-[#a67c00]"
                          }`}
                        >
                          {link.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>
          <main className="min-w-0 pb-10">
            {value ? (
              <AccountContext.Provider value={value}>{content}</AccountContext.Provider>
            ) : (
              content
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
