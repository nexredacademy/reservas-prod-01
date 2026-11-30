import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  FileImage,
  Upload,
} from 'lucide-react';
import { ClinicSettings, Specialty, TimeSlot } from '../types/clinic';
import { compressImageFileToDataUrl, DAY_LABELS, formatCurrency } from '../lib/imageUpload';
import { buildBookingReminderText, whatsappLinkTo } from '../lib/whatsapp';
import { vocabFor } from '../lib/vocabulary';
import { SafeImage } from './SafeImage';

interface BookingSectionProps {
  settings: ClinicSettings;
  specialties: Specialty[];
  selectedSpecialtyId: number | null;
  onSelectSpecialty: (id: number) => void;
}

interface CreatedAppointmentSummary {
  bookingCode: string;
  specialtyName: string;
  appointmentDate: string;
  appointmentTime: string;
  durationMinutes: number;
  priceCents: number;
  patientName: string;
  patientEmail: string;
  receiptReference: string;
}

const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

function toDateStr(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function BookingSection({
  settings,
  specialties,
  selectedSpecialtyId,
  onSelectSpecialty,
}: BookingSectionProps) {
  const v = vocabFor(settings.businessType);
  const ap = v.appointment.toLowerCase();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const today = useMemo(() => new Date(), []);
  const todayStr = useMemo(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(today), [today]);

  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedTime, setSelectedTime] = useState<string>('');
  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [slotsError, setSlotsError] = useState('');

  // Paso 2: datos del paciente
  const [patientName, setPatientName] = useState('');
  const [patientEmail, setPatientEmail] = useState('');
  const [patientPhone, setPatientPhone] = useState('');
  const [notes, setNotes] = useState('');

  // Paso 3: comprobante de transferencia
  const [receiptImage, setReceiptImage] = useState('');
  const [receiptFileName, setReceiptFileName] = useState('');
  const [receiptReference, setReceiptReference] = useState('');
  const [receiptPayerName, setReceiptPayerName] = useState('');
  const [receiptBank, setReceiptBank] = useState('');
  const [copiedAccount, setCopiedAccount] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [createdBooking, setCreatedBooking] = useState<CreatedAppointmentSummary | null>(null);

  const activeSpecialty = useMemo(
    () => specialties.find((s) => s.id === selectedSpecialtyId) || specialties[0] || null,
    [specialties, selectedSpecialtyId]
  );

  // Seleccionar automáticamente el primer día hábil disponible al cambiar especialidad
  useEffect(() => {
    if (!activeSpecialty) return;
    if (selectedSpecialtyId !== activeSpecialty.id) {
      onSelectSpecialty(activeSpecialty.id);
    }

    const findFirstValidDate = () => {
      const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      for (let i = 0; i < 45; i++) {
        const dayKey = String(cursor.getDay());
        const cfg = activeSpecialty.scheduleJson?.[dayKey];
        if (cfg?.enabled) {
          return toDateStr(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
        }
        cursor.setDate(cursor.getDate() + 1);
      }
      return todayStr;
    };

    const nextDate = findFirstValidDate();
    setSelectedDate(nextDate);
    setSelectedTime('');
  }, [activeSpecialty?.id]);

  // Cargar disponibilidad cuando cambia especialidad o fecha
  useEffect(() => {
    if (!activeSpecialty || !selectedDate) return;
    let cancelled = false;
    setLoadingSlots(true);
    setSlotsError('');

    fetch(
      `/api/public/availability?specialtyId=${encodeURIComponent(
        activeSpecialty.id
      )}&date=${encodeURIComponent(selectedDate)}`
    )
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'No se pudieron cargar los horarios.');
        return data;
      })
      .then((data) => {
        if (!cancelled) {
          setSlots(data.slots || []);
          setSelectedTime((prev) => {
            const stillAvailable = (data.slots || []).some(
              (s: TimeSlot) => s.time === prev && s.available
            );
            return stillAvailable ? prev : '';
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSlotsError(err instanceof Error ? err.message : 'Error al consultar horarios.');
          setSlots([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSlots(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeSpecialty?.id, selectedDate]);

  const calendarDays = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    // Lunes=0 .. Domingo=6
    const startOffset = (firstDay.getDay() + 6) % 7;
    const cells: { day: number | null; dateStr: string; enabled: boolean }[] = [];

    for (let i = 0; i < startOffset; i++) {
      cells.push({ day: null, dateStr: '', enabled: false });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = toDateStr(viewYear, viewMonth, d);
      const jsDay = String(new Date(viewYear, viewMonth, d).getDay());
      const scheduleEnabled = Boolean(activeSpecialty?.scheduleJson?.[jsDay]?.enabled);
      const isFutureOrToday = dateStr >= todayStr;
      cells.push({
        day: d,
        dateStr,
        enabled: scheduleEnabled && isFutureOrToday,
      });
    }
    return cells;
  }, [viewYear, viewMonth, activeSpecialty, todayStr]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleReceiptUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError('');
    try {
      const compressed = await compressImageFileToDataUrl(file, 1400, 0.85);
      setReceiptImage(compressed);
      setReceiptFileName(file.name);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Error al procesar el comprobante.');
    }
  };

  const handleCopyAccount = async () => {
    try {
      await navigator.clipboard.writeText(settings.paymentAccountNumber);
      setCopiedAccount(true);
      setTimeout(() => setCopiedAccount(false), 2000);
    } catch {
      setCopiedAccount(false);
    }
  };

  const handleContinueToPatient = () => {
    if (!activeSpecialty || !selectedDate || !selectedTime) {
      setFormError(`Selecciona ${v.aService}, fecha y horario disponible para continuar.`);
      return;
    }
    setFormError('');
    setStep(2);
  };

  const handleContinueToPayment = (e: FormEvent) => {
    e.preventDefault();
    if (patientName.trim().length < 3) {
      setFormError('Por favor ingresa tu nombre completo.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patientEmail.trim())) {
      setFormError('Por favor ingresa un correo electrónico válido.');
      return;
    }
    if (!/^[2-467]\d{7}$/.test(patientPhone.replace(/[\s().-]/g, '').replace(/^(\+591|00591)/, ''))) {
      setFormError('Ingresa un teléfono boliviano válido de 8 dígitos (por ejemplo 71234567).');
      return;
    }
    if (!receiptPayerName.trim()) {
      setReceiptPayerName(patientName.trim());
    }
    setFormError('');
    setStep(3);
  };

  const handleSubmitBooking = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeSpecialty) return;
    if (receiptImage && (receiptReference.trim().length < 2 || receiptPayerName.trim().length < 2)) {
      setFormError('Ingresa el número de referencia y el nombre del titular de la transferencia.');
      return;
    }

    setSubmitting(true);
    setFormError('');
    try {
      const res = await fetch('/api/public/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          specialtyId: activeSpecialty.id,
          appointmentDate: selectedDate,
          appointmentTime: selectedTime,
          patientName: patientName.trim(),
          patientEmail: patientEmail.trim(),
          patientPhone: patientPhone.trim(),
          notes: notes.trim(),
          ...(receiptImage
            ? {
                receiptImage,
                receiptReference: receiptReference.trim(),
                receiptPayerName: receiptPayerName.trim(),
                receiptBank: receiptBank.trim(),
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo completar tu reserva.');
      }

      setCreatedBooking(data.appointment);
      setStep(4);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Error al enviar la solicitud.');
    } finally {
      setSubmitting(false);
    }
  };

  const resetForNewBooking = () => {
    setCreatedBooking(null);
    setStep(1);
    setSelectedTime('');
    setNotes('');
    setReceiptImage('');
    setReceiptFileName('');
    setReceiptReference('');
    setReceiptBank('');
    setFormError('');
  };

  if (specialties.length === 0) {
    return (
      <section id="reservar" className="py-20 border-t border-[var(--clinic-border)]">
        <div className="max-w-6xl mx-auto px-6">
          <div className="bg-white border border-[var(--clinic-border)] rounded-lg p-10 text-center">
            <h2 className="font-display text-2xl font-semibold mb-2">
              Agenda en mantenimiento
            </h2>
            <p className="text-sm text-[var(--clinic-muted)]">
              Estamos configurando nuestros {v.services.toLowerCase()} y horarios disponibles.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section id="reservar" className="py-20 border-t border-[var(--clinic-border)]">
      <div className="max-w-6xl mx-auto px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
          <div>
            <p className="text-xs font-medium tracking-wider uppercase text-[var(--clinic-accent)] mb-2">
              Agendamiento en línea
            </p>
            <h2
              className="font-display text-3xl md:text-4xl font-semibold tracking-tight text-[var(--clinic-ink)]"
              style={{ textWrap: 'balance' }}
            >
              Reserva tu consulta en tres pasos
            </h2>
          </div>
          {step < 4 && (
            <div className="flex items-center gap-4 text-xs font-medium text-[var(--clinic-muted)] tabular-nums">
              <span className={step === 1 ? 'text-[var(--clinic-primary)] font-semibold' : ''}>
                01. {v.service} y horario
              </span>
              <span aria-hidden="true">/</span>
              <span className={step === 2 ? 'text-[var(--clinic-primary)] font-semibold' : ''}>
                02. Tus datos
              </span>
              <span aria-hidden="true">/</span>
              <span className={step === 3 ? 'text-[var(--clinic-primary)] font-semibold' : ''}>
                03. Pago QR y comprobante
              </span>
            </div>
          )}
        </div>

        {formError && (
          <div
            role="alert"
            className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {formError}
          </div>
        )}

        {step === 1 && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Selector de especialidad */}
            <div className="lg:col-span-4 space-y-3">
              <h3 className="text-sm font-semibold text-[var(--clinic-ink)] mb-3">
                Elige {v.aService}
              </h3>
              {specialties.map((spec) => {
                const isSelected = activeSpecialty?.id === spec.id;
                return (
                  <button
                    key={spec.id}
                    type="button"
                    onClick={() => {
                      onSelectSpecialty(spec.id);
                      setFormError('');
                    }}
                    className={`w-full text-left p-4 rounded-lg border transition-colors ${
                      isSelected
                        ? 'bg-white border-[var(--clinic-primary)] ring-1 ring-[var(--clinic-primary)]'
                        : 'bg-white/70 border-[var(--clinic-border)] hover:bg-white'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-3 mb-1">
                      <span className="font-semibold text-[var(--clinic-ink)]">
                        {spec.name}
                      </span>
                      <span className="font-mono-tabular text-sm font-semibold text-[var(--clinic-primary)] shrink-0">
                        {formatCurrency(spec.priceCents, spec.currency)}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--clinic-muted)] line-clamp-2 mb-2">
                      {spec.description}
                    </p>
                    <div className="flex items-center gap-2 text-xs text-[var(--clinic-muted)] tabular-nums">
                      <span>Duración: {spec.durationMinutes} min</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {DAY_LABELS.filter((d) => spec.scheduleJson?.[d.key]?.enabled)
                          .map((d) => d.short)
                          .join(', ') || 'Sin horario'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Calendario interactivo + slots */}
            <div className="lg:col-span-8 bg-white border border-[var(--clinic-border)] rounded-lg p-6 md:p-8">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {/* Calendario */}
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-sm font-semibold text-[var(--clinic-ink)] flex items-center gap-2">
                      <CalendarIcon className="w-4 h-4 text-[var(--clinic-primary)]" />
                      <span>
                        {MONTH_NAMES[viewMonth]} {viewYear}
                      </span>
                    </h3>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={handlePrevMonth}
                        aria-label="Mes anterior"
                        className="p-2 rounded-md border border-[var(--clinic-border)] hover:bg-[var(--clinic-surface)] transition-colors"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={handleNextMonth}
                        aria-label="Mes siguiente"
                        className="p-2 rounded-md border border-[var(--clinic-border)] hover:bg-[var(--clinic-surface)] transition-colors"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-7 gap-1 text-center text-xs text-[var(--clinic-muted)] mb-2">
                    {['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'].map((d) => (
                      <div key={d} className="py-1 font-medium">
                        {d}
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-1">
                    {calendarDays.map((cell, idx) => {
                      if (!cell.day) {
                        return <div key={`empty-${idx}`} className="h-10" />;
                      }
                      const isSelected = selectedDate === cell.dateStr;
                      return (
                        <button
                          key={cell.dateStr}
                          type="button"
                          disabled={!cell.enabled}
                          onClick={() => {
                            setSelectedDate(cell.dateStr);
                            setSelectedTime('');
                            setFormError('');
                          }}
                          className={`h-10 rounded-md text-sm font-mono-tabular transition-colors ${
                            isSelected
                              ? 'text-white font-semibold'
                              : cell.enabled
                              ? 'hover:bg-[var(--clinic-surface)] text-[var(--clinic-ink)] font-medium'
                              : 'text-[var(--clinic-muted)]/35 cursor-not-allowed'
                          }`}
                          style={
                            isSelected
                              ? { backgroundColor: 'var(--clinic-primary)' }
                              : undefined
                          }
                        >
                          {cell.day}
                        </button>
                      );
                    })}
                  </div>

                  <p className="mt-4 text-xs text-[var(--clinic-muted)]">
                    Solo se muestran habilitados los días en los que atiende{' '}
                    <span className="font-medium text-[var(--clinic-ink)]">
                      {activeSpecialty?.name}
                    </span>
                    .
                  </p>
                </div>

                {/* Horarios disponibles */}
                <div className="flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-sm font-semibold text-[var(--clinic-ink)] flex items-center gap-2">
                        <Clock className="w-4 h-4 text-[var(--clinic-primary)]" />
                        <span>Horarios disponibles</span>
                      </h3>
                      {selectedDate && (
                        <span className="text-xs font-mono-tabular text-[var(--clinic-muted)]">
                          {selectedDate}
                        </span>
                      )}
                    </div>

                    {loadingSlots ? (
                      <div className="grid grid-cols-3 gap-2">
                        {Array.from({ length: 9 }).map((_, idx) => (
                          <div
                            key={idx}
                            className="h-10 rounded-md bg-[var(--clinic-surface)] animate-pulse"
                          />
                        ))}
                      </div>
                    ) : slotsError ? (
                      <p className="text-sm text-red-700">{slotsError}</p>
                    ) : slots.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-[var(--clinic-border)] p-6 text-center text-sm text-[var(--clinic-muted)]">
                        No hay horarios de atención para esta fecha. Prueba seleccionando otro día en el calendario.
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                        {slots.map((slot) => {
                          const isSelected = selectedTime === slot.time;
                          return (
                            <button
                              key={slot.time}
                              type="button"
                              disabled={!slot.available}
                              onClick={() => {
                                setSelectedTime(slot.time);
                                setFormError('');
                              }}
                              className={`h-10 rounded-md border text-sm font-mono-tabular transition-colors ${
                                isSelected
                                  ? 'text-white border-transparent font-semibold'
                                  : slot.available
                                  ? 'border-[var(--clinic-border)] hover:border-[var(--clinic-primary)] text-[var(--clinic-ink)]'
                                  : 'border-transparent bg-[var(--clinic-surface)] text-[var(--clinic-muted)]/45 line-through cursor-not-allowed'
                              }`}
                              style={
                                isSelected
                                  ? { backgroundColor: 'var(--clinic-primary)' }
                                  : undefined
                              }
                            >
                              {slot.time}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="mt-6 pt-5 border-t border-[var(--clinic-border)] flex items-center justify-between gap-4">
                    <div className="text-xs text-[var(--clinic-muted)]">
                      {selectedTime ? (
                        <span>
                          Turno elegido:{' '}
                          <strong className="text-[var(--clinic-ink)] font-mono-tabular">
                            {selectedDate} · {selectedTime}
                          </strong>
                        </span>
                      ) : (
                        <span>Elige un horario libre para continuar</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleContinueToPatient}
                      disabled={!selectedDate || !selectedTime}
                      className="px-5 py-2.5 rounded-lg text-sm font-medium text-white transition-opacity disabled:opacity-40 whitespace-nowrap shrink-0"
                      style={{ backgroundColor: 'var(--clinic-primary)' }}
                    >
                      Continuar
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {step === 2 && activeSpecialty && (
          <form
            onSubmit={handleContinueToPayment}
            className="bg-white border border-[var(--clinic-border)] rounded-lg p-6 md:p-8 max-w-3xl mx-auto"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 pb-5 mb-6 border-b border-[var(--clinic-border)]">
              <div>
                <p className="text-xs text-[var(--clinic-muted)] mb-1">
                  Resumen del turno seleccionado
                </p>
                <p className="font-semibold text-[var(--clinic-ink)]">
                  {activeSpecialty.name} ·{' '}
                  <span className="font-mono-tabular">
                    {selectedDate} a las {selectedTime}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--clinic-primary)] hover:underline"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Cambiar horario</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className="block text-sm font-medium mb-1.5" htmlFor="patient-name">
                  Nombre completo del {v.client.toLowerCase()}
                </label>
                <input
                  id="patient-name"
                  type="text"
                  required
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  placeholder="Ej. María Fernanda López"
                  className="w-full rounded-lg border border-[var(--clinic-border)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--clinic-primary)]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1.5" htmlFor="patient-email">
                  Correo electrónico (recibirás tu confirmación)
                </label>
                <input
                  id="patient-email"
                  type="email"
                  required
                  value={patientEmail}
                  onChange={(e) => setPatientEmail(e.target.value)}
                  placeholder="correo@ejemplo.com"
                  className="w-full rounded-lg border border-[var(--clinic-border)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--clinic-primary)]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1.5" htmlFor="patient-phone">
                  Teléfono o WhatsApp
                </label>
                <input
                  id="patient-phone"
                  type="tel"
                  required
                  value={patientPhone}
                  onChange={(e) => setPatientPhone(e.target.value)}
                  placeholder="71234567"
                  className="w-full rounded-lg border border-[var(--clinic-border)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--clinic-primary)]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1.5" htmlFor="patient-notes">
                  Motivo de consulta (opcional)
                </label>
                <input
                  id="patient-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Breve descripción o síntoma principal"
                  className="w-full rounded-lg border border-[var(--clinic-border)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--clinic-primary)]"
                />
              </div>
            </div>

            <div className="mt-8 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-2.5 rounded-lg border border-[var(--clinic-border)] text-sm font-medium text-[var(--clinic-ink)] hover:bg-[var(--clinic-surface)]"
              >
                Volver
              </button>
              <button
                type="submit"
                className="px-6 py-2.5 rounded-lg text-sm font-medium text-white"
                style={{ backgroundColor: 'var(--clinic-primary)' }}
              >
                Continuar al pago por QR
              </button>
            </div>
          </form>
        )}

        {step === 3 && activeSpecialty && (
          <form
            onSubmit={handleSubmitBooking}
            className="bg-white border border-[var(--clinic-border)] rounded-lg p-6 md:p-8"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 pb-5 mb-6 border-b border-[var(--clinic-border)]">
              <div>
                <p className="text-xs text-[var(--clinic-muted)] mb-1">
                  Paso final · Verificación de transferencia
                </p>
                <h3 className="text-lg font-semibold text-[var(--clinic-ink)]">
                  Total a transferir:{' '}
                  <span className="font-mono-tabular text-[var(--clinic-primary)]">
                    {formatCurrency(activeSpecialty.priceCents, activeSpecialty.currency)}
                  </span>
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--clinic-primary)] hover:underline"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Editar mis datos</span>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              {/* Columna izquierda: QR + Datos bancarios */}
              <div className="lg:col-span-5 bg-[var(--clinic-surface)] border border-[var(--clinic-border)] rounded-lg p-6 flex flex-col items-center text-center">
                <p className="text-xs font-medium uppercase tracking-wider text-[var(--clinic-muted)] mb-3">
                  Código QR de pago
                </p>
                <div className="bg-white p-3 rounded-lg border border-[var(--clinic-border)] mb-4">
                  <SafeImage
                    src={settings.paymentQrImage}
                    alt="Código QR para transferencia bancaria"
                    fallbackTitle="QR bancario"
                    className="w-48 h-48 object-contain"
                  />
                </div>

                <div className="w-full text-left space-y-2 text-xs border-t border-[var(--clinic-border)] pt-4">
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--clinic-muted)]">Banco</span>
                    <span className="font-medium text-[var(--clinic-ink)]">
                      {settings.paymentBankName}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--clinic-muted)]">Titular</span>
                    <span className="font-medium text-[var(--clinic-ink)]">
                      {settings.paymentAccountHolder}
                    </span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-[var(--clinic-muted)]">Cuenta / CLABE</span>
                    <button
                      type="button"
                      onClick={handleCopyAccount}
                      className="inline-flex items-center gap-1.5 font-mono-tabular font-semibold text-[var(--clinic-primary)] hover:underline"
                    >
                      <span>{settings.paymentAccountNumber}</span>
                      {copiedAccount ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <p className="mt-4 text-xs text-[var(--clinic-muted)] text-left leading-relaxed">
                  {settings.paymentInstructions}
                </p>
              </div>

              {/* Columna derecha: Subir comprobante y datos de transferencia */}
              <div className="lg:col-span-7 space-y-5">
                <div>
                  <label className="block text-sm font-medium mb-2">
                    Imagen del comprobante de transferencia
                  </label>
                  <label className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--clinic-border)] bg-[var(--clinic-surface)]/60 p-6 cursor-pointer hover:bg-[var(--clinic-surface)] transition-colors">
                    {receiptImage ? (
                      <div className="flex flex-col sm:flex-row items-center gap-4 w-full">
                        <img
                          src={receiptImage}
                          alt="Vista previa del comprobante"
                          className="w-24 h-24 object-cover rounded-md border border-[var(--clinic-border)]"
                        />
                        <div className="text-left flex-1 min-w-0">
                          <p className="text-sm font-medium text-[var(--clinic-ink)] truncate">
                            {receiptFileName || 'Comprobante adjunto'}
                          </p>
                          <p className="text-xs text-[var(--clinic-primary)] mt-1">
                            Haz clic aquí para reemplazar la imagen
                          </p>
                        </div>
                      </div>
                    ) : (
                      <>
                        <Upload className="w-6 h-6 text-[var(--clinic-primary)] mb-2" />
                        <span className="text-sm font-medium text-[var(--clinic-ink)]">
                          Subir captura o foto del comprobante
                        </span>
                        <span className="text-xs text-[var(--clinic-muted)] mt-1">
                          Formatos PNG, JPG o WEBP
                        </span>
                      </>
                    )}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleReceiptUpload}
                      className="sr-only"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label
                      className="block text-sm font-medium mb-1.5"
                      htmlFor="receipt-ref"
                    >
                      Número de referencia / operación
                    </label>
                    <input
                      id="receipt-ref"
                      type="text"
                      value={receiptReference}
                      onChange={(e) => setReceiptReference(e.target.value)}
                      placeholder="Ej. TRF-904821"
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3.5 py-2.5 text-sm font-mono-tabular focus:outline-none focus:ring-2 focus:ring-[var(--clinic-primary)]"
                    />
                  </div>
                  <div>
                    <label
                      className="block text-sm font-medium mb-1.5"
                      htmlFor="receipt-payer"
                    >
                      Titular que realizó el pago
                    </label>
                    <input
                      id="receipt-payer"
                      type="text"
                      value={receiptPayerName}
                      onChange={(e) => setReceiptPayerName(e.target.value)}
                      placeholder="Nombre del titular"
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--clinic-primary)]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1.5" htmlFor="receipt-bank">
                    Banco emisor (opcional)
                  </label>
                  <input
                    id="receipt-bank"
                    type="text"
                    value={receiptBank}
                    onChange={(e) => setReceiptBank(e.target.value)}
                    placeholder="Ej. BBVA, Santander, Banco Pichincha..."
                    className="w-full rounded-lg border border-[var(--clinic-border)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--clinic-primary)]"
                  />
                </div>

                <div className="pt-4 border-t border-[var(--clinic-border)] flex flex-wrap items-center justify-between gap-4">
                  <p className="text-xs text-[var(--clinic-muted)] flex items-center gap-1.5">
                    <FileImage className="w-4 h-4 shrink-0" />
                    <span>{receiptImage ? 'Tu turno queda reservado mientras validamos el comprobante.' : `Puedes reservar ahora y pagar después.${settings.unpaidHoldHours > 0 ? ` Tienes ${settings.unpaidHoldHours} h para enviar tu comprobante.` : ''}`}</span>
                  </p>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-6 py-2.5 rounded-lg text-sm font-medium text-white disabled:opacity-60 whitespace-nowrap shrink-0"
                    style={{ backgroundColor: 'var(--clinic-primary)' }}
                  >
                    {submitting ? 'Registrando reserva...' : receiptImage ? 'Enviar reserva y comprobante' : 'Reservar y pagar después'}
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}

        {step === 4 && createdBooking && (
          <div className="bg-white border border-[var(--clinic-border)] rounded-lg p-8 max-w-2xl mx-auto">
            <div className="flex items-center gap-3 mb-4">
              <div
                className="w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0"
                style={{ backgroundColor: 'var(--clinic-primary)' }}
              >
                <Check className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-[var(--clinic-accent)] uppercase tracking-wider">
                  {createdBooking.receiptReference ? 'Solicitud recibida · Pendiente de validación' : 'Horario reservado · Pendiente de pago'}
                </p>
                <h3 className="font-display text-2xl font-semibold text-[var(--clinic-ink)]">
                  Código {createdBooking.bookingCode}
                </h3>
              </div>
            </div>

            {createdBooking.receiptReference ? (
              <p className="text-sm text-[var(--clinic-muted)] leading-relaxed mb-6">
                Hemos apartado temporalmente tu horario y recibido tu comprobante (Ref.{' '}
                <strong className="text-[var(--clinic-ink)] font-mono-tabular">
                  {createdBooking.receiptReference}
                </strong>
                ). Cuando el equipo administrativo verifique la transferencia, recibirás un
                correo automático de confirmación en{' '}
                <strong className="text-[var(--clinic-ink)]">
                  {createdBooking.patientEmail}
                </strong>
                .
              </p>
            ) : (
              <div className="mb-6 space-y-4">
                <p className="text-sm text-[var(--clinic-muted)] leading-relaxed">
                  Tu horario quedó reservado. <strong className="text-[var(--clinic-ink)]">Guarda tu código</strong>{' '}
                  (<span className="font-mono-tabular">{createdBooking.bookingCode}</span>): con él y tu correo
                  puedes consultar el estado de tu {ap} y enviar tu comprobante de pago desde la sección de
                  consulta de esta página.
                  {settings.unpaidHoldHours > 0 && (
                    <>
                      {' '}Para no perder tu horario, envía el comprobante dentro de las próximas{' '}
                      <strong className="text-[var(--clinic-ink)]">{settings.unpaidHoldHours} horas</strong>.
                    </>
                  )}
                </p>
                <div className="rounded-lg border border-[var(--clinic-border)] bg-[var(--clinic-surface)] p-4 flex flex-wrap items-start gap-4">
                  <SafeImage
                    src={settings.paymentQrImage}
                    alt="Código QR para transferencia bancaria"
                    fallbackTitle="QR bancario"
                    className="w-28 h-28 object-contain bg-white rounded border border-[var(--clinic-border)]"
                  />
                  <div className="text-xs space-y-1 text-[var(--clinic-muted)]">
                    <p>Banco: <span className="font-medium text-[var(--clinic-ink)]">{settings.paymentBankName}</span></p>
                    <p>Titular: <span className="font-medium text-[var(--clinic-ink)]">{settings.paymentAccountHolder}</span></p>
                    <p>Cuenta: <span className="font-mono-tabular font-medium text-[var(--clinic-ink)]">{settings.paymentAccountNumber}</span></p>
                  </div>
                </div>
              </div>
            )}

            <div className="border-t border-b border-[var(--clinic-border)] py-4 space-y-2 text-sm mb-6">
              <div className="flex justify-between">
                <span className="text-[var(--clinic-muted)]">{v.service}</span>
                <span className="font-medium">{createdBooking.specialtyName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--clinic-muted)]">Fecha y hora</span>
                <span className="font-mono-tabular font-medium">
                  {createdBooking.appointmentDate} · {createdBooking.appointmentTime}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--clinic-muted)]">{v.client}</span>
                <span className="font-medium">{createdBooking.patientName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--clinic-muted)]">Valor</span>
                <span className="font-mono-tabular font-semibold">
                  {formatCurrency(createdBooking.priceCents)}
                </span>
              </div>
            </div>

            {(() => {
              const reminder = buildBookingReminderText({
                patientName: createdBooking.patientName,
                bookingCode: createdBooking.bookingCode,
                specialtyName: createdBooking.specialtyName,
                appointmentDate: createdBooking.appointmentDate,
                appointmentTime: createdBooking.appointmentTime,
                priceFormatted: formatCurrency(createdBooking.priceCents),
                clinicName: settings.clinicName,
                address: settings.address,
                bankName: settings.paymentBankName,
                accountHolder: settings.paymentAccountHolder,
                accountNumber: settings.paymentAccountNumber,
                holdHours: settings.unpaidHoldHours,
                businessType: settings.businessType,
                hasReceipt: Boolean(createdBooking.receiptReference),
              });
              const toMe = whatsappLinkTo(patientPhone, reminder);
              const toClinic = whatsappLinkTo(
                settings.phone,
                `Hola, soy ${createdBooking.patientName}. Mi código de reserva es ${createdBooking.bookingCode}.`
              );
              return (
                <div className="mb-6 flex flex-wrap gap-2">
                  {toMe && (
                    <a
                      href={toMe}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-emerald-300 bg-emerald-50 text-xs font-medium text-emerald-900 hover:bg-emerald-100"
                    >
                      Enviarme el código por WhatsApp
                    </a>
                  )}
                  {toClinic && (
                    <a
                      href={toClinic}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[var(--clinic-border)] text-xs font-medium text-[var(--clinic-ink)] hover:bg-[var(--clinic-surface)]"
                    >
                      Escribir por WhatsApp
                    </a>
                  )}
                </div>
              );
            })()}

            <button
              type="button"
              onClick={resetForNewBooking}
              className="px-5 py-2.5 rounded-lg text-sm font-medium text-white"
              style={{ backgroundColor: 'var(--clinic-primary)' }}
            >
              Agendar otra consulta
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
