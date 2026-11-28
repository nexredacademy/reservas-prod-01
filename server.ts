import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { and, asc, desc, eq, ne } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  appointments,
  clinicSettings,
  doctors,
  galleryItems,
  specialties,
} from './src/db/schema.ts';
import { ensureInitialSeed } from './src/db/seed.ts';
import { AuthRequest, requireAdmin } from './src/middleware/auth.ts';
import { generateTimeSlotsForDate, validateScheduleJson } from './src/lib/schedule.ts';
import { sendClinicNotificationEmail } from './src/lib/gmail.ts';
import {
  isValidDateString,
  isValidEmail,
  isValidHexColor,
  isValidImageInput,
  isValidTimeString,
  sanitizeText,
} from './src/lib/validation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '6mb' }));

function formatPrice(cents: number, currency = 'USD'): string {
  const amount = (cents / 100).toFixed(2);
  return `$${amount} ${currency}`;
}

function generateBookingCode(): string {
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `CIT-${randomPart}`;
}

// ---------------------------------------------------------------------------
// PUBLIC ROUTES
// ---------------------------------------------------------------------------

app.get('/api/public/landing', async (_req, res) => {
  try {
    await ensureInitialSeed();
    const [settingsRows, specialtyRows, doctorRows, galleryRows] = await Promise.all([
      db.select().from(clinicSettings).limit(1),
      db
        .select()
        .from(specialties)
        .where(eq(specialties.isActive, true))
        .orderBy(asc(specialties.sortOrder), asc(specialties.id)),
      db
        .select()
        .from(doctors)
        .where(eq(doctors.isActive, true))
        .orderBy(asc(doctors.sortOrder), asc(doctors.id)),
      db
        .select()
        .from(galleryItems)
        .orderBy(asc(galleryItems.sortOrder), asc(galleryItems.id)),
    ]);

    res.json({
      settings: settingsRows[0] || null,
      specialties: specialtyRows,
      doctors: doctorRows,
      gallery: galleryRows,
    });
  } catch (error) {
    console.error('Error loading landing data:', error);
    res.status(500).json({ error: 'No se pudo cargar la información del centro médico.' });
  }
});

