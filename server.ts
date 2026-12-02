import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { and, asc, desc, eq, getTableColumns, lt, ne, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  appointments,
  clinicSettings,
  doctors,
  galleryItems,
  specialties, mailSettings,
} from './src/db/schema.ts';
import { ensureInitialSeed } from './src/db/seed.ts';
import { AuthRequest, requireAdmin } from './src/middleware/auth.ts';
import { generateTimeSlotsForDate, validateScheduleJson } from './src/lib/schedule.ts';
import {
  isMailConfigured, sendBookingReceivedEmail, sendClinicNotificationEmail,
  setMailOverride, setMailReplyTo, mailSource, verifyMailConfig, friendlyMailError, sendTestEmail,
} from './src/lib/mail.ts';
import { encryptSecret, decryptSecret, hasSecretsKey } from './src/lib/secrets.ts';
import { isBusinessType } from './src/lib/vocabulary.ts';
import { clinicNow } from './src/lib/time.ts';
import {
  isValidDateString,
  isValidBoPhone,
  isValidEmail,
  isValidHexColor,
  isValidImageInput,
  isValidTimeString,
  sanitizeText,
} from './src/lib/validation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const { receiptImage: _omitReceipt, ...appointmentListColumns } = getTableColumns(appointments);

const app = express();
// Detrás de un proxy/túnel (Cloudflare, nginx) hay que confiar en él para ver la IP real.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    // Necesario para que el popup de inicio de sesión con Google funcione.
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  })
);
app.use(express.json({ limit: '6mb' }));

const limiterMessage = { error: 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.' };
const bookingLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: limiterMessage,
});
const lookupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: limiterMessage,
});

app.get('/api/health', async (_req, res) => {
  try {
    await db.execute(sql`select 1`);
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

function formatPrice(cents: number, currency = 'BOB'): string {
  return new Intl.NumberFormat('es-BO', { style: 'currency', currency }).format(cents / 100);
}

// Cancela las reservas sin pago cuyo plazo (configurable en el panel) ya venció.
async function expireUnpaidAppointments(): Promise<void> {
  try {
    const rows = await db
      .select({ hours: clinicSettings.unpaidHoldHours })
      .from(clinicSettings)
      .limit(1);
    const hours = rows[0]?.hours ?? 0;
    if (hours <= 0) return;
    const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000);
    await db
      .update(appointments)
      .set({
        status: 'cancelled',
        adminNotes: 'Cancelada automáticamente: no se recibió el comprobante de pago dentro del plazo.',
      })
      .where(and(eq(appointments.status, 'pending_payment'), lt(appointments.createdAt, cutoff)));
  } catch (error) {
    console.error('Error al expirar reservas sin pago:', error);
  }
}

function generateBookingCode(): string {
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `CIT-${randomPart}`;
}

// ---------------------------------------------------------------------------
// PUBLIC ROUTES
// ---------------------------------------------------------------------------

// ---- Imágenes servidas aparte, con caché (antes viajaban en base64 dentro del JSON de la landing) ----
function mediaVersion(value: string): string {
  return crypto.createHash('sha1').update(value).digest('hex').slice(0, 10);
}

function mediaUrl(kind: string, id: number, value: string): string {
  return value.startsWith('data:') ? `/api/public/media/${kind}/${id}?v=${mediaVersion(value)}` : value;
}

async function loadMediaValue(kind: string, id: number): Promise<string> {
  switch (kind) {
    case 'hero': {
      const r = await db.select({ v: clinicSettings.heroImageUrl }).from(clinicSettings).where(eq(clinicSettings.id, id)).limit(1);
      return r[0]?.v || '';
    }
    case 'logo': {
      const r = await db.select({ v: clinicSettings.logoUrl }).from(clinicSettings).where(eq(clinicSettings.id, id)).limit(1);
      return r[0]?.v || '';
    }
    case 'qr': {
      const r = await db.select({ v: clinicSettings.paymentQrImage }).from(clinicSettings).where(eq(clinicSettings.id, id)).limit(1);
      return r[0]?.v || '';
    }
    case 'doctor': {
      const r = await db.select({ v: doctors.photoUrl }).from(doctors).where(and(eq(doctors.id, id), eq(doctors.isActive, true))).limit(1);
      return r[0]?.v || '';
    }
    case 'gallery': {
      const r = await db.select({ v: galleryItems.imageUrl }).from(galleryItems).where(eq(galleryItems.id, id)).limit(1);
      return r[0]?.v || '';
    }
    default:
      return '';
  }
}

app.get('/api/public/media/:kind/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).end();
    const value = await loadMediaValue(String(req.params.kind), id);
    const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(value);
    if (!m) return res.status(404).end();
    const etag = `"${mediaVersion(value)}"`;
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    res.set({
      'Content-Type': m[1],
      'Cache-Control': 'public, max-age=31536000, immutable',
      ETag: etag,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    res.send(Buffer.from(m[2].replace(/\s/g, ''), 'base64'));
  } catch (error) {
    console.error('Error sirviendo imagen:', error);
    res.status(500).end();
  }
});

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

    const st = settingsRows[0];
    res.set('Cache-Control', 'no-cache');
    res.json({
      settings: st
        ? {
            ...st,
            heroImageUrl: mediaUrl('hero', st.id, st.heroImageUrl),
            logoUrl: mediaUrl('logo', st.id, st.logoUrl),
            paymentQrImage: mediaUrl('qr', st.id, st.paymentQrImage),
          }
        : null,
      specialties: specialtyRows,
      doctors: doctorRows.map((d) => ({ ...d, photoUrl: mediaUrl('doctor', d.id, d.photoUrl) })),
      gallery: galleryRows.map((g) => ({ ...g, imageUrl: mediaUrl('gallery', g.id, g.imageUrl) })),
    });
  } catch (error) {
    console.error('Error loading landing data:', error);
    res.status(500).json({ error: 'No se pudo cargar la información del sitio.' });
  }
});

