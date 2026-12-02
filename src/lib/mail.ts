import { createTransport, type Transporter } from 'nodemailer';
import { escapeHtml, stripHeaderNewlines } from './validation.ts';
import { vocabFor } from './vocabulary.ts';

interface ConfirmationEmailParams {
  clinicName: string;
  clinicAddress: string;
  clinicPhone: string;
  patientName: string;
  patientEmail: string;
  bookingCode: string;
  specialtyName: string;
  appointmentDate: string;
  appointmentTime: string;
  durationMinutes: number;
  priceFormatted: string;
  receiptReference: string;
  primaryColor: string;
  type: 'confirmed' | 'cancelled';
  cancellationReason?: string;
  paymentPending?: boolean;
  businessType?: string;
}

export interface MailOverride {
  host: string;
  port: number;
  user: string;
  pass: string;
}

let transport: Transporter | null = null;
let override: MailOverride | null = null;
let replyToAddress = '';

/** Configuración de correo guardada desde el panel (null = usar variables de entorno). */
export function setMailOverride(cfg: MailOverride | null): void {
  override = cfg;
  transport = null;
}

export function setMailReplyTo(email: string): void {
  replyToAddress = stripHeaderNewlines(email || '');
}

function replyToOpt(): { replyTo?: string } {
  return replyToAddress ? { replyTo: replyToAddress } : {};
}

export function mailSource(): 'panel' | 'server' | 'none' {
  if (override) return 'panel';
  return process.env.SMTP_USER && process.env.SMTP_PASS ? 'server' : 'none';
}

export function isMailConfigured(): boolean {
  return mailSource() !== 'none';
}

function buildTransport(cfg: MailOverride): Transporter {
  return createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });
}

function activeConfig(): MailOverride {
  if (override) return override;
  return {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
  };
}

function getTransport(): Transporter {
  if (!isMailConfigured()) {
    throw new Error('El envío de correo no está configurado.');
  }
  if (!transport) {
    transport = buildTransport(activeConfig());
  }
  return transport;
}

function fromAddress(): string {
  const raw = stripHeaderNewlines(override ? override.user : process.env.SMTP_FROM || process.env.SMTP_USER || '');
  const match = raw.match(/<([^>]+)>/);
  return (match ? match[1] : raw).trim();
}

export function friendlyMailError(err: unknown): string {
  const e = err as { code?: string; responseCode?: number };
  if (e?.code === 'EAUTH' || e?.responseCode === 535) {
    return 'El servidor rechazó el usuario o la contraseña. En Gmail debes usar una contraseña de aplicación (no la contraseña normal) y tener activada la verificación en dos pasos.';
  }
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ENOTFOUND', 'ECONNREFUSED', 'EDNS'].includes(e?.code || '')) {
    return 'No se pudo conectar con el servidor de correo. Revisa el servidor y el puerto.';
  }
  return 'No se pudo validar la configuración de correo.';
}

export async function verifyMailConfig(cfg: MailOverride): Promise<void> {
  const t = buildTransport(cfg);
  try {
    await t.verify();
  } finally {
    t.close();
  }
}

export async function sendTestEmail(to: string, clinicName: string): Promise<void> {
  const name = stripHeaderNewlines(clinicName);
  await getTransport().sendMail({
    from: { name, address: fromAddress() },
    ...replyToOpt(),
    to,
    subject: `Prueba de correo · ${name}`,
    text: 'Este es un correo de prueba. Si lo recibes, el envío de correos de tu sistema de reservas funciona correctamente.',
  });
}

