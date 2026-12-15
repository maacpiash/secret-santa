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
CREATE TABLE `login_email_requests` (
	`address_hash` text NOT NULL,
	`requested_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `login_email_requests_address_idx` ON `login_email_requests` (`address_hash`,`requested_at`);--> statement-breakpoint
CREATE INDEX `login_email_requests_time_idx` ON `login_email_requests` (`requested_at`);