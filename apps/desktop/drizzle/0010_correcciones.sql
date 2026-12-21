CREATE TABLE `payment_corrections` (
	`id` text PRIMARY KEY NOT NULL,
	`payment_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`device_id` text NOT NULL,
	`from_method` text NOT NULL,
	`to_method` text NOT NULL,
	`from_received_cents` integer,
	`reason` text NOT NULL,
	`operator_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "payment_corrections_method_ck" CHECK(from_method IN ('cash', 'card', 'transfer') AND to_method IN ('cash', 'card', 'transfer') AND from_method <> to_method),
	CONSTRAINT "payment_corrections_received_ck" CHECK(from_received_cents IS NULL OR (from_method = 'cash' AND typeof(from_received_cents) = 'integer' AND from_received_cents > 0)),
	CONSTRAINT "payment_corrections_reason_ck" CHECK(length(reason) BETWEEN 1 AND 120)
);
--> statement-breakpoint
CREATE INDEX `payment_corrections_payment_idx` ON `payment_corrections` (`payment_id`,`created_at`);--> statement-breakpoint
-- Estos triggers no están en el snapshot de Drizzle, como los de la 0008 (docs/TRAMPAS.md). cash.test.ts revisa que existan.
CREATE TRIGGER `payment_corrections_no_update` BEFORE UPDATE ON `payment_corrections`
BEGIN
	SELECT RAISE(ABORT, 'payment_corrections solo se agrega: no se edita');
END;--> statement-breakpoint
CREATE TRIGGER `payment_corrections_no_delete` BEFORE DELETE ON `payment_corrections`
BEGIN
	SELECT RAISE(ABORT, 'payment_corrections solo se agrega: no se borra');
END;--> statement-breakpoint
CREATE TRIGGER `payments_only_method` BEFORE UPDATE ON `payments`
WHEN OLD.kind = 'refund' OR NEW.id IS NOT OLD.id OR NEW.order_id IS NOT OLD.order_id OR NEW.branch_id IS NOT OLD.branch_id
	OR NEW.device_id IS NOT OLD.device_id OR NEW.kind IS NOT OLD.kind OR NEW.amount_cents IS NOT OLD.amount_cents
	OR NEW.refund_of IS NOT OLD.refund_of OR NEW.cash_session_id IS NOT OLD.cash_session_id
	OR NEW.operator_id IS NOT OLD.operator_id OR NEW.created_at IS NOT OLD.created_at
BEGIN
	SELECT RAISE(ABORT, 'de un pago solo cambia su método');
END;
