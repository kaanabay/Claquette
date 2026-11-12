-- Music: albums (EPs and singles among them) and songs, from Apple Music (iTunes Search API).
-- Reference data only, no user data is touched. The listening types sit after books; podcasts,
-- games and "other" move down one place each.
INSERT INTO "media_types" ("slug", "label", "icon", "creator_label", "sort_order") VALUES
  ('album', 'Albüm', '💿', 'Sanatçı', 4),
  ('song', 'Şarkı', '🎵', 'Sanatçı', 5)
ON CONFLICT ("slug") DO NOTHING;--> statement-breakpoint
UPDATE "media_types" SET "sort_order" = 6 WHERE "slug" = 'podcast';--> statement-breakpoint
UPDATE "media_types" SET "sort_order" = 7 WHERE "slug" = 'game';--> statement-breakpoint
UPDATE "media_types" SET "sort_order" = 8 WHERE "slug" = 'other';
