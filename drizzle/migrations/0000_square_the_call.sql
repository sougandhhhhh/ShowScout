CREATE TABLE `booking_sources` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`base_url` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `booking_sources_slug_unique` ON `booking_sources` (`slug`);--> statement-breakpoint
CREATE TABLE `cities` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`name_ml` text,
	`district` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cities_slug_unique` ON `cities` (`slug`);--> statement-breakpoint
CREATE TABLE `movies` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`title_ml` text,
	`tmdb_id` integer,
	`poster_url` text,
	`runtime_min` integer,
	`certificate` text,
	`status` text DEFAULT 'now_showing' NOT NULL,
	`release_date` text,
	`languages` text DEFAULT '[]' NOT NULL,
	`synopsis` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `movies_slug_unique` ON `movies` (`slug`);--> statement-breakpoint
CREATE TABLE `screens` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`theatre_id` integer NOT NULL,
	`name` text NOT NULL,
	`formats` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`theatre_id`) REFERENCES `theatres`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `show_prices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`show_id` integer NOT NULL,
	`source_id` integer NOT NULL,
	`price_inr` integer NOT NULL,
	`booking_url` text NOT NULL,
	`fetched_at` text NOT NULL,
	FOREIGN KEY (`show_id`) REFERENCES `shows`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `booking_sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_show_prices_show_id` ON `show_prices` (`show_id`);--> statement-breakpoint
CREATE TABLE `shows` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`movie_id` integer NOT NULL,
	`screen_id` integer NOT NULL,
	`starts_at` text NOT NULL,
	`language` text NOT NULL,
	`format` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`movie_id`) REFERENCES `movies`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`screen_id`) REFERENCES `screens`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_shows_starts_at` ON `shows` (`starts_at`);--> statement-breakpoint
CREATE INDEX `idx_shows_movie_id` ON `shows` (`movie_id`);--> statement-breakpoint
CREATE TABLE `theatres` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`name_ml` text,
	`city_id` integer NOT NULL,
	`address` text NOT NULL,
	`lat` real,
	`lng` real,
	`screens_count` integer DEFAULT 1 NOT NULL,
	`amenities` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`city_id`) REFERENCES `cities`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `theatres_slug_unique` ON `theatres` (`slug`);--> statement-breakpoint
CREATE INDEX `idx_theatres_city_id` ON `theatres` (`city_id`);