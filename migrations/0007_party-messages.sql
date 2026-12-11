CREATE TABLE `message_test_sends` (
	`user_id` text NOT NULL,
	`sent_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `message_test_sends_user_idx` ON `message_test_sends` (`user_id`,`sent_at`);--> statement-breakpoint
CREATE INDEX `message_test_sends_time_idx` ON `message_test_sends` (`sent_at`);--> statement-breakpoint
CREATE TABLE `party_messages` (
	`party_id` text NOT NULL,
	`kind` text NOT NULL,
	`subject` text,
	`button_label` text,
	`body_html` text NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	PRIMARY KEY(`party_id`, `kind`),
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "party_messages_kind_ck" CHECK("party_messages"."kind" in ('invite_email', 'draw_email', 'reveal_page')),
	CONSTRAINT "party_messages_shape_ck" CHECK(("party_messages"."kind" = 'reveal_page' and "party_messages"."subject" is null and "party_messages"."button_label" is null)
       or ("party_messages"."kind" <> 'reveal_page' and "party_messages"."subject" is not null and "party_messages"."button_label" is not null))
);
