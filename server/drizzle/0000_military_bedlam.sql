CREATE TABLE `cards` (
	`scryfall_id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`mana_cost` text DEFAULT '' NOT NULL,
	`mana_value` real DEFAULT 0 NOT NULL,
	`colors` text DEFAULT '[]' NOT NULL,
	`color_identity` text DEFAULT '[]' NOT NULL,
	`type_line` text DEFAULT '' NOT NULL,
	`oracle_text` text DEFAULT '' NOT NULL,
	`rarity` text DEFAULT '' NOT NULL,
	`set_code` text DEFAULT '' NOT NULL,
	`image_small` text DEFAULT '' NOT NULL,
	`image_normal` text DEFAULT '' NOT NULL,
	`price_usd` text,
	`json` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `cube_cards` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`cube_id` integer NOT NULL,
	`scryfall_id` text NOT NULL,
	`board` text DEFAULT 'main' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`added_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`cube_id`) REFERENCES `cubes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`scryfall_id`) REFERENCES `cards`(`scryfall_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `cubes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
