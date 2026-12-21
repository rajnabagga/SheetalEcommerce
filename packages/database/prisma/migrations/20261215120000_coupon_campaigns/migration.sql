-- CreateEnum
CREATE TYPE "coupon_scope" AS ENUM ('ALL', 'CATEGORY');

-- CreateEnum
CREATE TYPE "coupon_payment_mode" AS ENUM ('BOTH', 'PREPAID', 'COD');

-- AlterEnum
ALTER TYPE "coupon_type" ADD VALUE 'BUY_ONE_GET_ONE';

-- AlterTable
ALTER TABLE "coupons"
  ADD COLUMN "name" VARCHAR(180),
  ADD COLUMN "scope" "coupon_scope" NOT NULL DEFAULT 'ALL',
  ADD COLUMN "category_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  ADD COLUMN "payment_mode" "coupon_payment_mode" NOT NULL DEFAULT 'BOTH';
