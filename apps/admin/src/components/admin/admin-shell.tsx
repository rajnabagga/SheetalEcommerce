"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/admin/icon";
import { navigationGroups } from "@/lib/admin-data";
import { getAuthData, postAuthData } from "@/lib/auth-client";

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [admin, setAdmin] = useState<{
    firstName: string | null;
    lastName: string | null;
    email: string;
  } | null>(null);
  const [verifiedPath, setVerifiedPath] = useState<string | null>(null);
  const [logoutError, setLogoutError] = useState("");

  useEffect(() => {
    if (pathname === "/login") return;
    let active = true;
    void getAuthData<{
      firstName: string | null;
      lastName: string | null;
      email: string;
      roles: { role: { key: string } }[];
    }>("/auth/me")
      .then((user) => {
        if (!active) return;
        const admin = user.roles.some(({ role }) => role.key === "ADMIN");
        const staff = user.roles.some(({ role }) => role.key === "STAFF") &&
          !user.roles.some(({ role }) => role.key === "CUSTOMER");
        if (!admin && !staff) {
          router.replace("/login");
          return;
        }
        setAdmin(user);
        setVerifiedPath(pathname);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [pathname, router]);

  async function signOut() {
    try {
      await postAuthData("/auth/logout");
      setAdmin(null);
      router.replace("/login");
    } catch (error) {
      setLogoutError(
        error instanceof Error ? error.message : "Could not sign out. Try again.",
      );
    }
  }

  const searchResults = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return [];
    return navigationGroups
      .flatMap((group) => group.items)
      .filter((item) => item.label.toLowerCase().includes(query))
      .slice(0, 5);
  }, [search]);

  if (pathname === "/login") return <>{children}</>;
  if (verifiedPath !== pathname || !admin) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f6f7f9] text-sm text-[#667085]">
        Checking administrator access…
      </main>
    );
  }
  const displayName =
    [admin.firstName, admin.lastName].filter(Boolean).join(" ") || admin.email;
  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="min-h-screen bg-[#f6f7f9] text-[#182334]">
      {mobileMenuOpen && (
        <button
          type="button"
          aria-label="Close navigation overlay"
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-30 bg-[#101828]/40 md:hidden"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[264px] flex-col border-r border-[#e7eaf0] bg-white transition-transform duration-200 md:translate-x-0 ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-[70px] shrink-0 items-center justify-between border-b border-[#edf0f4] px-5">
          <Link
            href="/"
            className="flex items-center gap-3"
            onClick={() => setMobileMenuOpen(false)}
          >
            <span className="flex size-9 items-center justify-center rounded-xl bg-[#283d32] text-[16px] font-semibold tracking-[-0.06em] text-white">
              s.
            </span>
            <span>
              <span className="block text-[17px] font-semibold tracking-[-0.045em] text-[#26372e]">
                sheetal
              </span>
              <span className="-mt-0.5 block text-[9px] font-semibold uppercase tracking-[0.17em] text-[#8a95a4]">
                commerce
              </span>
            </span>
          </Link>
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileMenuOpen(false)}
            className="flex size-8 items-center justify-center rounded-lg text-[#768195] hover:bg-[#f3f5f8] md:hidden"
          >
            <Icon name="close" size={17} />
          </button>
        </div>

        <nav
          aria-label="Admin navigation"
          className="flex-1 space-y-6 overflow-y-auto px-3 py-5"
        >
          {navigationGroups.map((group) => (
            <div key={group.label}>
              <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9aa4b2]">
                {group.label}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active =
                    item.href === "/"
                      ? pathname === "/"
                      : pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={`group flex h-10 items-center gap-3 rounded-lg px-3 text-[13px] font-medium transition-colors ${
                        active
                          ? "bg-[#edf3ef] text-[#2a4938]"
                          : "text-[#677487] hover:bg-[#f5f7f8] hover:text-[#26372e]"
                      }`}
                    >
                      <Icon
                        name={item.icon}
                        size={17}
                        className={active ? "text-[#3e7151]" : "text-[#8b96a5]"}
                      />
                      <span className="flex-1">{item.label}</span>
                      {active && (
                        <span className="size-1.5 rounded-full bg-[#50805f]" />
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="shrink-0 border-t border-[#edf0f4] p-3">
          <div className="flex items-center gap-3 rounded-xl bg-[#f7f8f9] p-3">
            <span className="flex size-9 items-center justify-center rounded-full bg-[#e7d8c6] text-[11px] font-semibold text-[#715538]">
              SB
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-[#344054]">
                {displayName}
              </p>
              <p className="truncate text-[10px] text-[#8792a2]">{admin.email}</p>
            </div>
            <Icon name="more" size={17} className="text-[#8c97a6]" />
          </div>
        </div>
      </aside>

      <div className="min-h-screen md:pl-[264px]">
        <header className="sticky top-0 z-20 flex h-[70px] items-center justify-between border-b border-[#e7eaf0] bg-white/95 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileMenuOpen(true)}
              className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-[#e6e9ef] text-[#647084] md:hidden"
            >
              <Icon name="menu" size={18} />
            </button>
            <div className="relative hidden w-[min(36vw,340px)] sm:block">
              <Icon
                name="search"
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3]"
              />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setSearch("");
                }}
                aria-label="Search admin pages"
                placeholder="Search pages..."
                className="h-10 w-full rounded-lg border border-[#e6e9ef] bg-[#fbfcfd] pl-9 pr-12 text-xs text-[#344054] outline-none transition focus:border-[#9bb6a1] focus:ring-3 focus:ring-[#e5efe8]"
              />
              <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-[#e6e9ef] bg-white px-1.5 py-0.5 text-[9px] font-medium text-[#98a2b3]">
                Ctrl K
              </kbd>
              {search && (
                <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-xl border border-[#e5e9ef] bg-white p-1.5 shadow-xl">
                  {searchResults.length ? (
                    searchResults.map((item) => (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setSearch("")}
                        className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs text-[#475467] hover:bg-[#f4f6f8]"
                      >
                        <Icon name={item.icon} size={15} className="text-[#7b8797]" />
                        {item.label}
                      </Link>
                    ))
                  ) : (
                    <p className="px-3 py-3 text-xs text-[#8792a2]">
                      No admin pages match “{search}”.
                    </p>
                  )}
                </div>
              )}
            </div>
            <span className="hidden text-xs text-[#98a2b3] lg:block">
              Store admin <span className="mx-1.5">/</span>{" "}
              <span className="capitalize text-[#596579]">
                {pathname === "/"
                  ? "Overview"
                  : pathname.split("/")[1]?.replaceAll("-", " ")}
              </span>
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {logoutError && (
              <p className="text-xs text-red-700" role="alert">
                {logoutError}
              </p>
            )}
            <span className="hidden text-[11px] text-[#8792a2] lg:block">
              Wednesday, December 2
            </span>
            <div className="relative">
              <button
                type="button"
                aria-label="Notifications"
                aria-expanded={notificationsOpen}
                onClick={() => setNotificationsOpen((open) => !open)}
                className="relative flex size-9 items-center justify-center rounded-lg border border-[#e6e9ef] text-[#647084] transition-colors hover:bg-[#f7f8fa]"
              >
                <Icon name="bell" size={17} />
                <span className="absolute right-[7px] top-[7px] size-1.5 rounded-full bg-[#d68c54] ring-2 ring-white" />
              </button>
              {notificationsOpen && (
                <div className="absolute right-0 top-[calc(100%+10px)] z-50 w-[min(320px,calc(100vw-32px))] rounded-xl border border-[#e5e9ef] bg-white p-4 shadow-xl">
                  <p className="text-sm font-semibold text-[#344054]">
                    You’re all caught up
                  </p>
                  <p className="mt-1 text-xs leading-5 text-[#8792a2]">
                    New orders, low-stock alerts, and customer updates will show up
                    here.
                  </p>
                </div>
              )}
            </div>
            <span className="hidden h-7 w-px bg-[#e8ebf0] sm:block" />
            <button
              type="button"
              onClick={() => void signOut()}
              className="flex items-center gap-2 rounded-lg py-1 pl-1 pr-1 sm:pr-2"
              aria-label={`Sign out ${displayName}`}
            >
              <span className="flex size-8 items-center justify-center rounded-full bg-[#e7d8c6] text-[10px] font-semibold text-[#715538]">
                {initials}
              </span>
              <span className="hidden text-left sm:block">
                <span className="block text-[11px] font-semibold text-[#344054]">
                  {displayName}
                </span>
                <span className="block text-[10px] text-[#8792a2]">Administrator</span>
              </span>
              <Icon
                name="arrow-down"
                size={14}
                className="hidden text-[#98a2b3] sm:block"
              />
            </button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 sm:py-8 lg:px-9">
          {children}
        </main>
      </div>
    </div>
  );
}
