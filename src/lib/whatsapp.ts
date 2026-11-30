import { vocabFor } from './vocabulary';

export function normalizeBoMobile(raw: string): string | null {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('00591')) digits = digits.slice(5);
  else if (digits.startsWith('591') && digits.length === 11) digits = digits.slice(3);
  return /^[67]\d{7}$/.test(digits) ? `591${digits}` : null;
}

interface WhatsappAppointment {
  status: 'pending_payment' | 'pending_validation' | 'confirmed' | 'cancelled';
  paymentVerified?: boolean;
  patientName: string;
  patientPhone: string;
  bookingCode: string;
  specialtyName: string;
  appointmentDate: string;
  appointmentTime: string;
}

export function buildWhatsappLink(
  appt: WhatsappAppointment,
  clinicName: string,
  businessType?: string
): string | null {
  const phone = normalizeBoMobile(appt.patientPhone);
  if (!phone) return null;
  const v = vocabFor(businessType);
  const ap = v.appointment.toLowerCase();
  const detail = `${appt.specialtyName}, ${appt.appointmentDate} a las ${appt.appointmentTime}`;
  const hello = `Hola ${appt.patientName}, `;
  let text: string;
  if (appt.status === 'confirmed') {
    text = `${hello}tu ${ap} ${appt.bookingCode} (${detail}) en ${clinicName} está confirmada.${appt.paymentVerified === false ? ` El pago se realiza ${v.atPlace}.` : ''} ¡Te esperamos!`;
  } else if (appt.status === 'cancelled') {
    text = `${hello}lamentamos informarte que tu ${ap} ${appt.bookingCode} (${detail}) en ${clinicName} fue cancelada. Escríbenos si deseas reagendar.`;
  } else if (appt.status === 'pending_payment') {
    text = `${hello}tu horario ${appt.bookingCode} (${detail}) en ${clinicName} está reservado. Para confirmarlo, realiza el pago y envíanos el comprobante.`;
  } else {
    text = `${hello}recibimos tu comprobante de la ${ap} ${appt.bookingCode} (${detail}) en ${clinicName} y lo estamos validando.`;
  }
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

interface ReminderInput {
  patientName: string;
  bookingCode: string;
  specialtyName: string;
  appointmentDate: string;
  appointmentTime: string;
  priceFormatted: string;
  clinicName: string;
  address: string;
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  holdHours: number;
  hasReceipt: boolean;
  businessType?: string;
}

export function buildBookingReminderText(i: ReminderInput): string {
  const v = vocabFor(i.businessType);
  const ap = v.appointment.toLowerCase();
  const lines = [
    `Hola ${i.patientName}, tu reserva en ${i.clinicName} quedó registrada.`,
    '',
    `Código: ${i.bookingCode}`,
    `${i.specialtyName}`,
    `Fecha y hora: ${i.appointmentDate} a las ${i.appointmentTime}`,
    `Dirección: ${i.address}`,
    '',
  ];
  if (i.hasReceipt) {
    lines.push('Recibimos tu comprobante; te avisaremos cuando se valide el pago.');
  } else {
    lines.push(
      `Recordatorio de pago (${i.priceFormatted}):`,
      `Banco: ${i.bankName}`,
      `Titular: ${i.accountHolder}`,
      `Cuenta: ${i.accountNumber}`,
      i.holdHours > 0
        ? `Envía tu comprobante dentro de ${i.holdHours} horas para no perder tu horario.`
        : `Envía tu comprobante para confirmar tu ${ap}.`,
      `Puedes enviarlo desde nuestro sitio, en "Consultar ${ap}", con tu código y correo.`
    );
  }
  return lines.join('\n');
}

export function whatsappLinkTo(rawPhone: string, text: string): string | null {
  const phone = normalizeBoMobile(rawPhone);
  return phone ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : null;
}
