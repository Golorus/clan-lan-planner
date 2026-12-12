CREATE TABLE `program_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`event_id` integer NOT NULL,
	`title` text NOT NULL,
	`kind` text DEFAULT 'online' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`day` integer DEFAULT 1 NOT NULL,
	`time` text NOT NULL,
	`duration_min` integer,
	`location` text DEFAULT '' NOT NULL,
	`links` text DEFAULT '[]' NOT NULL,
	`as_discord_event` integer DEFAULT false NOT NULL,
	`discord_event_id` text,
	`created_by` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `program_items_event_idx` ON `program_items` (`event_id`,`day`,`time`);