function isSlotConflict(err: unknown): boolean {
  const e = err as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } };
  const code = e?.code ?? e?.cause?.code;
  const constraint = e?.constraint ?? e?.cause?.constraint;
  return code === '23505' && constraint === 'appointments_active_slot_uq';
}

app.get('/api/public/availability', async (req, res) => {
  try {
    await ensureInitialSeed();
    await expireUnpaidAppointments();
    const specialtyId = Number(req.query.specialtyId);
    const date = req.query.date;

    if (!Number.isInteger(specialtyId) || specialtyId <= 0) {
      return res.status(400).json({ error: 'Selección inválida.' });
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
      return res.status(404).json({ error: 'La opción seleccionada no existe o está inactiva.' });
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

    const bookedCount = new Map<string, number>();
    for (const row of bookedRows) {
      bookedCount.set(row.appointmentTime, (bookedCount.get(row.appointmentTime) || 0) + 1);
    }

    const { date: todayStr, time: currentHHMM } = clinicNow();

    const slots = allSlots.map((time) => {
      const isPastToday = date === todayStr && time <= currentHHMM;
      const isOccupied = (bookedCount.get(time) || 0) >= spec.capacity;
      return {
        time,
        available: !isOccupied && !isPastToday,
        remaining: Math.max(0, spec.capacity - (bookedCount.get(time) || 0)),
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

app.post('/api/public/appointments', bookingLimiter, async (req, res) => {
  try {
    await ensureInitialSeed();
    await expireUnpaidAppointments();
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
      return res.status(400).json({ error: 'Selecciona una opción de la lista.' });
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
    if (!isValidBoPhone(patientPhone)) {
      return res.status(400).json({
        error: 'Ingresa un teléfono boliviano válido (8 dígitos, por ejemplo 71234567).',
      });
    }
    // El pago es opcional al reservar: sin comprobante la cita queda "pendiente de pago".
    const hasReceipt = typeof receiptImage === 'string' && receiptImage.trim() !== '';
    if (hasReceipt) {
      if (!isValidImageInput(receiptImage, false)) {
        return res.status(400).json({
          error: 'La imagen del comprobante no es válida (PNG, JPG o WEBP, máx. 2 MB).',
        });
      }
      if (receiptReference.length < 2 || receiptPayerName.length < 2) {
        return res.status(400).json({
          error: 'Ingresa el número de referencia y el nombre del titular del comprobante.',
        });
      }
    }

    const { date: todayStr, time: nowTime } = clinicNow();
    if (appointmentDate < todayStr || (appointmentDate === todayStr && appointmentTime <= nowTime)) {
      return res.status(400).json({ error: 'No es posible reservar fechas u horarios pasados.' });
    }

    const createBooking = () => db.transaction(async (tx) => {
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

      const taken = await tx
        .select({ slotNo: appointments.slotNo })
        .from(appointments)
        .where(
          and(
            eq(appointments.specialtyId, specialtyId),
            eq(appointments.appointmentDate, appointmentDate),
            eq(appointments.appointmentTime, appointmentTime),
            ne(appointments.status, 'cancelled')
          )
        );

      if (taken.length >= spec.capacity) {
        throw new Error('SLOT_TAKEN');
      }
      const usedSlots = new Set(taken.map((r) => r.slotNo));
      let slotNo = 1;
      while (usedSlots.has(slotNo)) slotNo++;

      const bookingCode = generateBookingCode();
      const inserted = await tx
        .insert(appointments)
        .values({
          bookingCode,
          specialtyId: spec.id,
          specialtyName: spec.name,
          appointmentDate,
          appointmentTime,
          slotNo,
          durationMinutes: spec.durationMinutes,
          priceCents: spec.priceCents,
          patientName,
          patientEmail,
          patientPhone,
          notes,
          status: hasReceipt ? 'pending_validation' : 'pending_payment',
          receiptImage: hasReceipt ? receiptImage.trim() : '',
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

    // Si dos personas toman el mismo hueco a la vez, la base rechaza a una y se reintenta con el siguiente.
    let created: Awaited<ReturnType<typeof createBooking>>;
    for (let attempt = 0; ; attempt++) {
      try {
        created = await createBooking();
        break;
      } catch (e) {
        if (isSlotConflict(e) && attempt < 3) continue;
        throw e;
      }
    }

    // Correo automático con el código y el recordatorio de pago (no bloquea la respuesta).
    if (isMailConfigured()) {
      void (async () => {
        try {
          const st = (await db.select().from(clinicSettings).limit(1))[0];
          await sendBookingReceivedEmail({
            clinicName: st?.clinicName || 'Centro Médico',
            businessType: st?.businessType,
            clinicAddress: st?.address || '',
            clinicPhone: st?.phone || '',
            primaryColor: st?.primaryColor || '#1F5E5B',
            patientName: created.patientName,
            patientEmail: created.patientEmail,
            bookingCode: created.bookingCode,
            specialtyName: created.specialtyName,
            appointmentDate: created.appointmentDate,
            appointmentTime: created.appointmentTime,
            durationMinutes: created.durationMinutes,
            priceFormatted: formatPrice(created.priceCents),
            hasReceipt,
            holdHours: st?.unpaidHoldHours ?? 0,
            paymentBankName: st?.paymentBankName || '',
            paymentAccountHolder: st?.paymentAccountHolder || '',
            paymentAccountNumber: st?.paymentAccountNumber || '',
          });
        } catch (err) {
          console.error('No se pudo enviar el correo de reserva:', err);
        }
      })();
    }

    res.status(201).json({ appointment: created });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : '';
    if (msg === 'SPECIALTY_NOT_FOUND') {
      return res.status(404).json({ error: 'La opción seleccionada no está disponible.' });
    }
    if (msg === 'INVALID_SLOT') {
      return res.status(400).json({ error: 'El horario elegido no corresponde a la agenda configurada.' });
    }
    if (msg === 'SLOT_TAKEN' || isSlotConflict(error)) {
      return res.status(409).json({
        error: 'Ese horario acaba de ser reservado por otra persona. Selecciona otra hora disponible.',
      });
    }
    console.error('Error creating appointment:', error);
    res.status(500).json({ error: 'No se pudo registrar la reserva. Intenta nuevamente.' });
  }
});

app.get('/api/public/appointments/:bookingCode', lookupLimiter, async (req, res) => {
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

// El paciente adjunta (o reemplaza) su comprobante después de reservar.
app.post('/api/public/appointments/:bookingCode/receipt', bookingLimiter, async (req, res) => {
  try {
    const bookingCode = sanitizeText(req.params.bookingCode, 30).toUpperCase();
    const body = req.body || {};
    const email = sanitizeText(body.email, 180).toLowerCase();
    const receiptImage = body.receiptImage;
    const receiptReference = sanitizeText(body.receiptReference, 100);
    const receiptPayerName = sanitizeText(body.receiptPayerName, 120);
    const receiptBank = sanitizeText(body.receiptBank, 100);

    if (!bookingCode || !isValidEmail(email)) {
      return res.status(400).json({ error: 'Ingresa tu código de cita y correo electrónico.' });
    }
    if (!isValidImageInput(receiptImage, false)) {
      return res.status(400).json({
        error: 'Adjunta la imagen del comprobante (PNG, JPG o WEBP, máx. 2 MB).',
      });
    }
    if (receiptReference.length < 2 || receiptPayerName.length < 2) {
      return res.status(400).json({
        error: 'Ingresa el número de referencia y el nombre del titular del comprobante.',
      });
    }

    const rows = await db
      .select({
        id: appointments.id,
        patientEmail: appointments.patientEmail,
        status: appointments.status,
      })
      .from(appointments)
      .where(eq(appointments.bookingCode, bookingCode))
      .limit(1);

    if (rows.length === 0 || rows[0].patientEmail.toLowerCase() !== email) {
      return res.status(404).json({ error: 'No encontramos una cita con ese código y correo.' });
    }
    if (rows[0].status === 'cancelled' || rows[0].status === 'confirmed') {
      return res.status(409).json({
        error:
          rows[0].status === 'confirmed'
            ? 'Esta cita ya está confirmada.'
            : 'Esta cita fue cancelada y no admite comprobantes.',
      });
    }

    await db
      .update(appointments)
      .set({
        status: 'pending_validation',
        receiptImage: receiptImage.trim(),
        receiptReference,
        receiptPayerName,
        receiptBank,
      })
      .where(eq(appointments.id, rows[0].id));

    res.json({ ok: true, status: 'pending_validation' });
  } catch (error) {
    console.error('Error attaching receipt:', error);
    res.status(500).json({ error: 'No se pudo registrar el comprobante.' });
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
          .select({
            ...appointmentListColumns,
            hasReceipt: sql<boolean>`${appointments.receiptImage} <> ''`,
          })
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

app.get('/api/admin/appointments/:id/receipt', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de cita inválido.' });
    }
    const rows = await db
      .select({ receiptImage: appointments.receiptImage })
      .from(appointments)
      .where(eq(appointments.id, id))
      .limit(1);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Cita no encontrada.' });
    }
    res.json({ receiptImage: rows[0].receiptImage });
  } catch (error) {
    console.error('Error loading receipt:', error);
    res.status(500).json({ error: 'No se pudo cargar el comprobante.' });
  }
});

async function refreshMailContext(): Promise<void> {
  try {
    const [row] = await db.select().from(mailSettings).limit(1);
    if (row && row.smtpUser && row.passEnc) {
      setMailOverride({
        host: row.smtpHost,
        port: row.smtpPort,
        user: row.smtpUser,
        pass: decryptSecret(row.passEnc),
      });
    } else {
      setMailOverride(null);
    }
    const [st] = await db.select({ contactEmail: clinicSettings.contactEmail }).from(clinicSettings).limit(1);
    setMailReplyTo(st?.contactEmail || '');
  } catch (error) {
    console.error('No se pudo cargar la configuración de correo:', error);
  }
}
void refreshMailContext();

app.get('/api/admin/mail-settings', requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const [row] = await db.select().from(mailSettings).limit(1);
    res.json({
      source: mailSource(),
      host: row?.smtpHost || 'smtp.gmail.com',
      port: row?.smtpPort || 465,
      user: row?.smtpUser || '',
      hasPassword: Boolean(row?.passEnc),
      encryptionReady: hasSecretsKey(),
    });
  } catch (error) {
    console.error('Error leyendo configuración de correo:', error);
    res.status(500).json({ error: 'No se pudo cargar la configuración de correo.' });
  }
});

app.put('/api/admin/mail-settings', requireAdmin, async (req: AuthRequest, res) => {
  try {
    if (!hasSecretsKey()) {
      return res.status(500).json({ error: 'El servidor no tiene configurada la clave de cifrado (SECRETS_KEY).' });
    }
    const body = req.body || {};
    const host = sanitizeText(body.host, 200).toLowerCase();
    const user = sanitizeText(body.user, 180);
    const portRaw = Number(body.port);
    const port = Number.isInteger(portRaw) && portRaw > 0 && portRaw < 65536 ? portRaw : 465;
    const passIn =
      typeof body.pass === 'string'
        ? host.includes('gmail') ? body.pass.replace(/\s+/g, '') : body.pass.trim()
        : '';

    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) {
      return res.status(400).json({ error: 'El servidor de correo no es válido (ejemplo: smtp.gmail.com).' });
    }
    if (!isValidEmail(user)) {
      return res.status(400).json({ error: 'El correo de envío no es válido.' });
    }

    const [existing] = await db.select().from(mailSettings).limit(1);
    let passPlain = passIn;
    if (!passPlain) {
      if (!existing?.passEnc) {
        return res.status(400).json({ error: 'Ingresa la contraseña de aplicación.' });
      }
      passPlain = decryptSecret(existing.passEnc);
    }

    try {
      await verifyMailConfig({ host, port, user, pass: passPlain });
    } catch (err) {
      return res.status(400).json({ error: friendlyMailError(err) });
    }

    const values = {
      smtpHost: host,
      smtpPort: port,
      smtpUser: user,
      passEnc: passIn ? encryptSecret(passIn) : existing?.passEnc ?? '',
      updatedAt: new Date(),
    };
    if (existing) {
      await db.update(mailSettings).set(values).where(eq(mailSettings.id, existing.id));
    } else {
      await db.insert(mailSettings).values(values);
    }
    await refreshMailContext();
    res.json({ ok: true, source: mailSource(), host, port, user, hasPassword: true });
  } catch (error) {
    console.error('Error guardando configuración de correo:', error);
    res.status(500).json({ error: 'No se pudo guardar la configuración de correo.' });
  }
});

app.delete('/api/admin/mail-settings', requireAdmin, async (_req: AuthRequest, res) => {
  try {
    await db.delete(mailSettings);
    await refreshMailContext();
    res.json({ ok: true, source: mailSource() });
  } catch (error) {
    console.error('Error eliminando configuración de correo:', error);
    res.status(500).json({ error: 'No se pudo eliminar la configuración de correo.' });
  }
});

app.post('/api/admin/mail-settings/test', requireAdmin, async (req: AuthRequest, res) => {
  try {
    if (!isMailConfigured()) {
      return res.status(400).json({ error: 'No hay un correo de envío configurado.' });
    }
    const to = sanitizeText(req.body?.to, 180);
    if (!isValidEmail(to)) {
      return res.status(400).json({ error: 'El correo de destino no es válido.' });
    }
    const [st] = await db.select({ clinicName: clinicSettings.clinicName }).from(clinicSettings).limit(1);
    await sendTestEmail(to, st?.clinicName || 'Reservas');
    res.json({ ok: true });
  } catch (error) {
    console.error('Error enviando correo de prueba:', error);
    res.status(502).json({ error: friendlyMailError(error) });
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
    const logoUrl = body.logoUrl;
    const paymentQrImage = body.paymentQrImage;
    const paymentBankName = sanitizeText(body.paymentBankName, 120);
    const paymentAccountHolder = sanitizeText(body.paymentAccountHolder, 120);
    const paymentAccountNumber = sanitizeText(body.paymentAccountNumber, 120);
    const paymentInstructions = sanitizeText(body.paymentInstructions, 800);
    const holdRaw = Number(body.unpaidHoldHours);
    const unpaidHoldHours = Number.isFinite(holdRaw)
      ? Math.max(0, Math.min(720, Math.round(holdRaw)))
      : 24;
    const bt = isBusinessType(body.businessType) ? body.businessType : undefined;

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
    const currentLogo = existing[0]?.logoUrl || '';

    const finalHero =
      typeof heroImageUrl === 'string' && isValidImageInput(heroImageUrl, false)
        ? heroImageUrl.trim()
        : currentHero;

    // Logo: texto vacío = quitar logo; imagen válida = reemplazar; si no se envía, se conserva.
    let finalLogo = currentLogo;
    if (typeof logoUrl === 'string') {
      const trimmedLogo = logoUrl.trim();
      if (trimmedLogo === '') {
        finalLogo = '';
      } else if (isValidImageInput(trimmedLogo, false)) {
        finalLogo = trimmedLogo;
      } else {
        return res.status(400).json({ error: 'El logo debe ser una imagen PNG, JPG o WEBP válida.' });
      }
    }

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
        logoUrl: finalLogo,
          paymentQrImage: finalQr,
          paymentBankName,
          paymentAccountHolder,
          paymentAccountNumber,
          paymentInstructions,
          unpaidHoldHours,
          businessType: bt ?? 'medical',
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
        logoUrl: finalLogo,
        paymentQrImage: finalQr,
        paymentBankName,
        paymentAccountHolder,
        paymentAccountNumber,
        paymentInstructions,
        unpaidHoldHours,
        ...(bt ? { businessType: bt } : {}),
        updatedAt: new Date(),
      })
      .where(eq(clinicSettings.id, existing[0].id))
      .returning();

    void refreshMailContext();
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
    const currency = sanitizeText(body.currency || 'BOB', 10) || 'BOB';
    const isActive = body.isActive !== false;
    const sortOrder = Number(body.sortOrder) || 0;
    const capacity = Math.max(1, Math.min(50, Math.round(Number(body.capacity)) || 1));
    const scheduleJson = validateScheduleJson(body.scheduleJson);

    if (name.length < 2) {
      return res.status(400).json({ error: 'Ingresa el nombre.' });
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
        capacity,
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
    res.status(500).json({ error: 'No se pudo crear el registro.' });
  }
});

app.put('/api/admin/specialties/:id', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID inválido.' });
    }

    const body = req.body || {};
    const name = sanitizeText(body.name, 120);
    const description = sanitizeText(body.description, 600);
    const durationMinutes = Number(body.durationMinutes) || 30;
    const priceCents = Math.max(0, Math.round(Number(body.priceCents) || 0));
    const currency = sanitizeText(body.currency || 'BOB', 10) || 'BOB';
    const isActive = body.isActive !== false;
    const sortOrder = Number(body.sortOrder) || 0;
    const capacity = Math.max(1, Math.min(50, Math.round(Number(body.capacity)) || 1));
    const scheduleJson = validateScheduleJson(body.scheduleJson);

    if (name.length < 2) {
      return res.status(400).json({ error: 'Ingresa el nombre.' });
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
        capacity,
        priceCents,
        currency,
        scheduleJson,
        isActive,
        sortOrder,
      })
      .where(eq(specialties.id, id))
      .returning();

    if (updated.length === 0) {
      return res.status(404).json({ error: 'Registro no encontrado.' });
    }

    res.json({ specialty: updated[0] });
  } catch (error) {
    console.error('Error updating specialty:', error);
    res.status(500).json({ error: 'No se pudo actualizar el registro.' });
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
        message: 'Tiene reservas registradas, por lo que se desactivó en lugar de eliminarse.',
      });
    }

    await db.delete(specialties).where(eq(specialties.id, id));
    res.json({ deleted: true });
  } catch (error) {
    console.error('Error deleting specialty:', error);
    res.status(500).json({ error: 'No se pudo eliminar el registro.' });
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
      return res.status(400).json({ error: 'Nombre, cargo y servicio son obligatorios.' });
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
      return res.status(400).json({ error: 'ID inválido.' });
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
      return res.status(400).json({ error: 'La fotografía no es válida.' });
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
      return res.status(404).json({ error: 'Perfil no encontrado.' });
    }

    res.json({ doctor: updated[0] });
  } catch (error) {
    console.error('Error updating doctor:', error);
    res.status(500).json({ error: 'No se pudo actualizar el perfil.' });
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

      try {
        await sendClinicNotificationEmail({
          clinicName: settings?.clinicName || 'Centro Médico',
          businessType: settings?.businessType,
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
          paymentPending: appt.receiptImage === '',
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
        // Solo se marca el pago como verificado si el paciente envió un comprobante.
        paymentVerified: appt.receiptImage !== '',
        paymentVerifiedAt: appt.receiptImage !== '' ? appt.paymentVerifiedAt || new Date() : null,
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

    if (sendEmail) {
      try {
        await sendClinicNotificationEmail({
          clinicName: settings?.clinicName || 'Centro Médico',
          businessType: settings?.businessType,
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
          cancellationReason:
            adminNotes ||
            (appt.status === 'pending_payment'
              ? 'No se recibió el pago de la reserva dentro del plazo establecido.'
              : ''),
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

  setInterval(() => void expireUnpaidAppointments(), 5 * 60 * 1000);
  void expireUnpaidAppointments();

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
