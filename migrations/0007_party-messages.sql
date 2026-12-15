-- Secret Santa: a web app for running Secret Santa gift swaps, with private draws.
-- Copyright (C) 2026  Mohammad Abdul Ahad Chowdhury
--
-- This program is free software: you can redistribute it and/or modify
-- it under the terms of the GNU Affero General Public License as published
-- by the Free Software Foundation, either version 3 of the License, or
-- (at your option) any later version.
--
-- This program is distributed in the hope that it will be useful,
-- but WITHOUT ANY WARRANTY; without even the implied warranty of
-- MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
-- GNU Affero General Public License for more details.
--
-- You should have received a copy of the GNU Affero General Public License
-- along with this program.  If not, see <https://www.gnu.org/licenses/>.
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
