import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export interface DaySchedule {
  enabled: boolean;
  start: string; // HH:mm
  end: string; // HH:mm
}

export type SpecialtySchedule = Record<string, DaySchedule>; // "0" (Dom) .. "6" (Sáb)

const createdAt = () =>
  timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  name: text('name').notNull().default(''),
  role: text('role').notNull().default('user'),
  createdAt: createdAt(),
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
  logoUrl: text('logo_url').notNull().default(''),
  unpaidHoldHours: integer('unpaid_hold_hours').notNull().default(24),
  businessType: text('business_type').notNull().default('medical'),
  paymentQrImage: text('payment_qr_image').notNull().default(''),
  paymentBankName: text('payment_bank_name').notNull().default(''),
  paymentAccountHolder: text('payment_account_holder').notNull().default(''),
  paymentAccountNumber: text('payment_account_number').notNull().default(''),
  paymentInstructions: text('payment_instructions').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const mailSettings = pgTable('mail_settings', {
  id: serial('id').primaryKey(),
  smtpHost: text('smtp_host').notNull().default('smtp.gmail.com'),
  smtpPort: integer('smtp_port').notNull().default(465),
  smtpUser: text('smtp_user').notNull().default(''),
  passEnc: text('pass_enc').notNull().default(''),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const specialties = pgTable('specialties', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  durationMinutes: integer('duration_minutes').notNull().default(30),
  capacity: integer('capacity').notNull().default(1),
  priceCents: integer('price_cents').notNull().default(15000),
  currency: text('currency').notNull().default('BOB'),
  scheduleJson: jsonb('schedule_json').$type<SpecialtySchedule>().notNull(),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: createdAt(),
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
  createdAt: createdAt(),
});

export const galleryItems = pgTable('gallery_items', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  caption: text('caption').notNull(),
  imageUrl: text('image_url').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: createdAt(),
});

export const appointments = pgTable(
  'appointments',
  {
    id: serial('id').primaryKey(),
    bookingCode: text('booking_code').notNull().unique(),
    specialtyId: integer('specialty_id')
      .references(() => specialties.id, { onDelete: 'restrict' })
      .notNull(),
    specialtyName: text('specialty_name').notNull(),
    appointmentDate: text('appointment_date').notNull(), // YYYY-MM-DD
    appointmentTime: text('appointment_time').notNull(), // HH:mm
    slotNo: integer('slot_no').notNull().default(1), // hueco dentro del cupo del servicio
    durationMinutes: integer('duration_minutes').notNull(),
    priceCents: integer('price_cents').notNull(),
    patientName: text('patient_name').notNull(),
    patientEmail: text('patient_email').notNull(),
    patientPhone: text('patient_phone').notNull(),
    notes: text('notes').notNull().default(''),
    status: text('status').notNull().default('pending_validation'),
    receiptImage: text('receipt_image').notNull().default(''),
    receiptReference: text('receipt_reference').notNull().default(''),
    receiptPayerName: text('receipt_payer_name').notNull().default(''),
    receiptBank: text('receipt_bank').notNull().default(''),
    paymentVerified: boolean('payment_verified').notNull().default(false),
    paymentVerifiedAt: timestamp('payment_verified_at', { withTimezone: true }),
    emailNotificationSent: boolean('email_notification_sent').notNull().default(false),
    emailSentAt: timestamp('email_sent_at', { withTimezone: true }),
    adminNotes: text('admin_notes').notNull().default(''),
    createdAt: createdAt(),
  },
  (t) => [
    // Cada hueco (slot_no) de un horario solo puede tener una cita activa; el cupo lo fija specialties.capacity.
    uniqueIndex('appointments_active_slot_uq')
      .on(t.specialtyId, t.appointmentDate, t.appointmentTime, t.slotNo)
      .where(sql`${t.status} <> 'cancelled'`),
    index('appointments_date_idx').on(t.appointmentDate),
    index('appointments_created_idx').on(t.createdAt),
    check(
      'appointments_status_chk',
      sql`${t.status} in ('pending_payment', 'pending_validation', 'confirmed', 'cancelled')`
    ),
  ]
);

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
