export type AdminIconName =
  | "dashboard"
  | "products"
  | "colors"
  | "categories"
  | "brands"
  | "inventory"
  | "orders"
  | "customers"
  | "coupons"
  | "discounts"
  | "reviews"
  | "payments"
  | "shipping"
  | "returns"
  | "refunds"
  | "banners"
  | "homepage"
  | "reports"
  | "users"
  | "roles"
  | "settings"
  | "search"
  | "bell"
  | "menu"
  | "close"
  | "plus"
  | "chevron"
  | "more"
  | "filter"
  | "download"
  | "calendar"
  | "arrow-up"
  | "arrow-down"
  | "external"
  | "edit"
  | "trash"
  | "eye"
  | "check"
  | "clock"
  | "package"
  | "dollar"
  | "users-small"
  | "image"
  | "star"
  | "truck"
  | "refresh"
  | "shield"
  | "chart"
  | "pages";

export type AdminModuleKey =
  | "newsletter"
  | "appointments"
  | "products"
  | "colors"
  | "categories"
  | "brands"
  | "inventory"
  | "orders"
  | "customers"
  | "coupons"
  | "discounts"
  | "reviews"
  | "payments"
  | "shipping"
  | "returns"
  | "refunds"
  | "banners"
  | "homepage"
  | "reports"
  | "users"
  | "roles"
  | "size-charts"
  | "navigation"
  | "text-pages"
  | "settings";

export type AdminModuleDefinition = {
  key: AdminModuleKey;
  href: string;
  label: string;
  description: string;
  entity: string;
};

export type ProductRecord = {
  id: string;
  name: string;
  sku: string;
  category: string;
  brand: string;
  price: number;
  compareAt: number;
  stock: number;
  status: "Active" | "Draft" | "Archived";
  imageTone: string;
  imageCount: number;
  variants: string[];
  metaTitle: string;
  metaDescription: string;
  isTrending?: boolean;
  isNewArrival?: boolean;
  isCollection?: boolean;
};

export const navigationGroups: {
  label: string;
  items: { label: string; href: string; icon: AdminIconName }[];
}[] = [
  {
    label: "Workspace",
    items: [{ label: "Dashboard", href: "/", icon: "dashboard" }],
  },
  {
    label: "Catalog",
    items: [
      { label: "Products", href: "/products", icon: "products" },
      { label: "Colors", href: "/colors", icon: "colors" },
      { label: "Categories", href: "/categories", icon: "categories" },
      { label: "Brands", href: "/brands", icon: "brands" },
      { label: "Inventory", href: "/inventory", icon: "inventory" },
    ],
  },
  {
    label: "Sales",
    items: [
      { label: "Orders", href: "/orders", icon: "orders" },
      { label: "Coupons", href: "/coupons", icon: "coupons" },
      { label: "Customers", href: "/customers", icon: "customers" },
      { label: "Appointments", href: "/appointments", icon: "calendar" },
      { label: "Payments", href: "/payments", icon: "payments" },
      { label: "Shipping", href: "/shipping", icon: "shipping" },
      { label: "Returns", href: "/returns", icon: "returns" },
      { label: "Refunds", href: "/refunds", icon: "refunds" },
    ],
  },
  {
    label: "Growth",
    items: [
      { label: "Discounts", href: "/discounts", icon: "discounts" },
      { label: "Reviews", href: "/reviews", icon: "reviews" },
      { label: "Reports", href: "/reports", icon: "reports" },
      { label: "Newsletter subscribers", href: "/newsletter", icon: "customers" },
    ],
  },
  {
    label: "Storefront",
    items: [
      { label: "Banners", href: "/banners", icon: "banners" },
      { label: "Homepage", href: "/homepage", icon: "homepage" },
      { label: "Text pages", href: "/text-pages", icon: "pages" },
    ],
  },
  {
    label: "Administration",
    items: [
      { label: "User management", href: "/users", icon: "users" },
      { label: "Roles & permissions", href: "/roles", icon: "roles" },
      { label: "Navbar & Footer", href: "/navigation", icon: "categories" },
      { label: "Size charts", href: "/size-charts", icon: "chart" },
      { label: "Website settings", href: "/settings", icon: "settings" },
    ],
  },
];

