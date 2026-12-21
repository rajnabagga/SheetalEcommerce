import { notFound } from "next/navigation";
import { ArticlesManagement } from "@/components/admin/articles-management";
import { AppointmentsManagement } from "@/components/admin/appointments-management";
import { BannerManagement } from "@/components/admin/banner-management";
import { CategoryManagement } from "@/components/admin/category-management";
import { CartReminderManagement } from "@/components/admin/cart-reminder-management";
import { ColorManagement } from "@/components/admin/color-management";
import { CheckoutChargesManagement } from "@/components/admin/checkout-charges-management";
import { CouponManagement } from "@/components/admin/coupon-management";
import { CustomerManagement } from "@/components/admin/customer-management";
import { FooterManagement } from "@/components/admin/footer-management";
import { GstManagement } from "@/components/admin/gst-management";
import { HomepagePromotionManagement } from "@/components/admin/homepage-promotion-management";
import { HomepageVisibilityManagement } from "@/components/admin/homepage-visibility-management";
import { InstagramDiariesManagement } from "@/components/admin/instagram-diaries-management";
import { InventoryManagement } from "@/components/admin/inventory-management";
import { LowStockManagement } from "@/components/admin/low-stock-management";
import { ModuleManagement } from "@/components/admin/module-management";
import { NavigationManagement } from "@/components/admin/navigation-management";
import { NewsletterManagement } from "@/components/admin/newsletter-management";
import { OrderManagement } from "@/components/admin/order-management";
import { PaymentManagement } from "@/components/admin/payment-management";
import { ProductManagement } from "@/components/admin/product-management";
import { ReviewList } from "@/components/admin/review-list";
import { ReportsManagement } from "@/components/admin/reports-management";
import { ReturnsManagement } from "@/components/admin/returns-management";
import { ShippingManagement } from "@/components/admin/shipping-management";
import { SizeChartManagement } from "@/components/admin/size-chart-management";
import { TextPagesManagement } from "@/components/admin/text-pages-management";
import { TestimonialsManagement } from "@/components/admin/testimonials-management";
import { TopInfoBannerManagement } from "@/components/admin/top-info-banner-management";
import { StaffManagement } from "@/components/admin/staff-management";
import { RolesManagement } from "@/components/admin/roles-management";
import { moduleDefinitions } from "@/lib/admin-data";

export default async function AdminModulePage({
  params,
}: {
  params: Promise<{ segments: string[] }>;
}) {
  const { segments } = await params;
  if (segments.length !== 1) notFound();

  const moduleDefinition = Object.values(moduleDefinitions).find(
    (definition) => definition.href === `/${segments[0]}`,
  );
  if (!moduleDefinition) notFound();

  if (moduleDefinition.key === "products") return <ProductManagement />;
  if (moduleDefinition.key === "colors") return <ColorManagement />;
  if (moduleDefinition.key === "inventory") return <InventoryManagement />;
  if (moduleDefinition.key === "orders") return <OrderManagement />;
  if (moduleDefinition.key === "payments") return <PaymentManagement />;
  if (moduleDefinition.key === "shipping") return <ShippingManagement />;
  if (moduleDefinition.key === "returns") return <ReturnsManagement />;
  if (moduleDefinition.key === "reports") return <ReportsManagement />;
  if (moduleDefinition.key === "customers") return <CustomerManagement />;
  if (moduleDefinition.key === "users") return <StaffManagement />;
  if (moduleDefinition.key === "roles") return <RolesManagement />;
  if (moduleDefinition.key === "appointments") return <AppointmentsManagement />;
  if (moduleDefinition.key === "newsletter") return <NewsletterManagement />;
  if (moduleDefinition.key === "reviews") return <ReviewList />;
  if (moduleDefinition.key === "banners") return <BannerManagement />;
  if (moduleDefinition.key === "categories") return <CategoryManagement />;
  if (moduleDefinition.key === "size-charts") return <SizeChartManagement />;
  if (moduleDefinition.key === "text-pages") return <TextPagesManagement />;
  if (moduleDefinition.key === "navigation") return <NavigationManagement />;
  if (moduleDefinition.key === "coupons") return <CouponManagement />;
  if (moduleDefinition.key === "settings") {
    return (
      <>
        <CheckoutChargesManagement />
        <CartReminderManagement />
        <LowStockManagement />
        <GstManagement />
        <FooterManagement />
      </>
    );
  }
  if (moduleDefinition.key === "homepage") {
    return (
      <>
        <HomepageVisibilityManagement />
        <TopInfoBannerManagement />
        <HomepagePromotionManagement />
        <InstagramDiariesManagement />
        <TestimonialsManagement />
        <ArticlesManagement />
      </>
    );
  }
  return (
    <ModuleManagement key={moduleDefinition.key} moduleKey={moduleDefinition.key} />
  );
}
