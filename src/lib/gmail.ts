import { escapeHtml, stripHeaderNewlines } from './validation.ts';

interface ConfirmationEmailParams {
  accessToken: string;
  senderEmail: string;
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
}

function encodeBase64Url(str: string): string {
  return Buffer.from(str, 'utf-8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function encodeSubjectUtf8(subject: string): string {
  const clean = stripHeaderNewlines(subject);
  return `=?UTF-8?B?${Buffer.from(clean, 'utf-8').toString('base64')}?=`;
}

export async function sendClinicNotificationEmail(
  params: ConfirmationEmailParams
): Promise<{ messageId: string }> {
  const safeTo = stripHeaderNewlines(params.patientEmail);
  const safeClinicName = stripHeaderNewlines(params.clinicName);
  const safeFrom = stripHeaderNewlines(params.senderEmail);

  const isConfirmed = params.type === 'confirmed';
  const subjectText = isConfirmed
    ? `Cita confirmada (${params.bookingCode}) - ${safeClinicName}`
    : `Actualización de cita (${params.bookingCode}) - ${safeClinicName}`;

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
            <p style="margin: 0 0 6px 0; font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.85;">Confirmación de Cita</p>
            <h1 style="margin: 0; font-size: 22px; font-weight: 600;">${htmlClinic}</h1>
          </div>
          <div style="padding: 28px;">
            <p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.6;">Hola <strong>${htmlPatient}</strong>,</p>
            <p style="margin: 0 0 20px 0; font-size: 15px; line-height: 1.6;">
              Hemos verificado exitosamente tu comprobante de transferencia (Ref. <strong>${htmlRef}</strong>). Tu cita médica ha quedado <strong>confirmada</strong> con los siguientes detalles:
            </p>
            <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 14px;">
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #EFECE6; color: #5C645E;">Código de reserva</td>
                <td style="padding: 10px 0; border-bottom: 1px solid #EFECE6; text-align: right; font-weight: 600;">${htmlCode}</td>
              </tr>
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #EFECE6; color: #5C645E;">Especialidad</td>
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
                <td style="padding: 10px 0; color: #5C645E;">Valor validado</td>
                <td style="padding: 10px 0; text-align: right; font-weight: 600;">${htmlPrice}</td>
              </tr>
            </table>
            <div style="background-color: #FAF9F6; border: 1px solid #E5E2DC; border-radius: 6px; padding: 14px 16px; font-size: 13px; line-height: 1.5; color: #4A524D;">
              <strong>Dirección:</strong> ${htmlAddress}<br />
              <strong>Teléfono de contacto:</strong> ${htmlPhone}<br />
              Te recomendamos llegar 10 minutos antes de tu cita.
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
              Tu solicitud de cita <strong>${htmlCode}</strong> para <strong>${htmlSpecialty}</strong> (${htmlDate} a las ${htmlTime}) ha sido cancelada.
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

  const rawHeaders = [
    `From: "${safeClinicName}" <${safeFrom}>`,
    `To: ${safeTo}`,
    `Subject: ${encodeSubjectUtf8(subjectText)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(htmlBody, 'utf-8').toString('base64'),
  ].join('\r\n');

  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      raw: encodeBase64Url(rawHeaders),
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gmail API respondió ${response.status}: ${errText}`);
  }

  const data = (await response.json()) as { id?: string };
  return { messageId: data.id || '' };
}
