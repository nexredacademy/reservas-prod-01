ALTER TABLE "appointments" DROP CONSTRAINT "appointments_status_chk";--> statement-breakpoint
ALTER TABLE "appointments" ALTER COLUMN "receipt_image" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "appointments" ALTER COLUMN "receipt_reference" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "appointments" ALTER COLUMN "receipt_payer_name" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_status_chk" CHECK ("appointments"."status" in ('pending_payment', 'pending_validation', 'confirmed', 'cancelled'));