app.get('/api/public/availability', async (req, res) => {
  try {
    await ensureInitialSeed();
    const specialtyId = Number(req.query.specialtyId);
    const date = req.query.date;

    if (!Number.isInteger(specialtyId) || specialtyId <= 0) {
      return res.status(400).json({ error: 'Especialidad inválida.' });
    }
    if (!isValidDateString(date)) {
      return res.status(400).json({ error: 'Fecha inválida. Usa formato YYYY-MM-DD.' });
    }

    const specRows = await db
      .select()
      .from(specialties)
      .where(and(eq(specialties.id, specialtyId), eq(specialties.isActive, true)))
      .limit(1);

    if (specRows.length === 0) {
      return res.status(404).json({ error: 'Especialidad no encontrada o inactiva.' });
    }

    const spec = specRows[0];
    const allSlots = generateTimeSlotsForDate(
      spec.scheduleJson,
      spec.durationMinutes,
      date
    );

    const bookedRows = await db
      .select({ appointmentTime: appointments.appointmentTime })
      .from(appointments)
      .where(
        and(
          eq(appointments.specialtyId, specialtyId),
          eq(appointments.appointmentDate, date),
          ne(appointments.status, 'cancelled')
        )
      );

    const occupiedSet = new Set(bookedRows.map((row) => row.appointmentTime));

    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}`;

    const slots = allSlots.map((time) => {
      const isPastToday = date === todayStr && time <= currentHHMM;
      const isOccupied = occupiedSet.has(time);
      return {
        time,
        available: !isOccupied && !isPastToday,
        reason: isOccupied ? 'occupied' : isPastToday ? 'past' : null,
      };
    });

    res.json({
      specialtyId: spec.id,
      date,
      durationMinutes: spec.durationMinutes,
      slots,
    });
  } catch (error) {
    console.error('Error checking availability:', error);
    res.status(500).json({ error: 'No se pudo consultar la disponibilidad de horarios.' });
  }
});

app.post('/api/public/appointments', async (req, res) => {
  try {
    await ensureInitialSeed();
    const body = req.body || {};

    const specialtyId = Number(body.specialtyId);
    const appointmentDate = body.appointmentDate;
    const appointmentTime = body.appointmentTime;
    const patientName = sanitizeText(body.patientName, 120);
    const patientEmail = sanitizeText(body.patientEmail, 180);
    const patientPhone = sanitizeText(body.patientPhone, 40);
    const notes = sanitizeText(body.notes, 600);
    const receiptImage = body.receiptImage;
    const receiptReference = sanitizeText(body.receiptReference, 100);
    const receiptPayerName = sanitizeText(body.receiptPayerName, 120);
    const receiptBank = sanitizeText(body.receiptBank, 100);

    if (!Number.isInteger(specialtyId) || specialtyId <= 0) {
      return res.status(400).json({ error: 'Selecciona una especialidad válida.' });
    }
    if (!isValidDateString(appointmentDate)) {
      return res.status(400).json({ error: 'Selecciona una fecha válida.' });
    }
    if (!isValidTimeString(appointmentTime)) {
      return res.status(400).json({ error: 'Selecciona un horario válido.' });
    }
    if (patientName.length < 3) {
      return res.status(400).json({ error: 'Ingresa tu nombre completo.' });
    }
    if (!isValidEmail(patientEmail)) {
      return res.status(400).json({ error: 'Ingresa un correo electrónico válido.' });
    }
    if (patientPhone.length < 6) {
      return res.status(400).json({ error: 'Ingresa un teléfono de contacto válido.' });
    }
    if (!isValidImageInput(receiptImage, false)) {
      return res.status(400).json({
        error: 'Adjunta la imagen del comprobante de transferencia (PNG, JPG o WEBP, máx. 2 MB).',
      });
    }
    if (receiptReference.length < 2 || receiptPayerName.length < 2) {
      return res.status(400).json({
        error: 'Ingresa el número de referencia y el nombre del titular del comprobante.',
      });
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    if (appointmentDate < todayStr) {
      return res.status(400).json({ error: 'No es posible reservar fechas pasadas.' });
    }

    const created = await db.transaction(async (tx) => {
      const specRows = await tx
        .select()
        .from(specialties)
        .where(and(eq(specialties.id, specialtyId), eq(specialties.isActive, true)))
        .limit(1);

      if (specRows.length === 0) {
        throw new Error('SPECIALTY_NOT_FOUND');
      }

      const spec = specRows[0];
      const allowedSlots = generateTimeSlotsForDate(
        spec.scheduleJson,
        spec.durationMinutes,
        appointmentDate
      );

      if (!allowedSlots.includes(appointmentTime)) {
        throw new Error('INVALID_SLOT');
      }

      const conflict = await tx
        .select({ id: appointments.id })
        .from(appointments)
        .where(
          and(
            eq(appointments.specialtyId, specialtyId),
            eq(appointments.appointmentDate, appointmentDate),
            eq(appointments.appointmentTime, appointmentTime),
            ne(appointments.status, 'cancelled')
          )
        )
        .limit(1);

      if (conflict.length > 0) {
        throw new Error('SLOT_TAKEN');
      }

      const bookingCode = generateBookingCode();
      const inserted = await tx
        .insert(appointments)
        .values({
          bookingCode,
          specialtyId: spec.id,
          specialtyName: spec.name,
          appointmentDate,
          appointmentTime,
          durationMinutes: spec.durationMinutes,
          priceCents: spec.priceCents,
          patientName,
          patientEmail,
          patientPhone,
          notes,
          status: 'pending_validation',
          receiptImage,
          receiptReference,
          receiptPayerName,
          receiptBank,
          paymentVerified: false,
          emailNotificationSent: false,
        })
        .returning({
          id: appointments.id,
          bookingCode: appointments.bookingCode,
          specialtyName: appointments.specialtyName,
          appointmentDate: appointments.appointmentDate,
          appointmentTime: appointments.appointmentTime,
          durationMinutes: appointments.durationMinutes,
          priceCents: appointments.priceCents,
          patientName: appointments.patientName,
          patientEmail: appointments.patientEmail,
          status: appointments.status,
          receiptReference: appointments.receiptReference,
          createdAt: appointments.createdAt,
        });

      return inserted[0];
    });

    res.status(201).json({ appointment: created });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : '';
    if (msg === 'SPECIALTY_NOT_FOUND') {
      return res.status(404).json({ error: 'La especialidad seleccionada no está disponible.' });
    }
    if (msg === 'INVALID_SLOT') {
      return res.status(400).json({ error: 'El horario elegido no corresponde a la agenda configurada.' });
    }
    if (msg === 'SLOT_TAKEN') {
      return res.status(409).json({
        error: 'Ese horario acaba de ser reservado por otro paciente. Selecciona otra hora disponible.',
      });
    }
    console.error('Error creating appointment:', error);
    res.status(500).json({ error: 'No se pudo registrar la reserva. Intenta nuevamente.' });
  }
});

app.get('/api/public/appointments/:bookingCode', async (req, res) => {
  try {
    await ensureInitialSeed();
    const bookingCode = sanitizeText(req.params.bookingCode, 30).toUpperCase();
    const email = sanitizeText(req.query.email, 180).toLowerCase();

    if (!bookingCode || !isValidEmail(email)) {
      return res.status(400).json({ error: 'Ingresa tu código de cita y correo electrónico.' });
    }

    const rows = await db
      .select({
        bookingCode: appointments.bookingCode,
        specialtyName: appointments.specialtyName,
        appointmentDate: appointments.appointmentDate,
        appointmentTime: appointments.appointmentTime,
        durationMinutes: appointments.durationMinutes,
        priceCents: appointments.priceCents,
        patientName: appointments.patientName,
        status: appointments.status,
        paymentVerified: appointments.paymentVerified,
        emailNotificationSent: appointments.emailNotificationSent,
        createdAt: appointments.createdAt,
      })
      .from(appointments)
      .where(eq(appointments.bookingCode, bookingCode))
      .limit(1);

    if (rows.length === 0) {
      return res.status(404).json({ error: 'No encontramos una cita con ese código.' });
    }

    const full = await db
      .select({ patientEmail: appointments.patientEmail })
      .from(appointments)
      .where(eq(appointments.bookingCode, bookingCode))
      .limit(1);

    if (full[0].patientEmail.toLowerCase() !== email) {
      return res.status(404).json({ error: 'No encontramos una cita que coincida con ese correo.' });
    }

    res.json({ appointment: rows[0] });
  } catch (error) {
    console.error('Error looking up appointment:', error);
    res.status(500).json({ error: 'Error al consultar el estado de la cita.' });
  }
});

// ---------------------------------------------------------------------------
// ADMIN ROUTES (Protected by Firebase Auth + Admin Role)
// ---------------------------------------------------------------------------

app.get('/api/admin/me', requireAdmin, async (req: AuthRequest, res) => {
  res.json({ user: req.dbUser });
});

app.get('/api/admin/overview', requireAdmin, async (_req: AuthRequest, res) => {
  try {
    await ensureInitialSeed();
    const [settingsRows, specialtyRows, doctorRows, galleryRows, appointmentRows] =
      await Promise.all([
        db.select().from(clinicSettings).limit(1),
        db
          .select()
          .from(specialties)
          .orderBy(asc(specialties.sortOrder), asc(specialties.id)),
        db
          .select()
          .from(doctors)
          .orderBy(asc(doctors.sortOrder), asc(doctors.id)),
        db
          .select()
          .from(galleryItems)
          .orderBy(asc(galleryItems.sortOrder), asc(galleryItems.id)),
        db
          .select()
          .from(appointments)
          .orderBy(desc(appointments.createdAt), desc(appointments.id)),
      ]);

    res.json({
      settings: settingsRows[0] || null,
      specialties: specialtyRows,
      doctors: doctorRows,
      gallery: galleryRows,
      appointments: appointmentRows,
    });
  } catch (error) {
    console.error('Error loading admin overview:', error);
    res.status(500).json({ error: 'No se pudo cargar el panel administrativo.' });
  }
});

app.put('/api/admin/settings', requireAdmin, async (req: AuthRequest, res) => {
  try {
    await ensureInitialSeed();
    const body = req.body || {};

    const clinicName = sanitizeText(body.clinicName, 120);
    const tagline = sanitizeText(body.tagline, 200);
    const description = sanitizeText(body.description, 1500);
    const address = sanitizeText(body.address, 250);
    const phone = sanitizeText(body.phone, 60);
    const contactEmail = sanitizeText(body.contactEmail, 180);
    const primaryColor = body.primaryColor;
    const accentColor = body.accentColor;
    const surfaceColor = body.surfaceColor;
    const heroImageUrl = body.heroImageUrl;
    const paymentQrImage = body.paymentQrImage;
    const paymentBankName = sanitizeText(body.paymentBankName, 120);
    const paymentAccountHolder = sanitizeText(body.paymentAccountHolder, 120);
    const paymentAccountNumber = sanitizeText(body.paymentAccountNumber, 120);
    const paymentInstructions = sanitizeText(body.paymentInstructions, 800);

    if (clinicName.length < 2 || description.length < 10) {
      return res.status(400).json({ error: 'El nombre y descripción del centro son obligatorios.' });
    }
    if (!isValidEmail(contactEmail)) {
      return res.status(400).json({ error: 'El correo de contacto no es válido.' });
    }
    if (
      !isValidHexColor(primaryColor) ||
      !isValidHexColor(accentColor) ||
      !isValidHexColor(surfaceColor)
    ) {
      return res.status(400).json({ error: 'Los colores de la paleta deben estar en formato hexadecimal (#RRGGBB).' });
    }

    const existing = await db.select().from(clinicSettings).limit(1);
    const currentQr = existing[0]?.paymentQrImage || '';
    const currentHero = existing[0]?.heroImageUrl || '';

    const finalHero =
      typeof heroImageUrl === 'string' && isValidImageInput(heroImageUrl, false)
        ? heroImageUrl.trim()
        : currentHero;

    let finalQr = currentQr;
    if (typeof paymentQrImage === 'string' && paymentQrImage.trim() !== '') {
      const trimmedQr = paymentQrImage.trim();
      if (
        trimmedQr.startsWith('data:image/svg+xml;base64,') ||
        isValidImageInput(trimmedQr, false)
      ) {
        finalQr = trimmedQr;
      } else {
        return res.status(400).json({
          error: 'El código QR debe ser una imagen PNG, JPG o WEBP válida.',
        });
      }
    }

    if (existing.length === 0) {
      const inserted = await db
        .insert(clinicSettings)
        .values({
          clinicName,
          tagline,
          description,
          address,
          phone,
          contactEmail,
          primaryColor,
          accentColor,
          surfaceColor,
          heroImageUrl: finalHero,
          paymentQrImage: finalQr,
          paymentBankName,
          paymentAccountHolder,
          paymentAccountNumber,
          paymentInstructions,
        })
        .returning();
      return res.json({ settings: inserted[0] });
    }

    const updated = await db
      .update(clinicSettings)
      .set({
        clinicName,
        tagline,
        description,
        address,
        phone,
        contactEmail,
        primaryColor,
        accentColor,
        surfaceColor,
        heroImageUrl: finalHero,
        paymentQrImage: finalQr,
        paymentBankName,
        paymentAccountHolder,
        paymentAccountNumber,
        paymentInstructions,
        updatedAt: new Date(),
      })
      .where(eq(clinicSettings.id, existing[0].id))
      .returning();

    res.json({ settings: updated[0] });
  } catch (error) {
    console.error('Error updating clinic settings:', error);
    res.status(500).json({ error: 'No se pudo guardar la configuración del centro.' });
  }
});

// Specialties CRUD + Schedule
app.post('/api/admin/specialties', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const body = req.body || {};
    const name = sanitizeText(body.name, 120);
    const description = sanitizeText(body.description, 600);
    const durationMinutes = Number(body.durationMinutes) || 30;
    const priceCents = Math.max(0, Math.round(Number(body.priceCents) || 0));
    const currency = sanitizeText(body.currency || 'USD', 10) || 'USD';
    const isActive = body.isActive !== false;
    const sortOrder = Number(body.sortOrder) || 0;
    const scheduleJson = validateScheduleJson(body.scheduleJson);

    if (name.length < 2) {
      return res.status(400).json({ error: 'Ingresa el nombre de la especialidad.' });
    }
    if (!scheduleJson) {
      return res.status(400).json({
        error: 'El horario de atención semanal contiene horas inválidas (fin debe ser mayor a inicio).',
      });
    }

    const inserted = await db
      .insert(specialties)
      .values({
        name,
        description,
        durationMinutes: Math.max(10, Math.min(240, durationMinutes)),
        priceCents,
        currency,
        scheduleJson,
        isActive,
        sortOrder,
      })
      .returning();

    res.status(201).json({ specialty: inserted[0] });
  } catch (error) {
    console.error('Error creating specialty:', error);
    res.status(500).json({ error: 'No se pudo crear la especialidad.' });
  }
});

app.put('/api/admin/specialties/:id', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de especialidad inválido.' });
    }

    const body = req.body || {};
    const name = sanitizeText(body.name, 120);
    const description = sanitizeText(body.description, 600);
    const durationMinutes = Number(body.durationMinutes) || 30;
    const priceCents = Math.max(0, Math.round(Number(body.priceCents) || 0));
    const currency = sanitizeText(body.currency || 'USD', 10) || 'USD';
    const isActive = body.isActive !== false;
    const sortOrder = Number(body.sortOrder) || 0;
    const scheduleJson = validateScheduleJson(body.scheduleJson);

    if (name.length < 2) {
      return res.status(400).json({ error: 'Ingresa el nombre de la especialidad.' });
    }
    if (!scheduleJson) {
      return res.status(400).json({
        error: 'Horario inválido: la hora de cierre debe ser posterior a la hora de apertura.',
      });
    }

    const updated = await db
      .update(specialties)
      .set({
        name,
        description,
        durationMinutes: Math.max(10, Math.min(240, durationMinutes)),
        priceCents,
        currency,
        scheduleJson,
        isActive,
        sortOrder,
      })
      .where(eq(specialties.id, id))
      .returning();

    if (updated.length === 0) {
      return res.status(404).json({ error: 'Especialidad no encontrada.' });
    }

    res.json({ specialty: updated[0] });
  } catch (error) {
    console.error('Error updating specialty:', error);
    res.status(500).json({ error: 'No se pudo actualizar la especialidad.' });
  }
});

app.delete('/api/admin/specialties/:id', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID inválido.' });
    }

    const linkedAppointments = await db
      .select({ id: appointments.id })
      .from(appointments)
      .where(eq(appointments.specialtyId, id))
      .limit(1);

    if (linkedAppointments.length > 0) {
      const deactivated = await db
        .update(specialties)
        .set({ isActive: false })
        .where(eq(specialties.id, id))
        .returning();
      return res.json({
        deleted: false,
        deactivated: true,
        specialty: deactivated[0],
        message: 'La especialidad tiene citas registradas, por lo que fue marcada como inactiva.',
      });
    }

    await db.delete(specialties).where(eq(specialties.id, id));
    res.json({ deleted: true });
  } catch (error) {
    console.error('Error deleting specialty:', error);
    res.status(500).json({ error: 'No se pudo eliminar la especialidad.' });
  }
});

// Doctors CRUD
app.post('/api/admin/doctors', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const body = req.body || {};
    const name = sanitizeText(body.name, 120);
    const title = sanitizeText(body.title, 140);
    const specialtyId = body.specialtyId ? Number(body.specialtyId) : null;
    const specialtyName = sanitizeText(body.specialtyName, 120);
    const credentials = sanitizeText(body.credentials, 180);
    const bio = sanitizeText(body.bio, 700);
    const photoUrl = body.photoUrl;
    const sortOrder = Number(body.sortOrder) || 0;
    const isActive = body.isActive !== false;

    if (name.length < 2 || title.length < 2 || specialtyName.length < 2) {
      return res.status(400).json({ error: 'Nombre, cargo y especialidad del doctor son obligatorios.' });
    }
    if (!isValidImageInput(photoUrl, false)) {
      return res.status(400).json({ error: 'Proporciona una fotografía válida (PNG, JPG o WEBP).' });
    }

    const inserted = await db
      .insert(doctors)
      .values({
        name,
        title,
        specialtyId,
        specialtyName,
        credentials,
        bio,
        photoUrl: photoUrl.trim(),
        sortOrder,
        isActive,
      })
      .returning();

    res.status(201).json({ doctor: inserted[0] });
  } catch (error) {
    console.error('Error creating doctor:', error);
    res.status(500).json({ error: 'No se pudo guardar el doctor.' });
  }
});

app.put('/api/admin/doctors/:id', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de doctor inválido.' });
    }
    const body = req.body || {};
    const name = sanitizeText(body.name, 120);
    const title = sanitizeText(body.title, 140);
    const specialtyId = body.specialtyId ? Number(body.specialtyId) : null;
    const specialtyName = sanitizeText(body.specialtyName, 120);
    const credentials = sanitizeText(body.credentials, 180);
    const bio = sanitizeText(body.bio, 700);
    const photoUrl = body.photoUrl;
    const sortOrder = Number(body.sortOrder) || 0;
    const isActive = body.isActive !== false;

    if (name.length < 2 || title.length < 2) {
      return res.status(400).json({ error: 'Nombre y cargo son obligatorios.' });
    }
    if (!isValidImageInput(photoUrl, false)) {
      return res.status(400).json({ error: 'La fotografía del doctor no es válida.' });
    }

    const updated = await db
      .update(doctors)
      .set({
        name,
        title,
        specialtyId,
        specialtyName,
        credentials,
        bio,
        photoUrl: photoUrl.trim(),
        sortOrder,
        isActive,
      })
      .where(eq(doctors.id, id))
      .returning();

    if (updated.length === 0) {
      return res.status(404).json({ error: 'Doctor no encontrado.' });
    }

    res.json({ doctor: updated[0] });
  } catch (error) {
    console.error('Error updating doctor:', error);
    res.status(500).json({ error: 'No se pudo actualizar el perfil médico.' });
  }
});

app.delete('/api/admin/doctors/:id', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID inválido.' });
    }
    await db.delete(doctors).where(eq(doctors.id, id));
    res.json({ deleted: true });
  } catch (error) {
    console.error('Error deleting doctor:', error);
    res.status(500).json({ error: 'No se pudo eliminar el doctor.' });
  }
});

// Gallery CRUD
app.post('/api/admin/gallery', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const body = req.body || {};
    const title = sanitizeText(body.title, 120);
    const caption = sanitizeText(body.caption, 400);
    const imageUrl = body.imageUrl;
    const sortOrder = Number(body.sortOrder) || 0;

    if (title.length < 2) {
      return res.status(400).json({ error: 'Ingresa un título para la fotografía.' });
    }
    if (!isValidImageInput(imageUrl, false)) {
      return res.status(400).json({ error: 'Adjunta una imagen válida (PNG, JPG o WEBP).' });
    }

    const inserted = await db
      .insert(galleryItems)
      .values({
        title,
        caption,
        imageUrl: imageUrl.trim(),
        sortOrder,
      })
      .returning();

    res.status(201).json({ item: inserted[0] });
  } catch (error) {
    console.error('Error creating gallery item:', error);
    res.status(500).json({ error: 'No se pudo agregar la imagen a la galería.' });
  }
});

app.delete('/api/admin/gallery/:id', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID inválido.' });
    }
    await db.delete(galleryItems).where(eq(galleryItems.id, id));
    res.json({ deleted: true });
  } catch (error) {
    console.error('Error deleting gallery item:', error);
    res.status(500).json({ error: 'No se pudo eliminar la imagen de la galería.' });
  }
});

// Appointments management + Payment verification + Gmail automatic confirmation
app.post('/api/admin/appointments/:id/confirm', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de cita inválido.' });
    }

    const adminNotes = sanitizeText(req.body?.adminNotes, 500);
    const sendEmail = req.body?.sendEmail !== false;
    const gmailAccessToken = req.headers['x-gmail-access-token'];

    const apptRows = await db
      .select()
      .from(appointments)
      .where(eq(appointments.id, id))
      .limit(1);

    if (apptRows.length === 0) {
      return res.status(404).json({ error: 'Cita no encontrada.' });
    }

    const appt = apptRows[0];
    const settingsRows = await db.select().from(clinicSettings).limit(1);
    const settings = settingsRows[0];

    let emailSent = appt.emailNotificationSent;
    let emailError: string | null = null;
    let emailSentAt = appt.emailSentAt;

    if (sendEmail) {
      if (typeof gmailAccessToken !== 'string' || !gmailAccessToken.trim()) {
        return res.status(400).json({
          error:
            'Conecta tu sesión de Gmail para enviar el correo automático de confirmación al paciente.',
          requiresGmailAuth: true,
        });
      }

      try {
        await sendClinicNotificationEmail({
          accessToken: gmailAccessToken.trim(),
          senderEmail: req.dbUser?.email || settings?.contactEmail || 'me',
          clinicName: settings?.clinicName || 'Centro Médico',
          clinicAddress: settings?.address || '',
          clinicPhone: settings?.phone || '',
          patientName: appt.patientName,
          patientEmail: appt.patientEmail,
          bookingCode: appt.bookingCode,
          specialtyName: appt.specialtyName,
          appointmentDate: appt.appointmentDate,
          appointmentTime: appt.appointmentTime,
          durationMinutes: appt.durationMinutes,
          priceFormatted: formatPrice(appt.priceCents),
          receiptReference: appt.receiptReference,
          primaryColor: settings?.primaryColor || '#1F5E5B',
          type: 'confirmed',
        });
        emailSent = true;
        emailSentAt = new Date();
      } catch (err: unknown) {
        console.error('Gmail send failed:', err);
        emailError =
          err instanceof Error
            ? err.message
            : 'No se pudo enviar el correo desde Gmail. Verifica tu sesión.';
      }
    }

    const updated = await db
      .update(appointments)
      .set({
        status: 'confirmed',
        paymentVerified: true,
        paymentVerifiedAt: appt.paymentVerifiedAt || new Date(),
        emailNotificationSent: emailSent,
        emailSentAt,
        adminNotes: adminNotes || appt.adminNotes,
      })
      .where(eq(appointments.id, id))
      .returning();

    res.json({
      appointment: updated[0],
      emailSent,
      emailError,
    });
  } catch (error) {
    console.error('Error confirming appointment:', error);
    res.status(500).json({ error: 'No se pudo confirmar la cita.' });
  }
});

app.post('/api/admin/appointments/:id/cancel', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de cita inválido.' });
    }

    const adminNotes = sanitizeText(req.body?.adminNotes, 500);
    const sendEmail = Boolean(req.body?.sendEmail);
    const gmailAccessToken = req.headers['x-gmail-access-token'];

    const apptRows = await db
      .select()
      .from(appointments)
      .where(eq(appointments.id, id))
      .limit(1);

    if (apptRows.length === 0) {
      return res.status(404).json({ error: 'Cita no encontrada.' });
    }

    const appt = apptRows[0];
    const settingsRows = await db.select().from(clinicSettings).limit(1);
    const settings = settingsRows[0];

    let emailSent = false;
    let emailError: string | null = null;

    if (sendEmail && typeof gmailAccessToken === 'string' && gmailAccessToken.trim()) {
      try {
        await sendClinicNotificationEmail({
          accessToken: gmailAccessToken.trim(),
          senderEmail: req.dbUser?.email || settings?.contactEmail || 'me',
          clinicName: settings?.clinicName || 'Centro Médico',
          clinicAddress: settings?.address || '',
          clinicPhone: settings?.phone || '',
          patientName: appt.patientName,
          patientEmail: appt.patientEmail,
          bookingCode: appt.bookingCode,
          specialtyName: appt.specialtyName,
          appointmentDate: appt.appointmentDate,
          appointmentTime: appt.appointmentTime,
          durationMinutes: appt.durationMinutes,
          priceFormatted: formatPrice(appt.priceCents),
          receiptReference: appt.receiptReference,
          primaryColor: settings?.primaryColor || '#1F5E5B',
          type: 'cancelled',
          cancellationReason: adminNotes,
        });
        emailSent = true;
      } catch (err: unknown) {
        console.error('Gmail cancel send failed:', err);
        emailError = 'La cita fue cancelada, pero el correo de aviso no pudo enviarse.';
      }
    }

    const updated = await db
      .update(appointments)
      .set({
        status: 'cancelled',
        adminNotes: adminNotes || appt.adminNotes,
      })
      .where(eq(appointments.id, id))
      .returning();

    res.json({
      appointment: updated[0],
      emailSent,
      emailError,
    });
  } catch (error) {
    console.error('Error cancelling appointment:', error);
    res.status(500).json({ error: 'No se pudo cancelar la cita.' });
  }
});

// ---------------------------------------------------------------------------
// VITE DEV MIDDLEWARE / PRODUCTION STATIC SERVING
// ---------------------------------------------------------------------------

async function startServer() {
  const port = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
