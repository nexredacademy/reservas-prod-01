import { ChangeEvent, FormEvent, useState } from 'react';
import { ArrowRight, CalendarCheck, MapPin, Menu, Phone, Search, X } from 'lucide-react';
import { ClinicSettings, Doctor, GalleryItem, Specialty } from '../types/clinic';
import { vocabFor } from '../lib/vocabulary';
import { compressImageFileToDataUrl, DAY_LABELS, formatCurrency } from '../lib/imageUpload';
import { BookingSection } from './BookingSection';
import { SafeImage } from './SafeImage';

interface LandingPageProps {
  settings: ClinicSettings;
  specialties: Specialty[];
  doctors: Doctor[];
  gallery: GalleryItem[];
  onOpenAdmin: () => void;
}

interface LookupResult {
  bookingCode: string;
  specialtyName: string;
  appointmentDate: string;
  appointmentTime: string;
  durationMinutes: number;
  priceCents: number;
  patientName: string;
  status: 'pending_payment' | 'pending_validation' | 'confirmed' | 'cancelled';
  paymentVerified: boolean;
  emailNotificationSent: boolean;
  createdAt: string;
}

const STATUS_LABELS: Record<LookupResult['status'], { label: string; colorClass: string }> = {
  pending_payment: {
    label: 'Horario reservado · pendiente de pago',
    colorClass: 'text-sky-800 bg-sky-50 border-sky-200',
  },
  pending_validation: {
    label: 'Pendiente de validación de pago',
    colorClass: 'text-amber-800 bg-amber-50 border-amber-200',
  },
  confirmed: {
    label: 'Confirmada',
    colorClass: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  },
  cancelled: {
    label: 'Cancelada',
    colorClass: 'text-red-800 bg-red-50 border-red-200',
  },
};

function summarizeSchedule(spec: Specialty): string {
  const activeDays = DAY_LABELS.filter((d) => spec.scheduleJson?.[d.key]?.enabled);
  if (activeDays.length === 0) return 'Consultar disponibilidad';
  const first = spec.scheduleJson[activeDays[0].key];
  return `${activeDays.map((d) => d.short).join(', ')} · ${first.start}–${first.end}`;
}

