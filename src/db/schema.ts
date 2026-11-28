import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface DaySchedule {
  enabled: boolean;
  start: string; // HH:mm
  end: string; // HH:mm
}

export type SpecialtySchedule = Record<string, DaySchedule>; // "0" (Dom) .. "6" (Sáb)

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  name: text('name').notNull().default(''),
  role: text('role').notNull().default('user'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const clinicSettings = pgTable('clinic_settings', {
  id: serial('id').primaryKey(),
  clinicName: text('clinic_name').notNull(),
  tagline: text('tagline').notNull(),
  description: text('description').notNull(),
  address: text('address').notNull(),
  phone: text('phone').notNull(),
  contactEmail: text('contact_email').notNull(),
  primaryColor: text('primary_color').notNull().default('#1F5E5B'),
  accentColor: text('accent_color').notNull().default('#B4693E'),
  surfaceColor: text('surface_color').notNull().default('#FAF9F6'),
  heroImageUrl: text('hero_image_url').notNull(),
  paymentQrImage: text('payment_qr_image').notNull().default(''),
  paymentBankName: text('payment_bank_name').notNull().default('Banco Central Clínico'),
  paymentAccountHolder: text('payment_account_holder').notNull().default('Centro Médico Integral S.A.'),
  paymentAccountNumber: text('payment_account_number').notNull().default('0012-4500-8890-1234'),
  paymentInstructions: text('payment_instructions').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const specialties = pgTable('specialties', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  durationMinutes: integer('duration_minutes').notNull().default(30),
  priceCents: integer('price_cents').notNull().default(4500),
  currency: text('currency').notNull().default('USD'),
  scheduleJson: jsonb('schedule_json').$type<SpecialtySchedule>().notNull(),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow(),
});

export const doctors = pgTable('doctors', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  title: text('title').notNull(),
  specialtyId: integer('specialty_id').references(() => specialties.id, {
    onDelete: 'set null',
  }),
  specialtyName: text('specialty_name').notNull(),
  credentials: text('credentials').notNull().default(''),
  bio: text('bio').notNull(),
  photoUrl: text('photo_url').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow(),
});

export const galleryItems = pgTable('gallery_items', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  caption: text('caption').notNull(),
  imageUrl: text('image_url').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow(),
});

export const appointments = pgTable('appointments', {
  id: serial('id').primaryKey(),
  bookingCode: text('booking_code').notNull().unique(),
  specialtyId: integer('specialty_id')
    .references(() => specialties.id, { onDelete: 'restrict' })
    .notNull(),
  specialtyName: text('specialty_name').notNull(),
  appointmentDate: text('appointment_date').notNull(), // YYYY-MM-DD
  appointmentTime: text('appointment_time').notNull(), // HH:mm
  durationMinutes: integer('duration_minutes').notNull(),
  priceCents: integer('price_cents').notNull(),
  patientName: text('patient_name').notNull(),
  patientEmail: text('patient_email').notNull(),
  patientPhone: text('patient_phone').notNull(),
  notes: text('notes').notNull().default(''),
  status: text('status').notNull().default('pending_validation'),
  receiptImage: text('receipt_image').notNull(),
  receiptReference: text('receipt_reference').notNull(),
  receiptPayerName: text('receipt_payer_name').notNull(),
  receiptBank: text('receipt_bank').notNull().default(''),
  paymentVerified: boolean('payment_verified').notNull().default(false),
  paymentVerifiedAt: timestamp('payment_verified_at'),
  emailNotificationSent: boolean('email_notification_sent').notNull().default(false),
  emailSentAt: timestamp('email_sent_at'),
  adminNotes: text('admin_notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow(),
});

export const specialtiesRelations = relations(specialties, ({ many }) => ({
  doctors: many(doctors),
  appointments: many(appointments),
}));

export const doctorsRelations = relations(doctors, ({ one }) => ({
  specialty: one(specialties, {
    fields: [doctors.specialtyId],
    references: [specialties.id],
  }),
}));

export const appointmentsRelations = relations(appointments, ({ one }) => ({
  specialty: one(specialties, {
    fields: [appointments.specialtyId],
    references: [specialties.id],
  }),
}));
