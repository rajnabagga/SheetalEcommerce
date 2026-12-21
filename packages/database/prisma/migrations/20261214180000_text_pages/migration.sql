CREATE TABLE "text_pages" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "title" VARCHAR(180) NOT NULL,
    "content_html" TEXT NOT NULL,
    "is_published" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "text_pages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "text_pages_slug_key" ON "text_pages"("slug");
CREATE INDEX "text_pages_is_published_title_idx" ON "text_pages"("is_published", "title");
