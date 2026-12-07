ALTER TABLE `game_rounds` ADD `link` text;--> statement-breakpoint
ALTER TABLE `game_rounds` ADD `as_event` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `game_rounds` ADD `discord_event_id` text;--> statement-breakpoint
ALTER TABLE `game_rounds` ADD `event_started_at` integer;