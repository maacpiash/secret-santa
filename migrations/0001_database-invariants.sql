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

-- Custom SQL migration file, put your code below! --
-- Rules the database enforces itself, so a bug in a service can't break them.
-- Services still check these first to show friendly errors; these are the backstop.

-- Exactly one platform owner.
CREATE UNIQUE INDEX `user_one_platform_owner_uq` ON `user` (`role`) WHERE `role` = 'admin';
--> statement-breakpoint

-- Nobody joins a party that isn't open. (The creator is inserted as owner while the party is open.)
CREATE TRIGGER `party_members_join_only_when_open`
BEFORE INSERT ON `party_members`
WHEN (SELECT `status` FROM `parties` WHERE `id` = NEW.`party_id`) <> 'open'
BEGIN
  SELECT RAISE(ABORT, 'party_not_open');
END;
--> statement-breakpoint

-- A party always keeps at least one approved owner.
CREATE TRIGGER `party_members_keep_an_owner`
BEFORE UPDATE OF `role`, `status` ON `party_members`
WHEN OLD.`role` = 'owner' AND OLD.`status` = 'approved'
  AND (NEW.`role` <> 'owner' OR NEW.`status` <> 'approved')
  AND (SELECT count(*) FROM `party_members`
       WHERE `party_id` = OLD.`party_id` AND `role` = 'owner' AND `status` = 'approved') = 1
BEGIN
  SELECT RAISE(ABORT, 'last_owner');
END;
--> statement-breakpoint

-- Who's in the draw is frozen once the party is locked. Role changes (adding a co-host) stay allowed.
CREATE TRIGGER `party_members_frozen_when_locked`
BEFORE UPDATE OF `status`, `participates` ON `party_members`
WHEN (SELECT `status` FROM `parties` WHERE `id` = OLD.`party_id`) <> 'open'
  AND (NEW.`status` IS NOT OLD.`status` OR NEW.`participates` IS NOT OLD.`participates`)
BEGIN
  SELECT RAISE(ABORT, 'party_not_open');
END;
--> statement-breakpoint

-- Assignments are only written during the draw (party locked), and only between approved participants.
CREATE TRIGGER `assignments_only_valid_pairs`
BEFORE INSERT ON `assignments`
WHEN (SELECT `status` FROM `parties` WHERE `id` = NEW.`party_id`) <> 'locked'
  OR NOT EXISTS (SELECT 1 FROM `party_members` WHERE `party_id` = NEW.`party_id` AND `user_id` = NEW.`giver_id`
                 AND `status` = 'approved' AND `participates` = 1)
  OR NOT EXISTS (SELECT 1 FROM `party_members` WHERE `party_id` = NEW.`party_id` AND `user_id` = NEW.`recipient_id`
                 AND `status` = 'approved' AND `participates` = 1)
BEGIN
  SELECT RAISE(ABORT, 'invalid_assignment');
END;
--> statement-breakpoint

-- Assignments can't be edited after the fact. (Party deletion still cascades.)
CREATE TRIGGER `assignments_immutable`
BEFORE UPDATE ON `assignments`
BEGIN
  SELECT RAISE(ABORT, 'assignments_immutable');
END;