export async function sendClinicNotificationEmail(
  params: ConfirmationEmailParams
): Promise<{ messageId: string }> {
  const safeTo = stripHeaderNewlines(params.patientEmail);
  const safeClinicName = stripHeaderNewlines(params.clinicName);
  const v = vocabFor(params.businessType);
  const ap = v.appointment.toLowerCase();

  const isConfirmed = params.type === 'confirmed';
  const subjectText = isConfirmed
    ? `${v.appointment} confirmada (${params.bookingCode}) - ${safeClinicName}`
    : `Actualización de ${ap} (${params.bookingCode}) - ${safeClinicName}`;

  const htmlClinic = escapeHtml(params.clinicName);
  const htmlPatient = escapeHtml(params.patientName);
  const htmlCode = escapeHtml(params.bookingCode);
  const htmlSpecialty = escapeHtml(params.specialtyName);
  const htmlDate = escapeHtml(params.appointmentDate);
  const htmlTime = escapeHtml(params.appointmentTime);
  const htmlPrice = escapeHtml(params.priceFormatted);
  const htmlRef = escapeHtml(params.receiptReference);
  const htmlAddress = escapeHtml(params.clinicAddress);
  const htmlPhone = escapeHtml(params.clinicPhone);
  const htmlReason = escapeHtml(
    params.cancellationReason || 'No fue posible validar el comprobante o el horario fue ajustado.'
  );
  const accentHex = /^#[0-9A-Fa-f]{6}$/.test(params.primaryColor)
    ? params.primaryColor
    : '#1F5E5B';

  const htmlBody = isConfirmed
    ? `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #FAF9F6; padding: 32px 16px; color: #1A1F1C;">
        <div style="max-width: 560px; margin: 0 auto; background-color: #FFFFFF; border: 1px solid #E5E2DC; border-radius: 8px; overflow: hidden;">
          <div style="background-color: ${accentHex}; padding: 24px 28px; color: #FFFFFF;">
            <p style="margin: 0 0 6px 0; font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.85;">Confirmación de ${v.appointment}</p>
            <h1 style="margin: 0; font-size: 22px; font-weight: 600;">${htmlClinic}</h1>
          </div>
          <div style="padding: 28px;">
            <p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.6;">Hola <strong>${htmlPatient}</strong>,</p>
            <p style="margin: 0 0 20px 0; font-size: 15px; line-height: 1.6;">
              ${params.paymentPending ? `Tu ${ap} ha quedado <strong>confirmada</strong>. El pago se realizará ${v.atPlace}. Estos son los detalles:` : 'Hemos verificado exitosamente tu comprobante de transferencia (Ref. <strong>' + htmlRef + '</strong>). Tu ' + ap + ' ha quedado <strong>confirmada</strong> con los siguientes detalles:'}
            </p>
            <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 14px;">
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #EFECE6; color: #5C645E;">Código de reserva</td>
                <td style="padding: 10px 0; border-bottom: 1px solid #EFECE6; text-align: right; font-weight: 600;">${htmlCode}</td>
              </tr>
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #EFECE6; color: #5C645E;">${v.service}</td>
                <td style="padding: 10px 0; border-bottom: 1px solid #EFECE6; text-align: right; font-weight: 600;">${htmlSpecialty}</td>
              </tr>
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #EFECE6; color: #5C645E;">Fecha</td>
                <td style="padding: 10px 0; border-bottom: 1px solid #EFECE6; text-align: right; font-weight: 600;">${htmlDate}</td>
              </tr>
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #EFECE6; color: #5C645E;">Hora</td>
                <td style="padding: 10px 0; border-bottom: 1px solid #EFECE6; text-align: right; font-weight: 600;">${htmlTime} (${params.durationMinutes} min)</td>
              </tr>
              <tr>
                <td style="padding: 10px 0; color: #5C645E;">${params.paymentPending ? 'Valor a pagar ${v.atPlace}' : 'Valor validado'}</td>
                <td style="padding: 10px 0; text-align: right; font-weight: 600;">${htmlPrice}</td>
              </tr>
            </table>
            <div style="background-color: #FAF9F6; border: 1px solid #E5E2DC; border-radius: 6px; padding: 14px 16px; font-size: 13px; line-height: 1.5; color: #4A524D;">
              <strong>Dirección:</strong> ${htmlAddress}<br />
              <strong>Teléfono de contacto:</strong> ${htmlPhone}<br />
              Te recomendamos llegar 10 minutos antes de tu ${ap}.
            </div>
          </div>
        </div>
      </div>
    `
    : `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #FAF9F6; padding: 32px 16px; color: #1A1F1C;">
        <div style="max-width: 560px; margin: 0 auto; background-color: #FFFFFF; border: 1px solid #E5E2DC; border-radius: 8px; overflow: hidden;">
          <div style="background-color: #2B2F2C; padding: 24px 28px; color: #FFFFFF;">
            <p style="margin: 0 0 6px 0; font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.85;">Actualización de Reserva</p>
            <h1 style="margin: 0; font-size: 22px; font-weight: 600;">${htmlClinic}</h1>
          </div>
          <div style="padding: 28px;">
            <p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.6;">Hola <strong>${htmlPatient}</strong>,</p>
            <p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.6;">
              Tu solicitud de ${ap} <strong>${htmlCode}</strong> para <strong>${htmlSpecialty}</strong> (${htmlDate} a las ${htmlTime}) ha sido cancelada.
            </p>
            <p style="margin: 0 0 20px 0; font-size: 14px; color: #4A524D;">
              <strong>Motivo:</strong> ${htmlReason}
            </p>
            <p style="margin: 0; font-size: 13px; color: #5C645E;">
              Si necesitas reagendar o aclarar detalles de tu transferencia, contáctanos al ${htmlPhone}.
            </p>
          </div>
        </div>
      </div>
    `;

  const info = await getTransport().sendMail({
    from: { name: safeClinicName, address: fromAddress() },
    ...replyToOpt(),
    to: safeTo,
    subject: stripHeaderNewlines(subjectText),
    html: htmlBody,
  });

  return { messageId: info.messageId || '' };
}


