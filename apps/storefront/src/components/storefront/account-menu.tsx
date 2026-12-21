"use client";

import { UserRound, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { useRef, useState } from "react";
import { z } from "zod";
import { apiGet, apiPost, StorefrontApiError } from "@/lib/storefront-api";

const accountSchema = z.object({ firstName: z.string().nullable() });
type AccountState =
  | { status: "loading" }
  | { status: "signed-out" }
  | { status: "signed-in"; firstName: string | null }
  | { status: "error" };

export function AccountMenu({ onOpen }: { onOpen: () => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [account, setAccount] = useState<AccountState>({ status: "loading" });
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [logoutSuccess, setLogoutSuccess] = useState(false);
  const requestId = useRef(0);

  async function checkAccount() {
    const current = ++requestId.current;
    setAccount({ status: "loading" });
    try {
      const user = accountSchema.parse(await apiGet<unknown>("/auth/me"));
      if (current === requestId.current) {
        setAccount({ status: "signed-in", firstName: user.firstName });
        setLogoutSuccess(false);
      }
    } catch (error) {
      if (current !== requestId.current) return;
      if (error instanceof StorefrontApiError && error.status === 401) {
        setAccount({ status: "signed-out" });
        setOpen(false);
        router.push("/login");
      } else {
        console.error("Could not check account session:", error);
        setAccount({ status: "error" });
      }
    }
  }

  async function logout() {
    ++requestId.current;
    setLoggingOut(true);
    setLogoutError("");
    setLogoutSuccess(false);
    try {
      await apiPost<void>("/auth/logout", {});
      setAccount({ status: "signed-out" });
      setOpen(false);
      setLogoutSuccess(true);
      router.replace("/");
      router.refresh();
    } catch (error) {
      console.error("Could not log out:", error);
      setLogoutError("Could not log out. Please try again.");
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <>
      <DropdownMenu.Root
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) {
            onOpen();
            if (!loggingOut) void checkAccount();
          } else {
            ++requestId.current;
          }
        }}
        modal={false}
      >
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label="Your account"
            className="flex size-9 items-center justify-center transition-colors hover:text-white focus-visible:outline focus-visible:outline-2 sm:size-10"
          >
            <UserRound size={20} strokeWidth={1.6} />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={10}
            collisionPadding={12}
            className="z-[100] w-60 max-w-[calc(100vw-24px)] border border-[#d6b85d] bg-[#1d3c2e] p-4 text-[#d0b767] shadow-xl outline-none"
          >
            {account.status === "loading" ? (
              <p role="status" className="px-3 py-2 text-sm">
                Checking account…
              </p>
            ) : account.status === "error" ? (
              <>
                <p role="alert" className="px-3 py-2 text-sm">
                  Account could not be loaded.
                </p>
                <DropdownMenu.Item
                  onSelect={(event) => {
                    event.preventDefault();
                    void checkAccount();
                  }}
                  className="cursor-pointer px-3 py-2 text-sm outline-none focus:bg-white/10"
                >
                  Try again
                </DropdownMenu.Item>
              </>
            ) : (
              <>
                <DropdownMenu.Label className="border-b border-white/20 px-3 pb-3 pt-1 text-base font-normal">
                  Hello,{" "}
                  {account.status === "signed-in"
                    ? account.firstName?.trim() || "Customer"
                    : "Guest"}
                </DropdownMenu.Label>
                <DropdownMenu.Item asChild>
                  <Link
                    href="/my-account"
                    className="block cursor-pointer px-3 py-2.5 text-base outline-none focus:bg-white/10"
                  >
                    My Account
                  </Link>
                </DropdownMenu.Item>
                {account.status === "signed-in" ? (
                  <DropdownMenu.Item
                    disabled={loggingOut}
                    onSelect={(event) => {
                      event.preventDefault();
                      void logout();
                    }}
                    className="cursor-pointer px-3 py-2.5 text-base outline-none focus:bg-white/10 data-[disabled]:opacity-50"
                  >
                    {loggingOut ? "Logging out…" : "Logout"}
                  </DropdownMenu.Item>
                ) : (
                  <DropdownMenu.Item asChild>
                    <Link
                      href="/login"
                      className="block cursor-pointer px-3 py-2.5 text-base outline-none focus:bg-white/10"
                    >
                      Sign in
                    </Link>
                  </DropdownMenu.Item>
                )}
                {logoutError && (
                  <p role="alert" className="px-3 py-2 text-sm text-[#ffe3a3]">
                    {logoutError}
                  </p>
                )}
              </>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {logoutSuccess && (
        <div className="fixed right-4 top-4 z-[110] flex max-w-[calc(100vw-2rem)] items-start gap-4 rounded-lg border border-[#d6b85d] bg-[#1d3c2e] px-5 py-4 text-sm text-white shadow-xl">
          <p role="status">You have been logged out successfully.</p>
          <button
            type="button"
            aria-label="Dismiss logout confirmation"
            onClick={() => setLogoutSuccess(false)}
            className="shrink-0 rounded text-[#d0b767] hover:text-white focus-visible:outline focus-visible:outline-2"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
