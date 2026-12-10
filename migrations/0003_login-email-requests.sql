CREATE TABLE `login_email_requests` (
	`address_hash` text NOT NULL,
	`requested_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `login_email_requests_address_idx` ON `login_email_requests` (`address_hash`,`requested_at`);--> statement-breakpoint
CREATE INDEX `login_email_requests_time_idx` ON `login_email_requests` (`requested_at`);