interface BookingReceivedEmailParams {
  clinicName: string;
  clinicAddress: string;
  clinicPhone: string;
  primaryColor: string;
  patientName: string;
  patientEmail: string;
  bookingCode: string;
  specialtyName: string;
  appointmentDate: string;
  appointmentTime: string;
  durationMinutes: number;
  priceFormatted: string;
  hasReceipt: boolean;
  holdHours: number;
  paymentBankName: string;
  paymentAccountHolder: string;
  paymentAccountNumber: string;
  businessType?: string;
}

export async function sendBookingReceivedEmail(
  params: BookingReceivedEmailParams
): Promise<{ messageId: string }> {
  const accent = /^#[0-9A-Fa-f]{6}$/.test(params.primaryColor) ? params.primaryColor : '#1F5E5B';
  const e = escapeHtml;
  const v = vocabFor(params.businessType);
  const ap = v.appointment.toLowerCase();
  const row = (label: string, value: string, last = false) =>
    `<tr><td style="padding:10px 0;${last ? '' : 'border-bottom:1px solid #EFECE6;'}color:#5C645E;">${label}</td><td style="padding:10px 0;${last ? '' : 'border-bottom:1px solid #EFECE6;'}text-align:right;font-weight:600;">${value}</td></tr>`;

  const payBlock = params.hasReceipt
    ? `<p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;">Recibimos tu comprobante y lo estamos validando. Te avisaremos cuando tu ${ap} quede confirmada.</p>`
    : `<div style="background:#FFF8EC;border:1px solid #F0D9A8;border-radius:6px;padding:14px 16px;font-size:13px;line-height:1.6;color:#5A4410;margin-bottom:20px;">
         <strong>Recordatorio de pago.</strong> Tu horario está reservado, pero la ${ap} se confirma cuando recibimos tu comprobante${params.holdHours > 0 ? ` (tienes <strong>${params.holdHours} horas</strong>; pasado ese plazo la reserva se libera)` : ''}.<br />
         Banco: <strong>${e(params.paymentBankName)}</strong><br />
         Titular: <strong>${e(params.paymentAccountHolder)}</strong><br />
         Cuenta: <strong>${e(params.paymentAccountNumber)}</strong><br />
         Monto: <strong>${e(params.priceFormatted)}</strong><br />
         Para enviar el comprobante, entra a nuestro sitio y usa la opción &laquo;Consultar ${ap}&raquo; con tu código y este correo.
       </div>`;

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAF9F6;padding:32px 16px;color:#1A1F1C;">
      <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E2DC;border-radius:8px;overflow:hidden;">
        <div style="background:${accent};padding:24px 28px;color:#FFFFFF;">
          <p style="margin:0 0 6px 0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.85;">Reserva recibida</p>
          <h1 style="margin:0;font-size:22px;font-weight:600;">${e(params.clinicName)}</h1>
        </div>
        <div style="padding:28px;">
          <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;">Hola <strong>${e(params.patientName)}</strong>, registramos tu reserva. <strong>Guarda tu código</strong>: lo necesitas para consultar tu ${ap}.</p>
          <table style="width:100%;border-collapse:collapse;margin-bottom:20px;font-size:14px;">
            ${row('Código de reserva', e(params.bookingCode))}
            ${row(v.service, e(params.specialtyName))}
            ${row('Fecha', e(params.appointmentDate))}
            ${row('Hora', `${e(params.appointmentTime)} (${params.durationMinutes} min)`)}
            ${row('Valor', e(params.priceFormatted), true)}
          </table>
          ${payBlock}
          <div style="background:#FAF9F6;border:1px solid #E5E2DC;border-radius:6px;padding:14px 16px;font-size:13px;line-height:1.5;color:#4A524D;">
            <strong>Dirección:</strong> ${e(params.clinicAddress)}<br />
            <strong>Teléfono de contacto:</strong> ${e(params.clinicPhone)}<br />
            Te recomendamos llegar 10 minutos antes de tu ${ap}.
          </div>
        </div>
      </div>
    </div>`;

  const info = await getTransport().sendMail({
    from: { name: stripHeaderNewlines(params.clinicName), address: fromAddress() },
    ...replyToOpt(),
    to: stripHeaderNewlines(params.patientEmail),
    subject: stripHeaderNewlines(`Reserva recibida (${params.bookingCode}) - ${params.clinicName}`),
    html,
  });
  return { messageId: info.messageId || '' };
}
