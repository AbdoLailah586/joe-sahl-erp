ALTER TABLE "invoices" ADD COLUMN "client_op_id" varchar(80);--> statement-breakpoint
ALTER TABLE "salesman_scans" ADD COLUMN "client_op_id" varchar(80);--> statement-breakpoint
CREATE UNIQUE INDEX "idx_invoices_client_op" ON "invoices" USING btree ("client_op_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_scans_client_op" ON "salesman_scans" USING btree ("client_op_id");