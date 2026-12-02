CREATE TABLE "mail_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"smtp_host" text DEFAULT 'smtp.gmail.com' NOT NULL,
	"smtp_port" integer DEFAULT 465 NOT NULL,
	"smtp_user" text DEFAULT '' NOT NULL,
	"pass_enc" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
