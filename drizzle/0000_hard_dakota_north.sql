CREATE TABLE "appointments" (
	"id" serial PRIMARY KEY NOT NULL,
	"booking_code" text NOT NULL,
	"specialty_id" integer NOT NULL,
	"specialty_name" text NOT NULL,
	"appointment_date" text NOT NULL,
	"appointment_time" text NOT NULL,
	"duration_minutes" integer NOT NULL,
	"price_cents" integer NOT NULL,
	"patient_name" text NOT NULL,
	"patient_email" text NOT NULL,
	"patient_phone" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'pending_validation' NOT NULL,
	"receipt_image" text NOT NULL,
	"receipt_reference" text NOT NULL,
	"receipt_payer_name" text NOT NULL,
	"receipt_bank" text DEFAULT '' NOT NULL,
	"payment_verified" boolean DEFAULT false NOT NULL,
	"payment_verified_at" timestamp with time zone,
	"email_notification_sent" boolean DEFAULT false NOT NULL,
	"email_sent_at" timestamp with time zone,
	"admin_notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "appointments_booking_code_unique" UNIQUE("booking_code"),
	CONSTRAINT "appointments_status_chk" CHECK ("appointments"."status" in ('pending_validation', 'confirmed', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "clinic_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"clinic_name" text NOT NULL,
	"tagline" text NOT NULL,
	"description" text NOT NULL,
	"address" text NOT NULL,
	"phone" text NOT NULL,
	"contact_email" text NOT NULL,
	"primary_color" text DEFAULT '#1F5E5B' NOT NULL,
	"accent_color" text DEFAULT '#B4693E' NOT NULL,
	"surface_color" text DEFAULT '#FAF9F6' NOT NULL,
	"hero_image_url" text NOT NULL,
	"payment_qr_image" text DEFAULT '' NOT NULL,
	"payment_bank_name" text DEFAULT '' NOT NULL,
	"payment_account_holder" text DEFAULT '' NOT NULL,
	"payment_account_number" text DEFAULT '' NOT NULL,
	"payment_instructions" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "doctors" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"title" text NOT NULL,
	"specialty_id" integer,
	"specialty_name" text NOT NULL,
	"credentials" text DEFAULT '' NOT NULL,
	"bio" text NOT NULL,
	"photo_url" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gallery_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"caption" text NOT NULL,
	"image_url" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "specialties" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"duration_minutes" integer DEFAULT 30 NOT NULL,
	"price_cents" integer DEFAULT 4500 NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"schedule_json" jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"role" text DEFAULT 'user' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid")
);
--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_specialty_id_specialties_id_fk" FOREIGN KEY ("specialty_id") REFERENCES "public"."specialties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doctors" ADD CONSTRAINT "doctors_specialty_id_specialties_id_fk" FOREIGN KEY ("specialty_id") REFERENCES "public"."specialties"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "appointments_active_slot_uq" ON "appointments" USING btree ("specialty_id","appointment_date","appointment_time") WHERE "appointments"."status" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "appointments_date_idx" ON "appointments" USING btree ("appointment_date");--> statement-breakpoint
CREATE INDEX "appointments_created_idx" ON "appointments" USING btree ("created_at");