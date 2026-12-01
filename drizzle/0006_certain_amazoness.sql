DROP INDEX "appointments_active_slot_uq";--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "slot_no" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "specialties" ADD COLUMN "capacity" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "appointments_active_slot_uq" ON "appointments" USING btree ("specialty_id","appointment_date","appointment_time","slot_no") WHERE "appointments"."status" <> 'cancelled';