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
-- Exclusions (0005): pairs who mustn't draw each other. Hosts change them only while the party is
-- open, and no assignment may ever join an excluded pair, from the draw or from a repair after a
-- drop-out (application/drop-out.ts).

-- Added only while the party is open. (Removing is guarded in the app: a DELETE trigger would also
-- fire on the cascades from deleting a party or an account, and block them.)
CREATE TRIGGER `exclusions_only_when_open`
BEFORE INSERT ON `exclusions`
WHEN (SELECT `status` FROM `parties` WHERE `id` = NEW.`party_id`) IS NOT 'open'
BEGIN
  SELECT RAISE(ABORT, 'party_not_open');
END;
--> statement-breakpoint

-- 0004's rule, plus: never between an excluded pair (stored smaller id first, so min/max finds it
-- whichever way round the assignment is).
DROP TRIGGER `assignments_only_valid_pairs`;
--> statement-breakpoint
CREATE TRIGGER `assignments_only_valid_pairs`
BEFORE INSERT ON `assignments`
WHEN NOT EXISTS (SELECT 1 FROM `party_members` WHERE `party_id` = NEW.`party_id` AND `user_id` = NEW.`giver_id`
                 AND `status` = 'approved' AND `participates` = 1)
  OR NOT EXISTS (SELECT 1 FROM `party_members` WHERE `party_id` = NEW.`party_id` AND `user_id` = NEW.`recipient_id`
                 AND `status` = 'approved' AND `participates` = 1)
  OR EXISTS (SELECT 1 FROM `exclusions` WHERE `party_id` = NEW.`party_id`
             AND `user_a` = min(NEW.`giver_id`, NEW.`recipient_id`) AND `user_b` = max(NEW.`giver_id`, NEW.`recipient_id`))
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
