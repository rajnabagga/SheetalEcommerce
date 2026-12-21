import type { CartItem } from "./cart-store";

export function calculateCartTotals(items: CartItem[]) {
  return items.reduce(
    (totals, item) => {
      const price = Math.round(item.product.price * 100);
      const mrp = Math.round(
        Math.max(
          item.product.price,
          item.product.compareAtPrice ?? item.product.price,
        ) * 100,
      );
      return {
        subtotalPaise: totals.subtotalPaise + price * item.quantity,
        mrpPaise: totals.mrpPaise + mrp * item.quantity,
        itemCount: totals.itemCount + item.quantity,
      };
    },
    { subtotalPaise: 0, mrpPaise: 0, itemCount: 0 },
  );
}
