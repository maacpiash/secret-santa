CREATE TABLE `exclusions` (
	`party_id` text NOT NULL,
	`user_a` text NOT NULL,
	`user_b` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`party_id`, `user_a`, `user_b`),
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`party_id`,`user_a`) REFERENCES `party_members`(`party_id`,`user_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`party_id`,`user_b`) REFERENCES `party_members`(`party_id`,`user_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "exclusions_order_ck" CHECK("exclusions"."user_a" < "exclusions"."user_b")
);
--> statement-breakpoint
CREATE INDEX `exclusions_user_b_idx` ON `exclusions` (`party_id`,`user_b`);