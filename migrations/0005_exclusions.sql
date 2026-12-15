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