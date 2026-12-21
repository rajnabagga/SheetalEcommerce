import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
        pathname: "/**",
      },
    ],
  },
  transpilePackages: [
    "@sheetal/shared",
    "@sheetal/types",
    "@sheetal/ui",
    "@sheetal/validation",
  ],
};

export default nextConfig;
