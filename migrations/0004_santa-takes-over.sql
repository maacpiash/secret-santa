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
-- When someone drops out after the draw, the Santa takes over: whoever drew them gets their
-- recipient (product-rules.md, decision #45). Two triggers from 0001 change so the database
-- allows exactly that, and still refuses anything that would break the loop.

-- Who's in the draw is frozen once the party is locked. Role changes (adding a co-host) stay
-- allowed. New: after the draw, someone can be removed, but only once their assignments are gone
-- (the Santa took over, or the draw was cancelled), so a removal can never leave a hole in the loop.
DROP TRIGGER `party_members_frozen_when_locked`;
--> statement-breakpoint
CREATE TRIGGER `party_members_frozen_when_locked`
BEFORE UPDATE OF `status`, `participates` ON `party_members`
WHEN (SELECT `status` FROM `parties` WHERE `id` = OLD.`party_id`) <> 'open'
  AND (NEW.`status` IS NOT OLD.`status` OR NEW.`participates` IS NOT OLD.`participates`)
  AND NOT (
    (SELECT `status` FROM `parties` WHERE `id` = OLD.`party_id`) = 'drawn'
    AND NEW.`status` = 'removed'
    AND NEW.`participates` IS OLD.`participates`
    AND NOT EXISTS (SELECT 1 FROM `assignments` WHERE `party_id` = OLD.`party_id`
                    AND (`giver_id` = OLD.`user_id` OR `recipient_id` = OLD.`user_id`))
  )
BEGIN
  SELECT RAISE(ABORT, 'party_not_open');
END;
--> statement-breakpoint

-- Assignments are only written between approved participants: during the draw (party locked),
-- or, new, after it to fill the gap someone left: the giver has no recipient, the recipient has
-- no giver, and at least 3 people are still in the draw (MIN_DRAW_PARTICIPANTS; with 2, each
-- would know who has them, so the app cancels the draw instead). A complete loop has no gaps,
-- so nothing can be added to it.
DROP TRIGGER `assignments_only_valid_pairs`;
--> statement-breakpoint
CREATE TRIGGER `assignments_only_valid_pairs`
BEFORE INSERT ON `assignments`
WHEN NOT EXISTS (SELECT 1 FROM `party_members` WHERE `party_id` = NEW.`party_id` AND `user_id` = NEW.`giver_id`
                 AND `status` = 'approved' AND `participates` = 1)
  OR NOT EXISTS (SELECT 1 FROM `party_members` WHERE `party_id` = NEW.`party_id` AND `user_id` = NEW.`recipient_id`
                 AND `status` = 'approved' AND `participates` = 1)
  OR NOT (
    (SELECT `status` FROM `parties` WHERE `id` = NEW.`party_id`) = 'locked'
    OR (
      (SELECT `status` FROM `parties` WHERE `id` = NEW.`party_id`) = 'drawn'
      AND NOT EXISTS (SELECT 1 FROM `assignments` WHERE `party_id` = NEW.`party_id` AND `giver_id` = NEW.`giver_id`)
      AND NOT EXISTS (SELECT 1 FROM `assignments` WHERE `party_id` = NEW.`party_id` AND `recipient_id` = NEW.`recipient_id`)
      AND (SELECT count(*) FROM `party_members` WHERE `party_id` = NEW.`party_id`
           AND `status` = 'approved' AND `participates` = 1) >= 3
    )
  )
BEGIN
  SELECT RAISE(ABORT, 'invalid_assignment');
END;
