"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export type AppliedCoupon = {
  code: string;
  name: string | null;
  type: "PERCENTAGE" | "FIXED_AMOUNT" | "BUY_ONE_GET_ONE";
  amount: number;
};

type CouponState = {
  coupon: AppliedCoupon | null;
  setCoupon: (coupon: AppliedCoupon | null) => void;
};

export const useCouponStore = create<CouponState>()(
  persist(
    (set) => ({
      coupon: null,
      setCoupon: (coupon) => set({ coupon }),
    }),
    {
      name: "sheetal-coupon",
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
