import React from "react";
import { AboutSbsSection } from "@/components/storefront/home/about-sbs-section";
import { Articles } from "@/components/storefront/home/articles";
import { CategoryCarousel } from "@/components/storefront/home/category-carousel";
import { CollectionPromotion } from "@/components/storefront/home/collection-promotion";
import { HeroBannerCarousel } from "@/components/storefront/home/hero-banner-carousel";
import { InstagramDiaries } from "@/components/storefront/home/instagram-diaries";
import { NewArrivalsSection } from "@/components/storefront/home/new-arrivals-section";
import { Testimonials } from "@/components/storefront/home/testimonials";
import { TrendingSection } from "@/components/storefront/home/trending-section";
import { homepageVisibilitySchema, type HomepageVisibility } from "@/lib/homepage-visibility";
import { apiGet } from "@/lib/storefront-api";

export function HomepageSections({ visibility }: { visibility: HomepageVisibility }) {
  return (
    <>
      {visibility.heroBanner && <HeroBannerCarousel />}
      {visibility.aboutSbs && <AboutSbsSection />}
      {visibility.hiddenBeauty && <CategoryCarousel />}
      {visibility.trending && <TrendingSection />}
      {visibility.newArrivals && <NewArrivalsSection />}
      {visibility.collections && <TrendingSection collection />}
      {visibility.collectionPromotion && <CollectionPromotion />}
      {visibility.instagramDiaries && <InstagramDiaries />}
      {visibility.testimonials && <Testimonials />}
      {visibility.articles && <Articles />}
    </>
  );
}

export async function Homepage() {
  let visibility: HomepageVisibility;
  try {
    visibility = homepageVisibilitySchema.parse(
      await apiGet<unknown>("/homepage-visibility"),
    );
  } catch (error) {
    console.error("Could not load homepage visibility settings:", error);
    return (
      <p role="alert" className="px-5 py-12 text-center text-sm text-rose-700">
        Homepage sections could not be loaded. Please try again later.
      </p>
    );
  }
  return <HomepageSections visibility={visibility} />;
}
