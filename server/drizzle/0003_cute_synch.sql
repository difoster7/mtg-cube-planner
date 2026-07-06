CREATE TABLE `decks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`draft_id` integer NOT NULL,
	`name` text DEFAULT 'Draft deck' NOT NULL,
	`main` text DEFAULT '[]' NOT NULL,
	`side` text DEFAULT '[]' NOT NULL,
	`lands` text DEFAULT '{"W":0,"U":0,"B":0,"R":0,"G":0}' NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`draft_id`) REFERENCES `drafts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `drafts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`cube_id` integer NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`state` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`cube_id`) REFERENCES `cubes`(`id`) ON UPDATE no action ON DELETE cascade
);
