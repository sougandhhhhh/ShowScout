CREATE TABLE `site_meta` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `cities` ADD `latitude` real;--> statement-breakpoint
ALTER TABLE `cities` ADD `longitude` real;--> statement-breakpoint
ALTER TABLE `movies` ADD `external_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `movies_external_id_unique` ON `movies` (`external_id`);--> statement-breakpoint
ALTER TABLE `show_prices` ADD `status` text DEFAULT 'available';--> statement-breakpoint
ALTER TABLE `shows` ADD `show_hash` text;--> statement-breakpoint
ALTER TABLE `shows` ADD `start_ts` integer;--> statement-breakpoint
ALTER TABLE `shows` ADD `price_min` integer;--> statement-breakpoint
ALTER TABLE `shows` ADD `price_max` integer;--> statement-breakpoint
ALTER TABLE `shows` ADD `prices` text;--> statement-breakpoint
ALTER TABLE `shows` ADD `status` text;--> statement-breakpoint
ALTER TABLE `shows` ADD `booking_urls` text;--> statement-breakpoint
CREATE UNIQUE INDEX `shows_show_hash_unique` ON `shows` (`show_hash`);--> statement-breakpoint
CREATE INDEX `idx_shows_start_ts` ON `shows` (`start_ts`);--> statement-breakpoint
ALTER TABLE `theatres` ADD `external_id` text;--> statement-breakpoint
ALTER TABLE `theatres` ADD `logo_url` text;--> statement-breakpoint
ALTER TABLE `theatres` ADD `local_logo_path` text;--> statement-breakpoint
ALTER TABLE `theatres` ADD `source_ids` text;--> statement-breakpoint
ALTER TABLE `theatres` ADD `raw_names` text;--> statement-breakpoint
CREATE UNIQUE INDEX `theatres_external_id_unique` ON `theatres` (`external_id`);