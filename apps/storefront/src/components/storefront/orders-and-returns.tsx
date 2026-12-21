"use client";

import { useState } from "react";
import { MyOrders } from "@/components/storefront/my-orders";
import { AccountReturns } from "@/components/storefront/account-returns";

const tabs = [
  { id: "orders", label: "Orders" },
  { id: "returns", label: "Returns" },
] as const;

export function OrdersAndReturns() {
  const [tab, setTab] = useState<(typeof tabs)[number]["id"]>("orders");
  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Orders and returns"
        className="flex gap-6 border-b border-[#e5e2da]"
      >
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`panel-${item.id}`}
            onClick={() => setTab(item.id)}
            className={`-mb-px border-b-2 pb-3 text-sm font-medium ${
              tab === item.id
                ? "border-[#a67c00] text-[#a67c00]"
                : "border-transparent text-[#111]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "orders" ? (
          <MyOrders onReturn={() => setTab("returns")} />
        ) : (
          <AccountReturns />
        )}
      </div>
    </div>
  );
}