export function LandingPage({
  settings,
  specialties,
  doctors,
  gallery,
  onOpenAdmin,
}: LandingPageProps) {
  const [selectedSpecialtyId, setSelectedSpecialtyId] = useState<number | null>(
    specialties[0]?.id ?? null
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [lightboxItem, setLightboxItem] = useState<GalleryItem | null>(null);

  // Consulta rápida de cita
  const [lookupCode, setLookupCode] = useState('');
  const [lookupEmail, setLookupEmail] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookupResult, setLookupResult] = useState<LookupResult | null>(null);

  // Adjuntar comprobante después de reservar
  const [rcImage, setRcImage] = useState('');
  const [rcFileName, setRcFileName] = useState('');
  const [rcRef, setRcRef] = useState('');
  const [rcPayer, setRcPayer] = useState('');
  const [rcBank, setRcBank] = useState('');
  const [rcSending, setRcSending] = useState(false);
  const [rcError, setRcError] = useState('');

  const handleChooseSpecialty = (id: number) => {
    setSelectedSpecialtyId(id);
    const el = document.getElementById('reservar');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleReceiptFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setRcImage(await compressImageFileToDataUrl(file, 1400, 0.84));
      setRcFileName(file.name);
      setRcError('');
    } catch (err) {
      setRcError(err instanceof Error ? err.message : 'No se pudo procesar la imagen.');
    }
  };

  const handleAttachReceipt = async (e: FormEvent) => {
    e.preventDefault();
    if (!lookupResult) return;
    if (!rcImage) {
      setRcError('Adjunta la imagen del comprobante.');
      return;
    }
    if (rcRef.trim().length < 2 || rcPayer.trim().length < 2) {
      setRcError('Ingresa el número de transacción y el nombre del titular.');
      return;
    }
    setRcSending(true);
    setRcError('');
    try {
      const res = await fetch(
        `/api/public/appointments/${encodeURIComponent(lookupResult.bookingCode)}/receipt`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: lookupEmail.trim(),
            receiptImage: rcImage,
            receiptReference: rcRef.trim(),
            receiptPayerName: rcPayer.trim(),
            receiptBank: rcBank.trim(),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo registrar el comprobante.');
      setLookupResult({ ...lookupResult, status: 'pending_validation' });
      setRcImage('');
      setRcFileName('');
      setRcRef('');
      setRcPayer('');
      setRcBank('');
    } catch (err) {
      setRcError(err instanceof Error ? err.message : 'No se pudo registrar el comprobante.');
    } finally {
      setRcSending(false);
    }
  };

  const handleLookupAppointment = async (e: FormEvent) => {
    e.preventDefault();
    setLookupError('');
    setLookupResult(null);
    setLookupLoading(true);
    try {
      const res = await fetch(
        `/api/public/appointments/${encodeURIComponent(
          lookupCode.trim().toUpperCase()
        )}?email=${encodeURIComponent(lookupEmail.trim())}`
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se encontró la reserva.');
      }
      setLookupResult(data.appointment);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : `Error al consultar la ${ap}.`);
    } finally {
      setLookupLoading(false);
    }
  };

  const v = vocabFor(settings.businessType);
  const ap = v.appointment.toLowerCase();

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Bar Contract: 3 zonas exactas */}
      <header className="sticky top-0 z-30 bg-[var(--clinic-surface)]/95 backdrop-blur-sm border-b border-[var(--clinic-border)]">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          {/* Zona 1: Wordmark de una sola línea */}
          <a
            href="#inicio"
            className="inline-flex items-center gap-2.5 font-display text-lg md:text-xl font-semibold tracking-tight text-[var(--clinic-ink)] whitespace-nowrap shrink-0"
          >
            {settings.logoUrl && (
              <img src={settings.logoUrl} alt="" className="h-9 w-auto max-w-[120px] object-contain" />
            )}
            <span>{settings.clinicName}</span>
          </a>

          {/* Zona 2: Enlaces limpios de una sola línea */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[var(--clinic-muted)]">
            <a
              href="#especialidades"
              className="hover:text-[var(--clinic-ink)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              {v.services}
            </a>
            <a
              href="#doctores"
              className="hover:text-[var(--clinic-ink)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              {v.professionals}
            </a>
            <a
              href="#galeria"
              className="hover:text-[var(--clinic-ink)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Galería
            </a>
            <a
              href="#mi-cita"
              className="hover:text-[var(--clinic-ink)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Mi {ap}
            </a>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="hover:text-[var(--clinic-ink)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Administración
            </button>
          </nav>

          {/* Zona 3: 1 acción principal + menú móvil */}
          <div className="flex items-center gap-3 shrink-0">
            <a
              href="#reservar"
              className="px-4 py-2 rounded-lg text-xs md:text-sm font-medium text-white transition-opacity hover:opacity-95 whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--clinic-primary)' }}
            >
              Agendar {ap}
            </a>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Abrir menú de navegación"
              className="md:hidden p-2 rounded-lg border border-[var(--clinic-border)] text-[var(--clinic-ink)]"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[var(--clinic-border)] bg-white px-6 py-4 flex flex-col gap-3 text-sm font-medium">
            <a href="#especialidades" onClick={() => setMobileMenuOpen(false)}>
              {v.services}
            </a>
            <a href="#doctores" onClick={() => setMobileMenuOpen(false)}>
              {v.professionals}
            </a>
            <a href="#galeria" onClick={() => setMobileMenuOpen(false)}>
              Galería
            </a>
            <a href="#mi-cita" onClick={() => setMobileMenuOpen(false)}>
              Consultar mi {ap}
            </a>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenAdmin();
              }}
              className="text-left text-[var(--clinic-primary)]"
            >
              Panel Administrativo
            </button>
          </div>
        )}
      </header>

      <main className="flex-1">
        {/* Hero editorial asimétrico */}
        <section id="inicio" className="py-12 md:py-16">
          <div className="max-w-6xl mx-auto px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center py-2">
                <p className="text-xs font-medium tracking-wider uppercase text-[var(--clinic-accent)] mb-3">
                  {v.badge}
                </p>
                <h1
                  className="font-display font-semibold tracking-tight text-[var(--clinic-ink)] mb-5"
                  style={{
                    fontSize: 'clamp(2.25rem, 4vw, 3.65rem)',
                    lineHeight: 1.08,
                    textWrap: 'balance',
                  }}
                >
                  {settings.tagline}
                </h1>
                <p className="text-base md:text-lg text-[var(--clinic-muted)] leading-relaxed max-w-xl mb-8">
                  {settings.description}
                </p>

                <div className="flex flex-wrap items-center gap-4">
                  <a
                    href="#reservar"
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-medium text-white transition-opacity hover:opacity-95 whitespace-nowrap shrink-0"
                    style={{ backgroundColor: 'var(--clinic-primary)' }}
                  >
                    <span>Reservar consulta ahora</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>
                  <a
                    href="#especialidades"
                    className="inline-flex items-center px-4 py-3 text-sm font-medium text-[var(--clinic-ink)] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
                  >
                    Ver {v.services.toLowerCase()} y horarios
                  </a>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="h-full min-h-[300px] lg:min-h-[420px] rounded-lg overflow-hidden border border-[var(--clinic-border)] bg-white">
                  <SafeImage
                    src={settings.heroImageUrl}
                    alt={`Instalaciones de ${settings.clinicName}`}
                    fallbackTitle={settings.clinicName}
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>

            {/* Franja informativa de 4 columnas debajo del Hero */}
            <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-[var(--clinic-border)] bg-white rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[var(--clinic-border)]">
              <div className="p-5">
                <p className="text-xs text-[var(--clinic-muted)] mb-1">{v.services} activos</p>
                <p className="font-mono-tabular text-lg font-semibold text-[var(--clinic-ink)]">
                  {specialties.length} {v.services.toLowerCase()}
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs text-[var(--clinic-muted)] mb-1">{v.professionals}</p>
                <p className="font-mono-tabular text-lg font-semibold text-[var(--clinic-ink)]">
                  {doctors.length} {v.professionals.toLowerCase()}
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs text-[var(--clinic-muted)] mb-1">Teléfono directo</p>
                <p className="font-mono-tabular text-sm font-semibold text-[var(--clinic-ink)] truncate">
                  {settings.phone}
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs text-[var(--clinic-muted)] mb-1">Ubicación</p>
                <p className="text-sm font-medium text-[var(--clinic-ink)] line-clamp-2">
                  {settings.address}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Especialidades y Horarios */}
        <section id="especialidades" className="py-20 border-t border-[var(--clinic-border)] bg-white">
          <div className="max-w-6xl mx-auto px-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-12">
              <div>
                <p className="text-xs font-medium tracking-wider uppercase text-[var(--clinic-accent)] mb-2">
                  Servicios clínicos
                </p>
                <h2
                  className="font-display text-3xl md:text-4xl font-semibold tracking-tight text-[var(--clinic-ink)]"
                  style={{ textWrap: 'balance' }}
                >
                  {v.services} y horarios de atención
                </h2>
              </div>
              <p className="text-sm text-[var(--clinic-muted)] max-w-md">
                Selecciona {v.theService} que necesitas para consultar sus horarios disponibles en tiempo real y apartar tu {ap}.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {specialties.map((spec, idx) => (
                <div
                  key={spec.id}
                  className="p-6 rounded-lg border border-[var(--clinic-border)] bg-[var(--clinic-surface)]/55 flex flex-col justify-between gap-5"
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-4 mb-2">
                      <h3 className="font-display text-xl font-semibold text-[var(--clinic-ink)]">
                        {String(idx + 1).padStart(2, '0')}. {spec.name}
                      </h3>
                      <span className="font-mono-tabular text-base font-semibold text-[var(--clinic-primary)] shrink-0">
                        {formatCurrency(spec.priceCents, spec.currency)}
                      </span>
                    </div>
                    <p className="text-sm text-[var(--clinic-muted)] leading-relaxed mb-4">
                      {spec.description}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-[var(--clinic-border)] flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-[var(--clinic-muted)] tabular-nums">
                      <span>{spec.durationMinutes} min por consulta</span>
                      <span className="mx-1.5" aria-hidden="true">
                        ·
                      </span>
                      <span>{summarizeSchedule(spec)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleChooseSpecialty(spec.id)}
                      className="text-sm font-medium text-[var(--clinic-primary)] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
                    >
                      Agendar en esta área →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Equipo Médico (Doctores) */}
        <section id="doctores" className="py-20 border-t border-[var(--clinic-border)]">
          <div className="max-w-6xl mx-auto px-6">
            <div className="mb-12">
              <p className="text-xs font-medium tracking-wider uppercase text-[var(--clinic-accent)] mb-2">
                {v.professionals}
              </p>
              <h2
                className="font-display text-3xl md:text-4xl font-semibold tracking-tight text-[var(--clinic-ink)]"
                style={{ textWrap: 'balance' }}
              >
                Especialistas dedicados a tu cuidado
              </h2>
            </div>

            {doctors.length === 0 ? (
              <p className="text-sm text-[var(--clinic-muted)]">
                Próximamente publicaremos nuestro equipo.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                {doctors.map((doc) => (
                  <article
                    key={doc.id}
                    className="bg-white border border-[var(--clinic-border)] rounded-lg overflow-hidden flex flex-col"
                  >
                    <div className="aspect-[3/4] w-full overflow-hidden bg-[#EFECE5]">
                      <SafeImage
                        src={doc.photoUrl}
                        alt={doc.name}
                        fallbackTitle={doc.name}
                        className="w-full h-full object-cover object-top"
                      />
                    </div>
                    <div className="p-6 flex-1 flex flex-col justify-between">
                      <div>
                        <p className="text-xs text-[var(--clinic-accent)] font-medium mb-1">
                          {doc.specialtyName}
                        </p>
                        <h3 className="font-display text-xl font-semibold text-[var(--clinic-ink)]">
                          {doc.name}
                        </h3>
                        <p className="text-xs text-[var(--clinic-muted)] mt-1 mb-3">
                          {doc.title}
                          {doc.credentials ? ` · ${doc.credentials}` : ''}
                        </p>
                        <p className="text-sm text-[var(--clinic-muted)] leading-relaxed">
                          {doc.bio}
                        </p>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Galería del Centro Médico */}
        <section id="galeria" className="py-20 border-t border-[var(--clinic-border)] bg-white">
          <div className="max-w-6xl mx-auto px-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-12">
              <div>
                <p className="text-xs font-medium tracking-wider uppercase text-[var(--clinic-accent)] mb-2">
                  Espacios del centro
                </p>
                <h2
                  className="font-display text-3xl md:text-4xl font-semibold tracking-tight text-[var(--clinic-ink)]"
                  style={{ textWrap: 'balance' }}
                >
                  Un entorno pensado para tu tranquilidad
                </h2>
              </div>
              <p className="text-sm text-[var(--clinic-muted)] max-w-md">
                {v.gallery}
              </p>
            </div>

            {gallery.length === 0 ? (
              <p className="text-sm text-[var(--clinic-muted)]">
                La galería fotográfica se está actualizando desde el panel administrativo.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {gallery.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setLightboxItem(item)}
                    className={`text-left group rounded-lg overflow-hidden border border-[var(--clinic-border)] bg-[var(--clinic-surface)]/40 transition-colors hover:bg-[var(--clinic-surface)] ${
                      idx === 0 && gallery.length >= 3 ? 'md:col-span-2' : ''
                    }`}
                  >
                    <div
                      className={`w-full overflow-hidden bg-[#EFECE5] ${
                        idx === 0 && gallery.length >= 3 ? 'aspect-[16/9]' : 'aspect-[4/3]'
                      }`}
                    >
                      <SafeImage
                        src={item.imageUrl}
                        alt={item.title}
                        fallbackTitle={item.title}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                    </div>
                    <div className="p-4">
                      <h3 className="font-semibold text-sm text-[var(--clinic-ink)]">
                        {item.title}
                      </h3>
                      <p className="text-xs text-[var(--clinic-muted)] mt-1 line-clamp-2">
                        {item.caption}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Sistema de Agendamiento Online */}
        <BookingSection
          settings={settings}
          specialties={specialties}
          selectedSpecialtyId={selectedSpecialtyId}
          onSelectSpecialty={setSelectedSpecialtyId}
        />

        {/* Consulta rápida de cita */}
        <section id="mi-cita" className="py-16 border-t border-[var(--clinic-border)] bg-white">
          <div className="max-w-3xl mx-auto px-6">
            <div className="text-center mb-8">
              <p className="text-xs font-medium tracking-wider uppercase text-[var(--clinic-accent)] mb-2">
                Seguimiento de reserva
              </p>
              <h2 className="font-display text-2xl md:text-3xl font-semibold text-[var(--clinic-ink)]">
                Consulta el estado de tu {ap}
              </h2>
              <p className="text-sm text-[var(--clinic-muted)] mt-2">
                Ingresa el código recibido al completar tu reserva y tu correo electrónico.
              </p>
            </div>

            <form
              onSubmit={handleLookupAppointment}
              className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center"
            >
              <input
                type="text"
                required
                value={lookupCode}
                onChange={(e) => setLookupCode(e.target.value)}
                placeholder="Código (ej. CIT-A1B2C3)"
                className="sm:w-48 rounded-lg border border-[var(--clinic-border)] px-3.5 py-2.5 text-sm font-mono-tabular uppercase focus:outline-none focus:ring-2 focus:ring-[var(--clinic-primary)]"
              />
              <input
                type="email"
                required
                value={lookupEmail}
                onChange={(e) => setLookupEmail(e.target.value)}
                placeholder="tu@correo.com"
                className="flex-1 rounded-lg border border-[var(--clinic-border)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--clinic-primary)]"
              />
              <button
                type="submit"
                disabled={lookupLoading}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium text-white whitespace-nowrap shrink-0"
                style={{ backgroundColor: 'var(--clinic-primary)' }}
              >
                <Search className="w-4 h-4" />
                <span>{lookupLoading ? 'Buscando...' : 'Consultar'}</span>
              </button>
            </form>

            {lookupError && (
              <p className="mt-4 text-sm text-red-700 text-center">{lookupError}</p>
            )}

            {lookupResult && (
              <div className="mt-6 rounded-lg border border-[var(--clinic-border)] bg-[var(--clinic-surface)] p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                  <div className="flex items-center gap-2">
                    <CalendarCheck className="w-4 h-4 text-[var(--clinic-primary)]" />
                    <span className="font-mono-tabular font-semibold text-sm">
                      {lookupResult.bookingCode}
                    </span>
                    <span className="text-sm text-[var(--clinic-muted)]">
                      · {lookupResult.patientName}
                    </span>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-md border text-xs font-medium ${
                      STATUS_LABELS[lookupResult.status].colorClass
                    }`}
                  >
                    {STATUS_LABELS[lookupResult.status].label}
                  </span>
                </div>
                <div className="text-sm text-[var(--clinic-muted)] flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
                  <span>{lookupResult.specialtyName}</span>
                  <span>
                    Fecha: {lookupResult.appointmentDate} · {lookupResult.appointmentTime}
                  </span>
                  <span>Valor: {formatCurrency(lookupResult.priceCents)}</span>
                </div>

                {lookupResult.status === 'pending_payment' && (
                  <form
                    onSubmit={handleAttachReceipt}
                    className="mt-5 pt-5 border-t border-[var(--clinic-border)] space-y-4"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[var(--clinic-ink)] mb-1">
                        Completa tu pago para confirmar la {ap}
                      </p>
                      <p className="text-xs text-[var(--clinic-muted)] leading-relaxed">
                        {settings.paymentInstructions}
                        {settings.unpaidHoldHours > 0 && lookupResult.createdAt && (
                          <>
                            {' '}Plazo para enviar el comprobante:{' '}
                            <strong className="text-[var(--clinic-ink)]">
                              {new Date(
                                new Date(lookupResult.createdAt).getTime() +
                                  settings.unpaidHoldHours * 3600000
                              ).toLocaleString('es-BO', {
                                timeZone: 'America/La_Paz',
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </strong>
                            .
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-start gap-4">
                      <SafeImage
                        src={settings.paymentQrImage}
                        alt="Código QR para transferencia bancaria"
                        fallbackTitle="QR bancario"
                        className="w-32 h-32 object-contain bg-white rounded border border-[var(--clinic-border)]"
                      />
                      <div className="text-xs space-y-1 text-[var(--clinic-muted)]">
                        <p>Banco: <span className="font-medium text-[var(--clinic-ink)]">{settings.paymentBankName}</span></p>
                        <p>Titular: <span className="font-medium text-[var(--clinic-ink)]">{settings.paymentAccountHolder}</span></p>
                        <p>Cuenta: <span className="font-mono-tabular font-medium text-[var(--clinic-ink)]">{settings.paymentAccountNumber}</span></p>
                        <p>Monto: <span className="font-mono-tabular font-medium text-[var(--clinic-ink)]">{formatCurrency(lookupResult.priceCents)}</span></p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[var(--clinic-border)] bg-white text-xs font-medium cursor-pointer hover:bg-[var(--clinic-surface)]">
                        <span>{rcImage ? 'Cambiar imagen del comprobante' : 'Adjuntar imagen del comprobante'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleReceiptFile}
                          className="sr-only"
                        />
                      </label>
                      {rcFileName && (
                        <span className="text-xs text-[var(--clinic-muted)]">{rcFileName}</span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        value={rcRef}
                        onChange={(e) => setRcRef(e.target.value)}
                        placeholder="N.º de transacción"
                        className="w-full rounded-lg border border-[var(--clinic-border)] px-3.5 py-2.5 text-sm bg-white"
                      />
                      <input
                        type="text"
                        value={rcPayer}
                        onChange={(e) => setRcPayer(e.target.value)}
                        placeholder="Nombre del titular que pagó"
                        className="w-full rounded-lg border border-[var(--clinic-border)] px-3.5 py-2.5 text-sm bg-white"
                      />
                    </div>
                    <input
                      type="text"
                      value={rcBank}
                      onChange={(e) => setRcBank(e.target.value)}
                      placeholder="Banco emisor (opcional)"
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3.5 py-2.5 text-sm bg-white"
                    />
                    {rcError && (
                      <p role="alert" className="text-xs text-red-700">
                        {rcError}
                      </p>
                    )}
                    <button
                      type="submit"
                      disabled={rcSending}
                      className="px-5 py-2.5 rounded-lg text-sm font-medium text-white disabled:opacity-60"
                      style={{ backgroundColor: 'var(--clinic-primary)' }}
                    >
                      {rcSending ? 'Enviando comprobante...' : 'Enviar comprobante'}
                    </button>
                  </form>
                )}
                {lookupResult.status === 'pending_validation' && (
                  <p className="mt-4 text-xs text-[var(--clinic-muted)]">
                    Recibimos tu comprobante. Te avisaremos cuando el pago sea validado.
                  </p>
                )}
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Footer sobrio */}
      <footer className="border-t border-[var(--clinic-border)] bg-[var(--clinic-surface)] py-12">
        <div className="max-w-6xl mx-auto px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-8">
          <div>
            <p className="inline-flex items-center gap-2.5 font-display text-lg font-semibold text-[var(--clinic-ink)] mb-2">
              {settings.logoUrl && (
                <img src={settings.logoUrl} alt="" className="h-8 w-auto max-w-[110px] object-contain" />
              )}
              <span>{settings.clinicName}</span>
            </p>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[var(--clinic-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5" />
                {settings.address}
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono-tabular">
                <Phone className="w-3.5 h-3.5" />
                {settings.phone}
              </span>
              <span>{settings.contactEmail}</span>
            </div>
          </div>

          <div className="flex items-center gap-6 text-xs text-[var(--clinic-muted)]">
            <a href="#reservar" className="hover:text-[var(--clinic-ink)] hover:underline">
              Agendar {ap}
            </a>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="hover:text-[var(--clinic-ink)] hover:underline"
            >
              Acceso administrativo
            </button>
            <span>© {new Date().getFullYear()} {settings.clinicName}</span>
          </div>
        </div>
      </footer>

      {/* Lightbox de Galería */}
      {lightboxItem && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setLightboxItem(null)}
        >
          <div
            className="bg-white rounded-lg max-w-3xl w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative bg-black">
              <SafeImage
                src={lightboxItem.imageUrl}
                alt={lightboxItem.title}
                className="w-full max-h-[70vh] object-contain"
              />
              <button
                type="button"
                onClick={() => setLightboxItem(null)}
                aria-label="Cerrar imagen"
                className="absolute top-3 right-3 p-2 rounded-full bg-black/60 text-white hover:bg-black/80"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5">
              <h3 className="font-display text-lg font-semibold text-[var(--clinic-ink)]">
                {lightboxItem.title}
              </h3>
              <p className="text-sm text-[var(--clinic-muted)] mt-1">
                {lightboxItem.caption}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
