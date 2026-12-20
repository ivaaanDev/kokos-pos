CREATE TABLE `cash_movements` (
	`id` text PRIMARY KEY NOT NULL,
	`cash_session_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`device_id` text NOT NULL,
	`type` text NOT NULL,
	`kind` text,
	`amount_cents` integer NOT NULL,
	`reason` text NOT NULL,
	`operator_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`cash_session_id`) REFERENCES `cash_sessions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "cash_movements_kind_ck" CHECK((type = 'entrada' AND kind IS NULL) OR (type = 'salida' AND kind IS NOT NULL AND kind IN ('gasto', 'sueldo', 'retiro'))),
	CONSTRAINT "cash_movements_amount_ck" CHECK(typeof(amount_cents) = 'integer' AND amount_cents > 0),
	CONSTRAINT "cash_movements_reason_ck" CHECK(length(reason) BETWEEN 1 AND 120)
);
--> statement-breakpoint
CREATE INDEX `cash_movements_session_idx` ON `cash_movements` (`cash_session_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `cash_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`branch_id` text NOT NULL,
	`device_id` text NOT NULL,
	`business_date` text NOT NULL,
	`opening_cents` integer NOT NULL,
	`opened_by` text NOT NULL,
	`opened_at` text NOT NULL,
	`closed_by` text,
	`closed_at` text,
	`counted_cents` integer,
	`expected_cents` integer,
	`cut_summary` text,
	FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "cash_sessions_opening_ck" CHECK(typeof(opening_cents) = 'integer' AND opening_cents >= 0),
	CONSTRAINT "cash_sessions_closed_ck" CHECK((
      closed_at IS NULL AND closed_by IS NULL AND counted_cents IS NULL AND expected_cents IS NULL AND cut_summary IS NULL
    ) OR (
      closed_at IS NOT NULL AND closed_by IS NOT NULL AND typeof(counted_cents) = 'integer' AND counted_cents >= 0 AND typeof(expected_cents) = 'integer' AND cut_summary IS NOT NULL
    ))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cash_sessions_one_open_uq` ON `cash_sessions` (`device_id`) WHERE closed_at IS NULL;--> statement-breakpoint
ALTER TABLE `payments` ADD `cash_session_id` text REFERENCES cash_sessions(id);--> statement-breakpoint
CREATE INDEX `payments_cash_session_idx` ON `payments` (`cash_session_id`);--> statement-breakpoint
-- Estos triggers no están en el snapshot de Drizzle: si una migración reconstruye una de estas tablas, hay que volver a
-- crearlos (docs/TRAMPAS.md). cash.test.ts revisa que existan.
CREATE TRIGGER `cash_movements_no_update` BEFORE UPDATE ON `cash_movements`
BEGIN
	SELECT RAISE(ABORT, 'cash_movements solo se agrega: no se edita');
END;--> statement-breakpoint
CREATE TRIGGER `cash_movements_no_delete` BEFORE DELETE ON `cash_movements`
BEGIN
	SELECT RAISE(ABORT, 'cash_movements solo se agrega: no se borra');
END;--> statement-breakpoint
CREATE TRIGGER `cash_sessions_closed_no_update` BEFORE UPDATE ON `cash_sessions` WHEN OLD.closed_at IS NOT NULL
BEGIN
	SELECT RAISE(ABORT, 'una caja cerrada no cambia');
END;--> statement-breakpoint
CREATE TRIGGER `cash_sessions_no_delete` BEFORE DELETE ON `cash_sessions`
BEGIN
	SELECT RAISE(ABORT, 'cash_sessions no se borra');
END;--> statement-breakpoint
CREATE TRIGGER `cash_movements_open_session` BEFORE INSERT ON `cash_movements`
WHEN NOT EXISTS (SELECT 1 FROM cash_sessions WHERE id = NEW.cash_session_id AND device_id = NEW.device_id AND closed_at IS NULL)
BEGIN
	SELECT RAISE(ABORT, 'cash_movements necesita la caja abierta de este equipo');
END;--> statement-breakpoint
CREATE TRIGGER `payments_open_session` BEFORE INSERT ON `payments`
WHEN NOT EXISTS (SELECT 1 FROM cash_sessions WHERE id = NEW.cash_session_id AND device_id = NEW.device_id AND closed_at IS NULL)
BEGIN
	SELECT RAISE(ABORT, 'payments necesita la caja abierta de este equipo');
END;
