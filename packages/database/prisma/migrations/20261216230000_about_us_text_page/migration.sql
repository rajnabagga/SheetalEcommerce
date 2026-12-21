INSERT INTO "text_pages" ("id", "slug", "title", "content_html", "is_published", "created_at", "updated_at")
VALUES (
    gen_random_uuid(),
    'about-us',
    'About us',
    '<p>Studio By Sheetal is a designer studio passionate about timeless elegance. Sheetal crafts sarees, suits, and Indo-Western outfits with meticulous attention to detail, luxurious fabrics, and contemporary flair. Each piece blends traditional charm with modern silhouettes, tailored to celebrate individuality.</p>',
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
)
ON CONFLICT ("slug") DO NOTHING;
