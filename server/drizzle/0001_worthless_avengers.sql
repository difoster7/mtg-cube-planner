CREATE TABLE `card_tags` (
	`cube_card_id` integer NOT NULL,
	`tag_id` integer NOT NULL,
	PRIMARY KEY(`cube_card_id`, `tag_id`),
	FOREIGN KEY (`cube_card_id`) REFERENCES `cube_cards`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `tags` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`cube_id` integer NOT NULL,
	`name` text NOT NULL,
	`color` text DEFAULT '#3b82f6' NOT NULL,
	FOREIGN KEY (`cube_id`) REFERENCES `cubes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tags_cube_name_idx` ON `tags` (`cube_id`,`name`);