export const moduleDefinitions: Record<AdminModuleKey, AdminModuleDefinition> = {
  newsletter: {
    key: "newsletter",
    href: "/newsletter",
    label: "Newsletter subscribers",
    description: "View newsletter subscriptions and confirmation status.",
    entity: "subscriber",
  },
  appointments: {
    key: "appointments",
    href: "/appointments",
    label: "Appointments",
    description: "Review customization appointment requests and notify customers.",
    entity: "appointment",
  },
  products: {
    key: "products",
    href: "/products",
    label: "Products",
    description: "Create, organize, and keep every product detail up to date.",
    entity: "product",
  },
  colors: {
    key: "colors",
    href: "/colors",
    label: "Colors",
    description: "Manage colors and swatches for product variants.",
    entity: "color",
  },
  categories: {
    key: "categories",
    href: "/categories",
    label: "Categories",
    description: "Organize your products into clear, easy-to-shop groups.",
    entity: "category",
  },
  brands: {
    key: "brands",
    href: "/brands",
    label: "Brands",
    description: "Manage the labels and makers in your product catalog.",
    entity: "brand",
  },
  inventory: {
    key: "inventory",
    href: "/inventory",
    label: "Inventory",
    description: "Keep stock levels healthy and spot items that need attention.",
    entity: "stock item",
  },
  orders: {
    key: "orders",
    href: "/orders",
    label: "Orders",
    description: "Review order details, payment, fulfillment, and refunds.",
    entity: "order",
  },
  customers: {
    key: "customers",
    href: "/customers",
    label: "Customers",
    description: "Understand your community and manage customer accounts.",
    entity: "customer",
  },
  coupons: {
    key: "coupons",
    href: "/coupons",
    label: "Coupons",
    description: "Create promotional codes and set clear redemption rules.",
    entity: "coupon",
  },
  discounts: {
    key: "discounts",
    href: "/discounts",
    label: "Discounts",
    description: "Manage automatic product and collection pricing offers.",
    entity: "discount",
  },
  reviews: {
    key: "reviews",
    href: "/reviews",
    label: "Reviews",
    description: "Read customer feedback and keep product reviews helpful.",
    entity: "review",
  },
  payments: {
    key: "payments",
    href: "/payments",
    label: "Payments",
    description: "Review captured payments, settlements, and exceptions.",
    entity: "payment",
  },
  shipping: {
    key: "shipping",
    href: "/shipping",
    label: "Shipping",
    description: "Track fulfillment progress and manage shipment hand-offs.",
    entity: "shipment",
  },
  returns: {
    key: "returns",
    href: "/returns",
    label: "Returns",
    description: "Review return requests and keep each resolution on track.",
    entity: "return request",
  },
  refunds: {
    key: "refunds",
    href: "/refunds",
    label: "Refunds",
    description: "Track requested, processing, and completed customer refunds.",
    entity: "refund",
  },
  banners: {
    key: "banners",
    href: "/banners",
    label: "Banners",
    description: "Schedule campaign artwork and storefront promotional messages.",
    entity: "banner",
  },
  homepage: {
    key: "homepage",
    href: "/homepage",
    label: "Homepage management",
    description: "Arrange the sections and stories shown on your storefront.",
    entity: "homepage section",
  },
  reports: {
    key: "reports",
    href: "/reports",
    label: "Reports",
    description: "Explore revenue, orders, products, and customer performance.",
    entity: "report",
  },
  users: {
    key: "users",
    href: "/users",
    label: "User management",
    description: "Invite teammates and manage secure admin access.",
    entity: "team member",
  },
  roles: {
    key: "roles",
    href: "/roles",
    label: "Roles & permissions",
    description: "Set clear responsibilities for each team role.",
    entity: "role",
  },
  "size-charts": {
    key: "size-charts",
    href: "/size-charts",
    label: "Size charts",
    description: "Create reusable size charts for categories.",
    entity: "size chart",
  },
  "navigation": {
    key: "navigation",
    href: "/navigation",
    label: "Navbar & Footer",
    description: "Show, hide and reorder the header and footer menus.",
    entity: "menu",
  },
  "text-pages": {
    key: "text-pages",
    href: "/text-pages",
    label: "Text pages",
    description: "Write and publish pages such as terms, privacy and shipping policy.",
    entity: "text page",
  },
  settings: {
    key: "settings",
    href: "/settings",
    label: "Website settings",
    description: "Manage the store identity, locale, and customer-facing details.",
    entity: "setting",
  },
};
