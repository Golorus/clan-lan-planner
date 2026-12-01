ALTER TABLE `events` ADD `discord_thread_public` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `game_rounds` ADD `voice_channel_id` text;