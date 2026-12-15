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
CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `account_userId_idx` ON `account` (`user_id`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE INDEX `session_userId_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`role` text DEFAULT 'user' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);--> statement-breakpoint
CREATE TABLE `assignments` (
	`party_id` text NOT NULL,
	`giver_id` text NOT NULL,
	`recipient_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`party_id`, `giver_id`),
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`party_id`,`giver_id`) REFERENCES `party_members`(`party_id`,`user_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`party_id`,`recipient_id`) REFERENCES `party_members`(`party_id`,`user_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "assignments_not_self_ck" CHECK("assignments"."giver_id" <> "assignments"."recipient_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `assignments_recipient_uq` ON `assignments` (`party_id`,`recipient_id`);--> statement-breakpoint
CREATE TABLE `invites` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`party_id` text,
	`role` text,
	`email` text NOT NULL,
	`token_hash` text NOT NULL,
	`invited_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`accepted_at` integer,
	`accepted_by` text,
	`revoked_at` integer,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`invited_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`accepted_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "invites_kind_ck" CHECK("invites"."kind" in ('party', 'organiser')),
	CONSTRAINT "invites_shape_ck" CHECK(("invites"."kind" = 'party' and "invites"."party_id" is not null and "invites"."role" is not null and "invites"."role" in ('owner', 'guest'))
       or ("invites"."kind" = 'organiser' and "invites"."party_id" is null and "invites"."role" is null)),
	CONSTRAINT "invites_email_ck" CHECK("invites"."email" = lower(trim("invites"."email")))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invites_token_hash_uq` ON `invites` (`token_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `invites_live_party_uq` ON `invites` (`party_id`,`email`) WHERE kind = 'party' and accepted_at is null and revoked_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX `invites_live_organiser_uq` ON `invites` (`email`) WHERE kind = 'organiser' and accepted_at is null and revoked_at is null;--> statement-breakpoint
CREATE TABLE `parties` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`budget_cents` integer,
	`currency` text DEFAULT 'AUD' NOT NULL,
	`swap_date` text,
	`join_token_hash` text,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`locked_at` integer,
	`drawn_at` integer,
	`drawn_by` text,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`drawn_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "parties_status_ck" CHECK("parties"."status" in ('open', 'locked', 'drawn')),
	CONSTRAINT "parties_budget_ck" CHECK("parties"."budget_cents" is null or "parties"."budget_cents" >= 0),
	CONSTRAINT "parties_swap_date_ck" CHECK("parties"."swap_date" is date("parties"."swap_date"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `parties_join_token_hash_uq` ON `parties` (`join_token_hash`);--> statement-breakpoint
CREATE TABLE `party_members` (
	`party_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text DEFAULT 'guest' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`participates` integer DEFAULT true NOT NULL,
	`source` text NOT NULL,
	`invite_id` text,
	`joined_at` integer NOT NULL,
	`approved_at` integer,
	`approved_by` text,
	`removed_at` integer,
	PRIMARY KEY(`party_id`, `user_id`),
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`invite_id`) REFERENCES `invites`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`approved_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "party_members_role_ck" CHECK("party_members"."role" in ('owner', 'guest')),
	CONSTRAINT "party_members_status_ck" CHECK("party_members"."status" in ('pending', 'approved', 'removed')),
	CONSTRAINT "party_members_source_ck" CHECK("party_members"."source" in ('creator', 'invite', 'link')),
	CONSTRAINT "party_members_owner_ck" CHECK("party_members"."role" <> 'owner' or "party_members"."status" = 'approved')
);
--> statement-breakpoint
CREATE INDEX `party_members_user_idx` ON `party_members` (`user_id`);
