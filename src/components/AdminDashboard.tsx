import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Image as ImageIcon,
  LogOut,
  Mail,
  Palette,
  Plus,
  Search,
  Stethoscope,
  Trash2,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  AdminUser,
  Appointment,
  AppointmentStatus,
  ClinicSettings,
  Doctor,
  GalleryItem,
  Specialty,
  SpecialtySchedule,
} from '../types/clinic';
import {
  signInWithGoogle,
  signOutAdmin,
  subscribeToAuth,
} from '../lib/firebase';
import { buildWhatsappLink } from '../lib/whatsapp';
import { BUSINESS_TYPES, vocabFor } from '../lib/vocabulary';
import { compressImageFileToDataUrl, DAY_LABELS, formatCurrency } from '../lib/imageUpload';
import MailSettingsCard from './MailSettingsCard';
import { SafeImage } from './SafeImage';

interface AdminDashboardProps {
  onBackToLanding: () => void;
  onDataUpdated: () => void;
}

type AdminTab = 'appointments' | 'specialties' | 'doctors' | 'gallery' | 'settings';

const DEFAULT_SCHEDULE: SpecialtySchedule = {
  '1': { enabled: true, start: '08:30', end: '17:30' },
  '2': { enabled: true, start: '08:30', end: '17:30' },
  '3': { enabled: true, start: '08:30', end: '17:30' },
  '4': { enabled: true, start: '08:30', end: '17:30' },
  '5': { enabled: true, start: '08:30', end: '16:30' },
  '6': { enabled: true, start: '09:00', end: '13:00' },
  '0': { enabled: false, start: '09:00', end: '13:00' },
};

const PALETTE_PRESETS = [
  {
    name: 'Salvia y Terracota',
    primaryColor: '#1F5E5B',
    accentColor: '#B4693E',
    surfaceColor: '#FAF9F6',
  },
  {
    name: 'Azul Clínico y Arena',
    primaryColor: '#1B4965',
    accentColor: '#CA6702',
    surfaceColor: '#F8F9FA',
  },
  {
    name: 'Olivo y Grafito',
    primaryColor: '#3A5A40',
    accentColor: '#A36A42',
    surfaceColor: '#F9F8F4',
  },
  {
    name: 'Burdeos y Marfil',
    primaryColor: '#6D2E46',
    accentColor: '#A26769',
    surfaceColor: '#FBF9F7',
  },
];

const STATUS_BADGE: Record<AppointmentStatus, { label: string; classes: string }> = {
  pending_payment: {
    label: 'Pendiente de pago',
    classes: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  pending_validation: {
    label: 'Pendiente de validación',
    classes: 'text-amber-800 bg-amber-50 border-amber-200',
  },
  confirmed: {
    label: 'Confirmada',
    classes: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  },
  cancelled: {
    label: 'Cancelada',
    classes: 'text-red-800 bg-red-50 border-red-200',
  },
};

export function AdminDashboard({ onBackToLanding, onDataUpdated }: AdminDashboardProps) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [adminUser, setAdminUser] = useState<AdminUser | null>(null);
  const [authError, setAuthError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('appointments');
  const [loadingData, setLoadingData] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Datos cargados del servidor
  const [settings, setSettings] = useState<ClinicSettings | null>(null);
  const v = vocabFor(settings?.businessType);
  const ap = v.appointment.toLowerCase();
  const [specialties, setSpecialties] = useState<Specialty[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [gallery, setGallery] = useState<GalleryItem[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);

  // Filtros de citas
  const [statusFilter, setStatusFilter] = useState<'all' | AppointmentStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null);
  const [adminNotes, setAdminNotes] = useState('');
  const [pendingConfirmationAction, setPendingConfirmationAction] = useState<
    null | { mode: 'confirm_email' | 'confirm_only' | 'cancel_email' | 'cancel_only' }
  >(null);
  const [processingAppointment, setProcessingAppointment] = useState(false);

  // Formulario Especialidad
  const [editingSpecialtyId, setEditingSpecialtyId] = useState<number | null>(null);
  const [specForm, setSpecForm] = useState({
    name: '',
    description: '',
    durationMinutes: 30,
    capacity: 1,
    priceDollars: '45.00',
    isActive: true,
    scheduleJson: DEFAULT_SCHEDULE,
  });
  const [savingSpecialty, setSavingSpecialty] = useState(false);

  // Formulario Doctor
  const [editingDoctorId, setEditingDoctorId] = useState<number | null>(null);
  const [docForm, setDocForm] = useState({
    name: '',
    title: '',
    specialtyId: '',
    specialtyName: '',
    credentials: '',
    bio: '',
    photoUrl: '/src/assets/images/doctor_portrait_1_1795830428912.jpg',
    isActive: true,
  });
  const [savingDoctor, setSavingDoctor] = useState(false);

  // Formulario Galería
  const [galleryForm, setGalleryForm] = useState({
    title: '',
    caption: '',
    imageUrl: '',
  });
  const [savingGallery, setSavingGallery] = useState(false);

  // Formulario Configuración
  const [settingsForm, setSettingsForm] = useState<ClinicSettings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const authorizedFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      if (!firebaseUser) {
        throw new Error('Debes iniciar sesión como administrador.');
      }
      const idToken = await firebaseUser.getIdToken();
      const headers = new Headers(options.headers);
      headers.set('Authorization', `Bearer ${idToken}`);
      if (options.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(url, { ...options, headers });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Error en la operación.');
      }
      return data;
    },
    [firebaseUser]
  );

  const loadOverview = useCallback(async () => {
    if (!firebaseUser) return;
    setLoadingData(true);
    setAuthError('');
    try {
      const meData = await authorizedFetch('/api/admin/me');
      setAdminUser(meData.user);
      const data = await authorizedFetch('/api/admin/overview');
      setSettings(data.settings);
      setSettingsForm(data.settings);
      setSpecialties(data.specialties || []);
      setDoctors(data.doctors || []);
      setGallery(data.gallery || []);
      setAppointments(data.appointments || []);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No tienes permisos de administrador.');
    } finally {
      setLoadingData(false);
    }
  }, [firebaseUser, authorizedFetch]);

  useEffect(() => {
    const unsub = subscribeToAuth((user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (firebaseUser) {
      loadOverview();
    } else {
      setAdminUser(null);
    }
  }, [firebaseUser, loadOverview]);

  const handleGoogleSignIn = async () => {
    setLoggingIn(true);
    setAuthError('');
    try {
      const user = await signInWithGoogle();
      setFirebaseUser(user);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'No se pudo completar el inicio de sesión con Google.'
      );
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await signOutAdmin();
    setAdminUser(null);
  };

  const filteredAppointments = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return appointments.filter((appt) => {
      if (statusFilter !== 'all' && appt.status !== statusFilter) return false;
      if (!q) return true;
      return (
        appt.patientName.toLowerCase().includes(q) ||
        appt.patientEmail.toLowerCase().includes(q) ||
        appt.bookingCode.toLowerCase().includes(q) ||
        appt.receiptReference.toLowerCase().includes(q) ||
        appt.specialtyName.toLowerCase().includes(q)
      );
    });
  }, [appointments, statusFilter, searchTerm]);

  const kpis = useMemo(() => {
    const pending = appointments.filter((a) => a.status === 'pending_validation').length;
    const confirmed = appointments.filter((a) => a.status === 'confirmed').length;
    const cancelled = appointments.filter((a) => a.status === 'cancelled').length;
    const revenueCents = appointments
      .filter((a) => a.status === 'confirmed' && a.paymentVerified)
      .reduce((acc, a) => acc + a.priceCents, 0);
    return { pending, confirmed, cancelled, revenueCents };
  }, [appointments]);

  // Ejecutar confirmación o cancelación tras diálogo explícito
  const executeAppointmentAction = async () => {
    if (!selectedAppointment || !pendingConfirmationAction) return;
    setProcessingAppointment(true);
    setBannerMessage(null);

    try {
      const { mode } = pendingConfirmationAction;
      if (mode === 'confirm_email' || mode === 'confirm_only') {
        const sendEmail = mode === 'confirm_email';
        const data = await authorizedFetch(
          `/api/admin/appointments/${selectedAppointment.id}/confirm`,
          {
            method: 'POST',
            body: JSON.stringify({ adminNotes, sendEmail }),
          }
        );

        setAppointments((prev) =>
          prev.map((a) => (a.id === selectedAppointment.id ? data.appointment : a))
        );
        setSelectedAppointment(data.appointment);
        setPendingConfirmationAction(null);

        if (data.emailError) {
          setBannerMessage({
            type: 'err',
            text: `${data.appointment.paymentVerified ? `Pago validado y ${ap} confirmada` : `${v.appointment} confirmada sin pago registrado`}, pero ocurrió un error al enviar el correo: ${data.emailError}`,
          });
        } else if (data.emailSent) {
          setBannerMessage({
            type: 'ok',
            text: `${data.appointment.paymentVerified ? `Pago verificado, ${ap}` : `Sin pago registrado, ${ap}`} ${data.appointment.bookingCode} confirmada y correo enviado a ${data.appointment.patientEmail}.`,
          });
        } else {
          setBannerMessage({
            type: 'ok',
            text: `${data.appointment.paymentVerified ? `Pago verificado y ${ap}` : `Sin pago registrado: ${ap}`} ${data.appointment.bookingCode} confirmada.`,
          });
        }
      } else {
        const sendEmail = mode === 'cancel_email';
        const data = await authorizedFetch(
          `/api/admin/appointments/${selectedAppointment.id}/cancel`,
          {
            method: 'POST',
            body: JSON.stringify({ adminNotes, sendEmail }),
          }
        );
        setAppointments((prev) =>
          prev.map((a) => (a.id === selectedAppointment.id ? data.appointment : a))
        );
        setSelectedAppointment(data.appointment);
        setPendingConfirmationAction(null);
        setBannerMessage({
          type: 'ok',
          text: `${v.appointment} ${data.appointment.bookingCode} cancelada y horario liberado.`,
        });
      }
      onDataUpdated();
    } catch (err) {
      const message = err instanceof Error ? err.message : `Error al procesar la ${ap}.`;
      setBannerMessage({ type: 'err', text: message });
      setPendingConfirmationAction(null);
    } finally {
      setProcessingAppointment(false);
    }
  };

  // Especialidades CRUD
  const startNewSpecialty = () => {
    setEditingSpecialtyId(null);
    setSpecForm({
      name: '',
      description: '',
      durationMinutes: 30,
      capacity: 1,
      priceDollars: '45.00',
      isActive: true,
      scheduleJson: JSON.parse(JSON.stringify(DEFAULT_SCHEDULE)),
    });
  };

  const startEditSpecialty = (spec: Specialty) => {
    setEditingSpecialtyId(spec.id);
    setSpecForm({
      name: spec.name,
      description: spec.description,
      durationMinutes: spec.durationMinutes,
      capacity: spec.capacity ?? 1,
      priceDollars: (spec.priceCents / 100).toFixed(2),
      isActive: spec.isActive,
      scheduleJson: JSON.parse(JSON.stringify(spec.scheduleJson || DEFAULT_SCHEDULE)),
    });
  };

  const handleSaveSpecialty = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSpecialty(true);
    setBannerMessage(null);
    try {
      const priceCents = Math.round(Number(specForm.priceDollars) * 100);
      const payload = {
        name: specForm.name,
        description: specForm.description,
        durationMinutes: Number(specForm.durationMinutes),
        capacity: Math.max(1, Math.min(50, Number(specForm.capacity) || 1)),
        priceCents,
        currency: 'BOB',
        isActive: specForm.isActive,
        scheduleJson: specForm.scheduleJson,
      };

      if (editingSpecialtyId) {
        const data = await authorizedFetch(`/api/admin/specialties/${editingSpecialtyId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setSpecialties((prev) =>
          prev.map((s) => (s.id === editingSpecialtyId ? data.specialty : s))
        );
        setBannerMessage({ type: 'ok', text: `Se actualizaron los datos y horarios de ${v.theService}.` });
      } else {
        const data = await authorizedFetch('/api/admin/specialties', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSpecialties((prev) => [...prev, data.specialty]);
        startNewSpecialty();
        setBannerMessage({ type: 'ok', text: `Se agregó ${v.aService} correctamente.` });
      }
      onDataUpdated();
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : `No se pudo guardar ${v.theService}.`,
      });
    } finally {
      setSavingSpecialty(false);
    }
  };

  const handleDeleteSpecialty = async (id: number) => {
    try {
      const data = await authorizedFetch(`/api/admin/specialties/${id}`, {
        method: 'DELETE',
      });
      if (data.deleted) {
        setSpecialties((prev) => prev.filter((s) => s.id !== id));
        if (editingSpecialtyId === id) startNewSpecialty();
        setBannerMessage({ type: 'ok', text: `Se eliminó ${v.theService}.` });
      } else if (data.specialty) {
        setSpecialties((prev) => prev.map((s) => (s.id === id ? data.specialty : s)));
        setBannerMessage({ type: 'ok', text: data.message });
      }
      onDataUpdated();
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo eliminar.',
      });
    }
  };

  // Doctores CRUD
  const startNewDoctor = () => {
    setEditingDoctorId(null);
    setDocForm({
      name: '',
      title: '',
      specialtyId: specialties[0]?.id ? String(specialties[0].id) : '',
      specialtyName: specialties[0]?.name || '',
      credentials: '',
      bio: '',
      photoUrl: '/src/assets/images/doctor_portrait_1_1795830428912.jpg',
      isActive: true,
    });
  };

  const startEditDoctor = (doc: Doctor) => {
    setEditingDoctorId(doc.id);
    setDocForm({
      name: doc.name,
      title: doc.title,
      specialtyId: doc.specialtyId ? String(doc.specialtyId) : '',
      specialtyName: doc.specialtyName,
      credentials: doc.credentials,
      bio: doc.bio,
      photoUrl: doc.photoUrl,
      isActive: doc.isActive,
    });
  };

  const handleDoctorPhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 900, 0.85);
      setDocForm((prev) => ({ ...prev, photoUrl: dataUrl }));
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al cargar la foto.',
      });
    }
  };

  const handleSaveDoctor = async (e: FormEvent) => {
    e.preventDefault();
    setSavingDoctor(true);
    setBannerMessage(null);
    try {
      const selectedSpec = specialties.find((s) => String(s.id) === docForm.specialtyId);
      const payload = {
        ...docForm,
        specialtyId: docForm.specialtyId ? Number(docForm.specialtyId) : null,
        specialtyName: selectedSpec ? selectedSpec.name : docForm.specialtyName,
      };
      if (editingDoctorId) {
        const data = await authorizedFetch(`/api/admin/doctors/${editingDoctorId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setDoctors((prev) => prev.map((d) => (d.id === editingDoctorId ? data.doctor : d)));
        setBannerMessage({ type: 'ok', text: 'Perfil actualizado.' });
      } else {
        const data = await authorizedFetch('/api/admin/doctors', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setDoctors((prev) => [...prev, data.doctor]);
        startNewDoctor();
        setBannerMessage({ type: 'ok', text: 'Perfil añadido al equipo.' });
      }
      onDataUpdated();
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo guardar el perfil.',
      });
    } finally {
      setSavingDoctor(false);
    }
  };

  const handleDeleteDoctor = async (id: number) => {
    try {
      await authorizedFetch(`/api/admin/doctors/${id}`, { method: 'DELETE' });
      setDoctors((prev) => prev.filter((d) => d.id !== id));
      if (editingDoctorId === id) startNewDoctor();
      setBannerMessage({ type: 'ok', text: 'Perfil eliminado del equipo.' });
      onDataUpdated();
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo eliminar el perfil.',
      });
    }
  };

  // Galería CRUD
  const handleGalleryUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 1400, 0.85);
      setGalleryForm((prev) => ({ ...prev, imageUrl: dataUrl }));
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al procesar imagen.',
      });
    }
  };

  const handleAddGalleryItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!galleryForm.imageUrl) {
      setBannerMessage({ type: 'err', text: 'Selecciona una imagen para agregar a la galería.' });
      return;
    }
    setSavingGallery(true);
    try {
      const data = await authorizedFetch('/api/admin/gallery', {
        method: 'POST',
        body: JSON.stringify(galleryForm),
      });
      setGallery((prev) => [...prev, data.item]);
      setGalleryForm({ title: '', caption: '', imageUrl: '' });
      setBannerMessage({ type: 'ok', text: 'Fotografía agregada a la galería.' });
      onDataUpdated();
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al guardar en galería.',
      });
    } finally {
      setSavingGallery(false);
    }
  };

  const handleDeleteGalleryItem = async (id: number) => {
    try {
      await authorizedFetch(`/api/admin/gallery/${id}`, { method: 'DELETE' });
      setGallery((prev) => prev.filter((item) => item.id !== id));
      setBannerMessage({ type: 'ok', text: 'Imagen eliminada de la galería.' });
      onDataUpdated();
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo eliminar la imagen.',
      });
    }
  };

  // Configuración General + Paleta + QR
  const handleQrUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !settingsForm) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 900, 0.9);
      setSettingsForm({ ...settingsForm, paymentQrImage: dataUrl });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al procesar el código QR.',
      });
    }
  };

  const handleHeroUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !settingsForm) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 1600, 0.85);
      setSettingsForm({ ...settingsForm, heroImageUrl: dataUrl });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al procesar la imagen principal.',
      });
    }
  };

  const handleLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !settingsForm) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 400, 0.9, true);
      setSettingsForm({ ...settingsForm, logoUrl: dataUrl });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al procesar el logo.',
      });
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!settingsForm) return;
    setSavingSettings(true);
    setBannerMessage(null);
    try {
      const data = await authorizedFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settingsForm),
      });
      setSettings(data.settings);
      setSettingsForm(data.settings);
      setBannerMessage({
        type: 'ok',
        text: 'Configuración, paleta corporativa y QR guardados y publicados.',
      });
      onDataUpdated();
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al guardar la configuración.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  // Comprobante de la cita abierta (se pide bajo demanda; el listado no lo incluye)
  const [receiptData, setReceiptData] = useState('');
  const [receiptLoading, setReceiptLoading] = useState(false);
  const openApptId = selectedAppointment?.id;
  const openApptHasReceipt = Boolean(selectedAppointment?.receiptReference);
  useEffect(() => {
    setReceiptData('');
    if (!openApptId || !openApptHasReceipt) return;
    let cancelled = false;
    setReceiptLoading(true);
    authorizedFetch(`/api/admin/appointments/${openApptId}/receipt`)
      .then((data) => {
        if (!cancelled) setReceiptData(data.receiptImage || '');
      })
      .catch(() => {
        if (!cancelled) setReceiptData('');
      })
      .finally(() => {
        if (!cancelled) setReceiptLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [openApptId, openApptHasReceipt, authorizedFetch]);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--clinic-surface)]">
        <p className="text-sm text-[var(--clinic-muted)]">Verificando sesión administrativa...</p>
      </div>
    );
  }

  // Pantalla de inicio de sesión Google + Gmail
  if (!firebaseUser || !adminUser) {
    return (
      <div className="min-h-screen bg-[var(--clinic-surface)] flex flex-col justify-center items-center p-6">
        <div className="w-full max-w-md bg-white border border-[var(--clinic-border)] rounded-lg p-8">
          <button
            type="button"
            onClick={onBackToLanding}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--clinic-muted)] hover:text-[var(--clinic-ink)] mb-6"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Volver al sitio</span>
          </button>

          <h1 className="font-display text-2xl font-semibold text-[var(--clinic-ink)] mb-2">
            Panel de Control Administrativo
          </h1>
          <p className="text-sm text-[var(--clinic-muted)] leading-relaxed mb-6">
            Inicia sesión con tu cuenta de Google autorizada para gestionar horarios, equipo, galería, paleta corporativa y validar pagos y enviar confirmaciones por correo.
          </p>

          {authError && (
            <div
              role="alert"
              className="mb-5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              {authError}
            </div>
          )}

          {loadingData ? (
            <div className="py-3 text-center text-sm text-[var(--clinic-muted)]">
              Cargando permisos del panel...
            </div>
          ) : (
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={loggingIn}
              className="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 text-sm font-medium text-neutral-800 transition-colors disabled:opacity-60"
            >
              <svg
                version="1.1"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 48 48"
                className="w-5 h-5 shrink-0"
              >
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>
                {loggingIn ? 'Conectando...' : 'Iniciar sesión con Google'}
              </span>
            </button>
          )}

          {firebaseUser && !adminUser && !loadingData && (
            <button
              type="button"
              onClick={handleLogout}
              className="mt-4 w-full text-xs text-center text-[var(--clinic-muted)] hover:underline"
            >
              Cambiar cuenta ({firebaseUser.email})
            </button>
          )}
        </div>
      </div>
    );
  }

  const navItems: { id: AdminTab; label: string; icon: typeof Calendar; badge?: number }[] = [
    {
      id: 'appointments',
      label: `${v.appointments} y Pagos`,
      icon: CreditCard,
      badge: kpis.pending > 0 ? kpis.pending : undefined,
    },
    { id: 'specialties', label: `${v.services} y Horarios`, icon: Clock },
    { id: 'doctors', label: v.professionals, icon: Stethoscope },
    { id: 'gallery', label: 'Galería', icon: ImageIcon },
    { id: 'settings', label: 'Configuración y Paleta', icon: Palette },
  ];

  return (
    <div className="min-h-screen bg-[#F5F4F0] flex flex-col lg:flex-row">
      {/* Sidebar fijo en escritorio */}
      <aside className="lg:w-64 bg-white border-b lg:border-b-0 lg:border-r border-[var(--clinic-border)] shrink-0 flex flex-col justify-between">
        <div>
          <div className="p-5 border-b border-[var(--clinic-border)]">
            <p className="font-display text-lg font-semibold text-[var(--clinic-ink)] truncate">
              {settings?.clinicName || 'Panel del Centro'}
            </p>
            <p className="text-xs text-[var(--clinic-muted)] truncate mt-0.5">
              {adminUser.email}
            </p>
          </div>

          <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setBannerMessage(null);
                  }}
                  className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'text-white'
                      : 'text-[var(--clinic-ink)] hover:bg-[var(--clinic-surface)]'
                  }`}
                  style={isActive ? { backgroundColor: 'var(--clinic-primary)' } : undefined}
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge !== undefined && (
                    <span
                      className={`font-mono-tabular text-xs px-1.5 py-0.5 rounded ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-[var(--clinic-border)] hidden lg:flex flex-col gap-2">
          <button
            type="button"
            onClick={onBackToLanding}
            className="w-full inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-[var(--clinic-border)] text-xs font-medium text-[var(--clinic-ink)] hover:bg-[var(--clinic-surface)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Ver Landing Pública</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-red-700 hover:bg-red-50"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>

      {/* Área principal */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar */}
        <header className="bg-white border-b border-[var(--clinic-border)] px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="text-sm text-[var(--clinic-muted)]">
            <span>Administración</span>
            <span className="mx-2">/</span>
            <strong className="text-[var(--clinic-ink)]">
              {navItems.find((n) => n.id === activeTab)?.label}
            </strong>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToLanding}
              className="lg:hidden px-3 py-1.5 rounded-md border border-[var(--clinic-border)] text-xs font-medium"
            >
              Ver Landing
            </button>
          </div>
        </header>

        <main className="p-6 max-w-6xl w-full mx-auto space-y-6">
          {bannerMessage && (
            <div
              role="status"
              className={`rounded-lg border px-4 py-3 text-sm flex items-center justify-between gap-4 ${
                bannerMessage.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              <span>{bannerMessage.text}</span>
              <button
                type="button"
                onClick={() => setBannerMessage(null)}
                aria-label="Cerrar aviso"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* TAB 1: CITAS Y PAGOS */}
          {activeTab === 'appointments' && (
            <div className="space-y-6">
              {/* KPI strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-[var(--clinic-border)] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[var(--clinic-border)]">
                <div className="p-5">
                  <p className="text-xs text-[var(--clinic-muted)]">Pendientes de validar</p>
                  <p className="font-mono-tabular text-2xl font-semibold text-amber-700 mt-1">
                    {kpis.pending}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-[var(--clinic-muted)]">{v.appointments} confirmadas</p>
                  <p className="font-mono-tabular text-2xl font-semibold text-emerald-700 mt-1">
                    {kpis.confirmed}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-[var(--clinic-muted)]">Canceladas</p>
                  <p className="font-mono-tabular text-2xl font-semibold text-[var(--clinic-muted)] mt-1">
                    {kpis.cancelled}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-[var(--clinic-muted)]">Pagos validados</p>
                  <p className="font-mono-tabular text-2xl font-semibold text-[var(--clinic-primary)] mt-1">
                    {formatCurrency(kpis.revenueCents)}
                  </p>
                </div>
              </div>

              {/* Barra de filtros */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="inline-flex items-center gap-1 p-1 bg-white border border-[var(--clinic-border)] rounded-lg overflow-x-auto">
                  {(
                    [
                      { key: 'all', label: 'Todas' },
                      { key: 'pending_payment', label: 'Sin pago' },
                      { key: 'pending_validation', label: 'Pendientes' },
                      { key: 'confirmed', label: 'Confirmadas' },
                      { key: 'cancelled', label: 'Canceladas' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setStatusFilter(tab.key)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        statusFilter === tab.key
                          ? 'text-white'
                          : 'text-[var(--clinic-muted)] hover:text-[var(--clinic-ink)]'
                      }`}
                      style={
                        statusFilter === tab.key
                          ? { backgroundColor: 'var(--clinic-primary)' }
                          : undefined
                      }
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full md:w-72">
                  <Search className="w-4 h-4 text-[var(--clinic-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder={`Buscar ${v.client.toLowerCase()}, código o ref...`}
                    className="w-full bg-white border border-[var(--clinic-border)] rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--clinic-primary)]"
                  />
                </div>
              </div>

              {/* Tabla de citas */}
              <div className="bg-white border border-[var(--clinic-border)] rounded-lg overflow-hidden">
                {filteredAppointments.length === 0 ? (
                  <div className="p-10 text-center">
                    <Users className="w-8 h-8 text-[var(--clinic-muted)]/50 mx-auto mb-2" />
                    <p className="text-sm font-medium text-[var(--clinic-ink)]">
                      No hay {v.appointments.toLowerCase()} para mostrar
                    </p>
                    <p className="text-xs text-[var(--clinic-muted)] mt-1">
                      Las reservas registradas desde la landing aparecerán aquí con su comprobante adjunto.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-[var(--clinic-surface)] border-b border-[var(--clinic-border)] text-xs text-[var(--clinic-muted)]">
                        <tr>
                          <th className="px-4 py-3 font-medium">Código</th>
                          <th className="px-4 py-3 font-medium">{v.client}</th>
                          <th className="px-4 py-3 font-medium">{v.service}</th>
                          <th className="px-4 py-3 font-medium">Fecha y Hora</th>
                          <th className="px-4 py-3 font-medium">Ref. Transferencia</th>
                          <th className="px-4 py-3 font-medium text-right">Valor</th>
                          <th className="px-4 py-3 font-medium">Estado</th>
                          <th className="px-4 py-3 font-medium text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--clinic-border)]">
                        {filteredAppointments.map((appt) => {
                          const badge = STATUS_BADGE[appt.status];
                          return (
                            <tr
                              key={appt.id}
                              className="hover:bg-[var(--clinic-surface)]/50 transition-colors"
                            >
                              <td className="px-4 py-3 font-mono-tabular font-medium text-xs">
                                {appt.bookingCode}
                              </td>
                              <td className="px-4 py-3">
                                <div className="font-medium text-[var(--clinic-ink)]">
                                  {appt.patientName}
                                </div>
                                <div className="text-xs text-[var(--clinic-muted)]">
                                  {appt.patientEmail}
                                </div>
                              </td>
                              <td className="px-4 py-3 text-xs">{appt.specialtyName}</td>
                              <td className="px-4 py-3 font-mono-tabular text-xs">
                                {appt.appointmentDate} · {appt.appointmentTime}
                              </td>
                              <td className="px-4 py-3 font-mono-tabular text-xs">
                                {appt.receiptReference}
                              </td>
                              <td className="px-4 py-3 font-mono-tabular text-xs text-right font-medium">
                                {formatCurrency(appt.priceCents)}
                              </td>
                              <td className="px-4 py-3">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded border text-xs font-medium whitespace-nowrap ${badge.classes}`}
                                >
                                  {badge.label}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedAppointment(appt);
                                    setAdminNotes(appt.adminNotes || '');
                                    setPendingConfirmationAction(null);
                                  }}
                                  className="px-3 py-1.5 rounded-md border border-[var(--clinic-border)] text-xs font-medium hover:bg-[var(--clinic-surface)] whitespace-nowrap"
                                >
                                  Revisar pago
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: ESPECIALIDADES Y HORARIOS */}
          {activeTab === 'specialties' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Lista de especialidades */}
              <div className="lg:col-span-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-semibold">{v.services}</h2>
                  <button
                    type="button"
                    onClick={startNewSpecialty}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white"
                    style={{ backgroundColor: 'var(--clinic-primary)' }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Nueva</span>
                  </button>
                </div>

                {specialties.map((spec) => (
                  <div
                    key={spec.id}
                    className={`bg-white border rounded-lg p-4 transition-colors ${
                      editingSpecialtyId === spec.id
                        ? 'border-[var(--clinic-primary)] ring-1 ring-[var(--clinic-primary)]'
                        : 'border-[var(--clinic-border)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm text-[var(--clinic-ink)]">
                          {spec.name}{' '}
                          {!spec.isActive && (
                            <span className="text-xs font-normal text-red-700">(Inactiva)</span>
                          )}
                        </p>
                        <p className="text-xs text-[var(--clinic-muted)] font-mono-tabular mt-1">
                          {spec.durationMinutes} min · {formatCurrency(spec.priceCents, spec.currency)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEditSpecialty(spec)}
                          className="px-2.5 py-1 rounded border border-[var(--clinic-border)] text-xs font-medium hover:bg-[var(--clinic-surface)]"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSpecialty(spec.id)}
                          aria-label={`Eliminar ${spec.name}`}
                          className="p-1.5 rounded text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Editor de especialidad + matriz horaria */}
              <form
                onSubmit={handleSaveSpecialty}
                className="lg:col-span-7 bg-white border border-[var(--clinic-border)] rounded-lg p-6 space-y-5"
              >
                <h3 className="font-display text-lg font-semibold">
                  {editingSpecialtyId ? `Editar ${v.service.toLowerCase()} y horarios` : `Agregar ${v.service.toLowerCase()}`}
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium mb-1">Nombre {v.ofService}</label>
                    <input
                      type="text"
                      required
                      value={specForm.name}
                      onChange={(e) => setSpecForm({ ...specForm, name: e.target.value })}
                      placeholder="Ej. Pediatría General"
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Duración de consulta (minutos)
                    </label>
                    <select
                      value={specForm.durationMinutes}
                      onChange={(e) =>
                        setSpecForm({ ...specForm, durationMinutes: Number(e.target.value) })
                      }
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm bg-white"
                    >
                      {[15, 20, 30, 45, 60, 90].map((m) => (
                        <option key={m} value={m}>
                          {m} minutos
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Atenciones simultáneas
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      step={1}
                      value={specForm.capacity}
                      onChange={(e) => setSpecForm({ ...specForm, capacity: Number(e.target.value) })}
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm font-mono-tabular"
                    />
                    <p className="text-[11px] text-[var(--clinic-muted)] mt-1">
                      Cuántos {v.professionals.toLowerCase()} atienden a la vez este servicio. Usa 1 si es uno solo.
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Tarifa (Bs)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={specForm.priceDollars}
                      onChange={(e) => setSpecForm({ ...specForm, priceDollars: e.target.value })}
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm font-mono-tabular"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium mb-1">Descripción</label>
                    <textarea
                      rows={2}
                      required
                      value={specForm.description}
                      onChange={(e) => setSpecForm({ ...specForm, description: e.target.value })}
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="inline-flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={specForm.isActive}
                      onChange={(e) => setSpecForm({ ...specForm, isActive: e.target.checked })}
                    />
                    <span>Visible y disponible para reservas</span>
                  </label>
                </div>

                <div className="border-t border-[var(--clinic-border)] pt-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--clinic-muted)] mb-3">
                    Horarios de atención por día
                  </p>
                  <div className="space-y-2">
                    {DAY_LABELS.map((day) => {
                      const cfg = specForm.scheduleJson[day.key] || {
                        enabled: false,
                        start: '09:00',
                        end: '17:00',
                      };
                      return (
                        <div
                          key={day.key}
                          className="flex flex-wrap items-center justify-between gap-3 py-1.5 border-b border-[var(--clinic-border)]/50 last:border-b-0"
                        >
                          <label className="inline-flex items-center gap-2 w-32 text-sm font-medium">
                            <input
                              type="checkbox"
                              checked={cfg.enabled}
                              onChange={(e) =>
                                setSpecForm({
                                  ...specForm,
                                  scheduleJson: {
                                    ...specForm.scheduleJson,
                                    [day.key]: { ...cfg, enabled: e.target.checked },
                                  },
                                })
                              }
                            />
                            <span>{day.full}</span>
                          </label>

                          <div className="flex items-center gap-2">
                            <input
                              type="time"
                              disabled={!cfg.enabled}
                              value={cfg.start}
                              onChange={(e) =>
                                setSpecForm({
                                  ...specForm,
                                  scheduleJson: {
                                    ...specForm.scheduleJson,
                                    [day.key]: { ...cfg, start: e.target.value },
                                  },
                                })
                              }
                              className="rounded border border-[var(--clinic-border)] px-2 py-1 text-xs font-mono-tabular disabled:opacity-40"
                            />
                            <span className="text-xs text-[var(--clinic-muted)]">a</span>
                            <input
                              type="time"
                              disabled={!cfg.enabled}
                              value={cfg.end}
                              onChange={(e) =>
                                setSpecForm({
                                  ...specForm,
                                  scheduleJson: {
                                    ...specForm.scheduleJson,
                                    [day.key]: { ...cfg, end: e.target.value },
                                  },
                                })
                              }
                              className="rounded border border-[var(--clinic-border)] px-2 py-1 text-xs font-mono-tabular disabled:opacity-40"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="submit"
                    disabled={savingSpecialty}
                    className="px-5 py-2.5 rounded-lg text-sm font-medium text-white disabled:opacity-60"
                    style={{ backgroundColor: 'var(--clinic-primary)' }}
                  >
                    {savingSpecialty
                      ? 'Guardando...'
                      : editingSpecialtyId
                      ? `Actualizar ${v.service.toLowerCase()}`
                      : `Crear ${v.service.toLowerCase()}`}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* TAB 3: DOCTORES */}
          {activeTab === 'doctors' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-semibold">Listado de {v.professionals.toLowerCase()}</h2>
                  <button
                    type="button"
                    onClick={startNewDoctor}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white"
                    style={{ backgroundColor: 'var(--clinic-primary)' }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Nuevo {v.professional.toLowerCase()}</span>
                  </button>
                </div>

                {doctors.map((doc) => (
                  <div
                    key={doc.id}
                    className={`bg-white border rounded-lg p-3.5 flex items-center gap-3.5 ${
                      editingDoctorId === doc.id
                        ? 'border-[var(--clinic-primary)] ring-1 ring-[var(--clinic-primary)]'
                        : 'border-[var(--clinic-border)]'
                    }`}
                  >
                    <SafeImage
                      src={doc.photoUrl}
                      alt={doc.name}
                      className="w-12 h-14 object-cover rounded border border-[var(--clinic-border)] shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm truncate">{doc.name}</p>
                      <p className="text-xs text-[var(--clinic-muted)] truncate">
                        {doc.specialtyName}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEditDoctor(doc)}
                        className="px-2.5 py-1 rounded border border-[var(--clinic-border)] text-xs font-medium hover:bg-[var(--clinic-surface)]"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteDoctor(doc.id)}
                        aria-label={`Eliminar ${doc.name}`}
                        className="p-1.5 rounded text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={handleSaveDoctor}
                className="lg:col-span-7 bg-white border border-[var(--clinic-border)] rounded-lg p-6 space-y-4"
              >
                <h3 className="font-display text-lg font-semibold">
                  {editingDoctorId ? `Editar perfil de ${v.professional.toLowerCase()}` : `Agregar ${v.professional.toLowerCase()}`}
                </h3>

                <div className="flex items-center gap-4">
                  <SafeImage
                    src={docForm.photoUrl}
                    alt="Vista previa"
                    className="w-20 h-24 object-cover rounded-lg border border-[var(--clinic-border)]"
                  />
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[var(--clinic-border)] text-xs font-medium cursor-pointer hover:bg-[var(--clinic-surface)]">
                    <Upload className="w-4 h-4" />
                    <span>Subir fotografía</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleDoctorPhotoUpload}
                      className="sr-only"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1">Nombre completo</label>
                    <input
                      type="text"
                      required
                      value={docForm.name}
                      onChange={(e) => setDocForm({ ...docForm, name: e.target.value })}
                      placeholder="Dr. / Dra. Nombre Apellido"
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Cargo o título</label>
                    <input
                      type="text"
                      required
                      value={docForm.title}
                      onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
                      placeholder={v.professional}
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">{v.service}</label>
                    <select
                      value={docForm.specialtyId}
                      onChange={(e) => {
                        const spec = specialties.find((s) => String(s.id) === e.target.value);
                        setDocForm({
                          ...docForm,
                          specialtyId: e.target.value,
                          specialtyName: spec?.name || docForm.specialtyName,
                        });
                      }}
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm bg-white"
                    >
                      <option value="">Otra / Personalizada</option>
                      {specialties.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Registro / Credenciales</label>
                    <input
                      type="text"
                      value={docForm.credentials}
                      onChange={(e) => setDocForm({ ...docForm, credentials: e.target.value })}
                      placeholder="Ej. CMP 45910 · Universidad Nacional"
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">Reseña profesional</label>
                  <textarea
                    rows={3}
                    required
                    value={docForm.bio}
                    onChange={(e) => setDocForm({ ...docForm, bio: e.target.value })}
                    className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingDoctor}
                    className="px-5 py-2.5 rounded-lg text-sm font-medium text-white disabled:opacity-60"
                    style={{ backgroundColor: 'var(--clinic-primary)' }}
                  >
                    {savingDoctor
                      ? 'Guardando...'
                      : editingDoctorId
                      ? 'Guardar cambios'
                      : `Agregar ${v.professional.toLowerCase()}`}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* TAB 4: GALERÍA */}
          {activeTab === 'gallery' && (
            <div className="space-y-6">
              <form
                onSubmit={handleAddGalleryItem}
                className="bg-white border border-[var(--clinic-border)] rounded-lg p-6"
              >
                <h2 className="font-display text-lg font-semibold mb-4">
                  Agregar fotografía a la galería
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                  <div>
                    <label className="block text-xs font-medium mb-1">Título del espacio</label>
                    <input
                      type="text"
                      required
                      value={galleryForm.title}
                      onChange={(e) => setGalleryForm({ ...galleryForm, title: e.target.value })}
                      placeholder="Ej. Consultorio de Cardiología"
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Descripción breve</label>
                    <input
                      type="text"
                      value={galleryForm.caption}
                      onChange={(e) => setGalleryForm({ ...galleryForm, caption: e.target.value })}
                      placeholder="Breve reseña visible bajo la foto"
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[var(--clinic-border)] text-xs font-medium cursor-pointer hover:bg-[var(--clinic-surface)]">
                      <Upload className="w-4 h-4" />
                      <span>{galleryForm.imageUrl ? 'Imagen lista' : 'Elegir imagen'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleGalleryUpload}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={savingGallery}
                      className="px-4 py-2 rounded-lg text-sm font-medium text-white whitespace-nowrap shrink-0"
                      style={{ backgroundColor: 'var(--clinic-primary)' }}
                    >
                      {savingGallery ? 'Subiendo...' : 'Agregar'}
                    </button>
                  </div>
                </div>
              </form>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {gallery.map((item) => (
                  <div
                    key={item.id}
                    className="bg-white border border-[var(--clinic-border)] rounded-lg overflow-hidden flex flex-col justify-between"
                  >
                    <div className="aspect-[4/3] bg-[#EFECE5]">
                      <SafeImage
                        src={item.imageUrl}
                        alt={item.title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-4 flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-sm">{item.title}</p>
                        <p className="text-xs text-[var(--clinic-muted)] mt-0.5">{item.caption}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteGalleryItem(item.id)}
                        aria-label={`Eliminar ${item.title}`}
                        className="p-1.5 rounded text-red-700 hover:bg-red-50 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 5: CONFIGURACIÓN, PALETA Y QR */}
          {activeTab === 'settings' && settingsForm && (
            <form onSubmit={handleSaveSettings} className="space-y-6">
              <div className="bg-white border border-[var(--clinic-border)] rounded-lg p-6 space-y-5">
                <h2 className="font-display text-lg font-semibold">
                  Identidad del negocio
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Nombre del negocio
                    </label>
                    <input
                      type="text"
                      required
                      value={settingsForm.clinicName}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, clinicName: e.target.value })
                      }
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Titular principal (Hero)</label>
                    <input
                      type="text"
                      required
                      value={settingsForm.tagline}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, tagline: e.target.value })
                      }
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium mb-1">
                      Descripción general del centro
                    </label>
                    <textarea
                      rows={3}
                      required
                      value={settingsForm.description}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, description: e.target.value })
                      }
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Dirección</label>
                    <input
                      type="text"
                      required
                      value={settingsForm.address}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, address: e.target.value })
                      }
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium mb-1">Teléfono</label>
                      <input
                        type="text"
                        required
                        value={settingsForm.phone}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, phone: e.target.value })
                        }
                        className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm font-mono-tabular"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">Correo de contacto</label>
                      <input
                        type="email"
                        required
                        value={settingsForm.contactEmail}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, contactEmail: e.target.value })
                        }
                        className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--clinic-border)] flex flex-wrap items-center gap-4">
                  <SafeImage
                    src={settingsForm.heroImageUrl}
                    alt="Imagen principal actual"
                    className="w-32 h-20 object-cover rounded border border-[var(--clinic-border)]"
                  />
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[var(--clinic-border)] text-xs font-medium cursor-pointer hover:bg-[var(--clinic-surface)]">
                    <Upload className="w-4 h-4" />
                    <span>Cambiar imagen principal (Hero)</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleHeroUpload}
                      className="sr-only"
                    />
                  </label>
                </div>

                <div className="pt-3 border-t border-[var(--clinic-border)] flex flex-wrap items-center gap-4">
                  <div className="w-32 h-20 flex items-center justify-center rounded border border-[var(--clinic-border)] bg-white p-2">
                    {settingsForm.logoUrl ? (
                      <img
                        src={settingsForm.logoUrl}
                        alt="Logo actual"
                        className="max-w-full max-h-full object-contain"
                      />
                    ) : (
                      <span className="text-xs text-[var(--clinic-muted)] text-center">Sin logo</span>
                    )}
                  </div>
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[var(--clinic-border)] text-xs font-medium cursor-pointer hover:bg-[var(--clinic-surface)]">
                    <Upload className="w-4 h-4" />
                    <span>{settingsForm.logoUrl ? 'Cambiar logo' : 'Subir logo (PNG con fondo transparente)'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleLogoUpload}
                      className="sr-only"
                    />
                  </label>
                  {settingsForm.logoUrl && (
                    <button
                      type="button"
                      onClick={() => setSettingsForm({ ...settingsForm, logoUrl: '' })}
                      className="text-xs font-medium text-red-700 hover:underline"
                    >
                      Quitar logo
                    </button>
                  )}
                </div>
              </div>

              {/* Tipo de negocio */}
              <div className="bg-white border border-[var(--clinic-border)] rounded-lg p-6 space-y-3">
                <div>
                  <h2 className="font-display text-lg font-semibold">Tipo de negocio</h2>
                  <p className="text-xs text-[var(--clinic-muted)] leading-relaxed">
                    Cambia los textos del sitio, de los correos y de los mensajes de WhatsApp
                    (por ejemplo: Paciente o Cliente, Especialidad o Servicio, Cita o Reserva).
                  </p>
                </div>
                <select
                  value={settingsForm.businessType || 'medical'}
                  onChange={(e) => setSettingsForm({ ...settingsForm, businessType: e.target.value })}
                  className="w-full max-w-sm rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm bg-white"
                >
                  {BUSINESS_TYPES.map((b) => (
                    <option key={b.value} value={b.value}>{b.label}</option>
                  ))}
                </select>
              </div>

              <MailSettingsCard authorizedFetch={authorizedFetch} defaultTo={firebaseUser?.email ?? ''} />

              {/* Reservas sin pago */}
              <div className="bg-white border border-[var(--clinic-border)] rounded-lg p-6 space-y-3">
                <div>
                  <h2 className="font-display text-lg font-semibold">Reservas sin pago</h2>
                  <p className="text-xs text-[var(--clinic-muted)] leading-relaxed">
                    El {v.client.toLowerCase()} puede reservar sin pagar y enviar su comprobante después. Si no lo hace
                    dentro de este plazo, la reserva se cancela sola y el horario vuelve a quedar libre.
                    Usa 0 para no cancelar automáticamente (solo tú podrás cancelarlas desde {v.appointments}).
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    min={0}
                    max={720}
                    step={1}
                    value={settingsForm.unpaidHoldHours ?? 24}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        unpaidHoldHours: Math.max(0, Math.min(720, Math.round(Number(e.target.value) || 0))),
                      })
                    }
                    className="w-28 rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm font-mono-tabular"
                  />
                  <span className="text-sm text-[var(--clinic-muted)]">
                    horas {settingsForm.unpaidHoldHours === 0 ? '(sin cancelación automática)' : ''}
                  </span>
                </div>
              </div>

              {/* Paleta Corporativa */}
              <div className="bg-white border border-[var(--clinic-border)] rounded-lg p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-semibold">Paleta Corporativa</h2>
                    <p className="text-xs text-[var(--clinic-muted)]">
                      Los colores seleccionados se aplican automáticamente en toda la landing y sistema de reservas.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {PALETTE_PRESETS.map((preset) => (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() =>
                          setSettingsForm({
                            ...settingsForm,
                            primaryColor: preset.primaryColor,
                            accentColor: preset.accentColor,
                            surfaceColor: preset.surfaceColor,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--clinic-border)] text-xs hover:bg-[var(--clinic-surface)]"
                      >
                        <span
                          className="w-3 h-3 rounded-sm"
                          style={{ backgroundColor: preset.primaryColor }}
                        />
                        <span>{preset.name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Color primario (Botones y marca)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={settingsForm.primaryColor}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, primaryColor: e.target.value })
                        }
                        className="w-10 h-10 rounded border border-[var(--clinic-border)] cursor-pointer"
                      />
                      <input
                        type="text"
                        value={settingsForm.primaryColor}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, primaryColor: e.target.value })
                        }
                        className="flex-1 rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm font-mono-tabular"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Color de acento (Subtítulos)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={settingsForm.accentColor}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, accentColor: e.target.value })
                        }
                        className="w-10 h-10 rounded border border-[var(--clinic-border)] cursor-pointer"
                      />
                      <input
                        type="text"
                        value={settingsForm.accentColor}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, accentColor: e.target.value })
                        }
                        className="flex-1 rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm font-mono-tabular"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Color de fondo general
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={settingsForm.surfaceColor}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, surfaceColor: e.target.value })
                        }
                        className="w-10 h-10 rounded border border-[var(--clinic-border)] cursor-pointer"
                      />
                      <input
                        type="text"
                        value={settingsForm.surfaceColor}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, surfaceColor: e.target.value })
                        }
                        className="flex-1 rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm font-mono-tabular"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* QR de Pago y Datos Bancarios */}
              <div className="bg-white border border-[var(--clinic-border)] rounded-lg p-6 space-y-5">
                <h2 className="font-display text-lg font-semibold">
                  Código QR y Datos para Transferencia
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                  <div className="md:col-span-4 flex flex-col items-center p-4 bg-[var(--clinic-surface)] border border-[var(--clinic-border)] rounded-lg">
                    <SafeImage
                      src={settingsForm.paymentQrImage}
                      alt="Código QR configurado"
                      fallbackTitle="Sin QR cargado"
                      className="w-40 h-40 object-contain bg-white p-2 rounded border border-[var(--clinic-border)] mb-3"
                    />
                    <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white border border-[var(--clinic-border)] text-xs font-medium cursor-pointer hover:bg-neutral-50">
                      <Upload className="w-4 h-4" />
                      <span>Subir nueva imagen QR</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleQrUpload}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  <div className="md:col-span-8 space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium mb-1">Entidad bancaria</label>
                        <input
                          type="text"
                          value={settingsForm.paymentBankName}
                          onChange={(e) =>
                            setSettingsForm({ ...settingsForm, paymentBankName: e.target.value })
                          }
                          className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Titular de la cuenta</label>
                        <input
                          type="text"
                          value={settingsForm.paymentAccountHolder}
                          onChange={(e) =>
                            setSettingsForm({
                              ...settingsForm,
                              paymentAccountHolder: e.target.value,
                            })
                          }
                          className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-xs font-medium mb-1">
                          Número de cuenta / CLABE / Alias
                        </label>
                        <input
                          type="text"
                          value={settingsForm.paymentAccountNumber}
                          onChange={(e) =>
                            setSettingsForm({
                              ...settingsForm,
                              paymentAccountNumber: e.target.value,
                            })
                          }
                          className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm font-mono-tabular"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">
                        Instrucciones mostradas al {v.client.toLowerCase()}
                      </label>
                      <textarea
                        rows={3}
                        value={settingsForm.paymentInstructions}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            paymentInstructions: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="px-6 py-2.5 rounded-lg text-sm font-medium text-white disabled:opacity-60"
                    style={{ backgroundColor: 'var(--clinic-primary)' }}
                  >
                    {savingSettings ? 'Guardando cambios...' : 'Guardar toda la configuración'}
                  </button>
                </div>
              </div>
            </form>
          )}
        </main>
      </div>

      {/* Modal de Revisión de Pago y Confirmación Explícita de Envío Gmail */}
      {selectedAppointment && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => !processingAppointment && setSelectedAppointment(null)}
        >
          <div
            className="bg-white rounded-lg max-w-3xl w-full max-h-[90vh] overflow-y-auto border border-[var(--clinic-border)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[var(--clinic-border)] flex items-center justify-between">
              <div>
                <p className="text-xs text-[var(--clinic-muted)] font-mono-tabular">
                  {selectedAppointment.bookingCode}
                </p>
                <h3 className="font-display text-lg font-semibold">
                  Validación de Comprobante y {v.appointment}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAppointment(null)}
                aria-label="Cerrar modal"
                className="p-1.5 rounded hover:bg-[var(--clinic-surface)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Comprobante subido por el paciente */}
              <div className="bg-[var(--clinic-surface)] border border-[var(--clinic-border)] rounded-lg p-3 flex flex-col items-center justify-center">
                <p className="text-xs text-[var(--clinic-muted)] mb-2 self-start font-medium">
                  Comprobante subido por el {v.client.toLowerCase()}
                </p>
                {selectedAppointment.receiptReference ? (
                  receiptLoading || !receiptData ? (
                    <div className="w-full rounded border border-dashed border-[var(--clinic-border)] bg-white p-6 text-center text-xs text-[var(--clinic-muted)]">
                      {receiptLoading ? 'Cargando comprobante...' : 'No se pudo cargar el comprobante.'}
                    </div>
                  ) : (
                  <SafeImage
                    src={receiptData}
                    alt={`Comprobante ${selectedAppointment.receiptReference}`}
                    className="w-full max-h-80 object-contain rounded bg-white border border-[var(--clinic-border)]"
                  />
                  )
                ) : (
                  <div className="w-full rounded border border-dashed border-[var(--clinic-border)] bg-white p-6 text-center text-xs text-[var(--clinic-muted)]">
                    El {v.client.toLowerCase()} aún no envió su comprobante de pago.
                  </div>
                )}
                <div className="w-full mt-3 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[var(--clinic-muted)]">Referencia</span>
                    <span className="font-mono-tabular font-semibold">
                      {selectedAppointment.receiptReference}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--clinic-muted)]">Titular pago</span>
                    <span className="font-medium">{selectedAppointment.receiptPayerName}</span>
                  </div>
                  {selectedAppointment.receiptBank && (
                    <div className="flex justify-between">
                      <span className="text-[var(--clinic-muted)]">Banco</span>
                      <span>{selectedAppointment.receiptBank}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Detalles de la cita y acciones */}
              <div className="flex flex-col justify-between space-y-4">
                <div className="space-y-3 text-sm">
                  <div className="flex justify-between items-center pb-2 border-b border-[var(--clinic-border)]">
                    <span className="text-[var(--clinic-muted)]">Estado actual</span>
                    <span
                      className={`px-2 py-0.5 rounded border text-xs font-medium ${
                        STATUS_BADGE[selectedAppointment.status].classes
                      }`}
                    >
                      {STATUS_BADGE[selectedAppointment.status].label}
                    </span>
                  </div>
                  <div>
                    <p className="text-xs text-[var(--clinic-muted)]">{v.client}</p>
                    <p className="font-semibold">{selectedAppointment.patientName}</p>
                    <p className="text-xs text-[var(--clinic-muted)]">
                      {selectedAppointment.patientEmail} · {selectedAppointment.patientPhone}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[var(--clinic-muted)]">{v.service} y Turno</p>
                    <p className="font-medium">{selectedAppointment.specialtyName}</p>
                    <p className="font-mono-tabular text-xs">
                      {selectedAppointment.appointmentDate} · {selectedAppointment.appointmentTime} (
                      {selectedAppointment.durationMinutes} min)
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[var(--clinic-muted)]">Importe esperado</p>
                    <p className="font-mono-tabular font-semibold text-base text-[var(--clinic-primary)]">
                      {formatCurrency(selectedAppointment.priceCents)}
                    </p>
                  </div>
                  {selectedAppointment.notes && (
                    <div>
                      <p className="text-xs text-[var(--clinic-muted)]">Motivo de consulta</p>
                      <p className="text-xs bg-[var(--clinic-surface)] p-2.5 rounded border border-[var(--clinic-border)]">
                        {selectedAppointment.notes}
                      </p>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Nota interna / motivo (opcional)
                    </label>
                    <textarea
                      rows={2}
                      value={adminNotes}
                      onChange={(e) => setAdminNotes(e.target.value)}
                      placeholder="Ej. Transferencia verificada en estado de cuenta"
                      className="w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                {/* Paso de confirmación explícita antes de enviar correo por Gmail */}
                {pendingConfirmationAction ? (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-3">
                    <p className="text-xs font-semibold text-amber-950">
                      Confirmar acción
                    </p>
                    <p className="text-xs text-amber-900 leading-relaxed">
                      {pendingConfirmationAction.mode === 'confirm_email' &&
                        `${selectedAppointment.status === 'pending_payment' ? `Se confirmará sin pago registrado (se cobrará ${v.atPlace}) a` : 'Se aprobará el pago de'} ${selectedAppointment.patientName}, ${v.theAppointment} ${selectedAppointment.bookingCode} quedará Confirmada y se enviará un correo automático de confirmación a ${selectedAppointment.patientEmail}.`}
                      {pendingConfirmationAction.mode === 'confirm_only' &&
                        `${selectedAppointment.status === 'pending_payment' ? `Se confirmará sin pago registrado ${v.theAppointment}` : `Se validará el pago y ${v.theAppointment}`} ${selectedAppointment.bookingCode} pasará a estado Confirmada sin enviar correo electrónico.`}
                      {pendingConfirmationAction.mode === 'cancel_email' &&
                        `Se cancelará ${v.theAppointment} ${selectedAppointment.bookingCode}, el horario quedará libre y se enviará una notificación a ${selectedAppointment.patientEmail}.`}
                      {pendingConfirmationAction.mode === 'cancel_only' &&
                        `Se cancelará ${v.theAppointment} ${selectedAppointment.bookingCode} y el horario volverá a quedar disponible en el calendario.`}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={processingAppointment}
                        onClick={executeAppointmentAction}
                        className="px-3.5 py-2 rounded-md text-xs font-medium text-white disabled:opacity-60"
                        style={{
                          backgroundColor: pendingConfirmationAction.mode.startsWith('cancel')
                            ? '#B91C1C'
                            : 'var(--clinic-primary)',
                        }}
                      >
                        {processingAppointment ? 'Procesando...' : 'Sí, confirmar acción'}
                      </button>
                      <button
                        type="button"
                        disabled={processingAppointment}
                        onClick={() => setPendingConfirmationAction(null)}
                        className="px-3 py-2 rounded-md border border-amber-300 bg-white text-xs font-medium text-amber-950"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 pt-2 border-t border-[var(--clinic-border)]">
                    {selectedAppointment.status !== 'confirmed' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setPendingConfirmationAction({ mode: 'confirm_email' })}
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium text-white"
                          style={{ backgroundColor: 'var(--clinic-primary)' }}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>{selectedAppointment.status === 'pending_payment' ? `Confirmar sin pago (se cobra ${v.atPlace}) y enviar correo` : 'Validar pago y enviar correo'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingConfirmationAction({ mode: 'confirm_only' })}
                          className="w-full px-4 py-2 rounded-lg border border-[var(--clinic-border)] text-xs font-medium text-[var(--clinic-ink)] hover:bg-[var(--clinic-surface)]"
                        >
                          {selectedAppointment.status === 'pending_payment' ? 'Confirmar sin pago, sin enviar correo' : `Confirmar ${ap} sin enviar correo`}
                        </button>
                      </>
                    )}

                    {selectedAppointment.status === 'confirmed' &&
                      !selectedAppointment.emailNotificationSent && (
                        <button
                          type="button"
                          onClick={() => setPendingConfirmationAction({ mode: 'confirm_email' })}
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-medium text-white"
                          style={{ backgroundColor: 'var(--clinic-primary)' }}
                        >
                          <Mail className="w-4 h-4" />
                          <span>Enviar correo de confirmación</span>
                        </button>
                      )}

                    {(() => {
                      const waLink = buildWhatsappLink(selectedAppointment, settings?.clinicName || '', settings?.businessType);
                      return waLink ? (
                        <a
                          href={waLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-emerald-300 bg-emerald-50 text-xs font-medium text-emerald-900 hover:bg-emerald-100"
                        >
                          Avisar por WhatsApp
                        </a>
                      ) : null;
                    })()}

                    {selectedAppointment.status !== 'cancelled' && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setPendingConfirmationAction({
                              mode: 'cancel_email',
                            })
                          }
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>{selectedAppointment.status === 'pending_payment' ? 'Cancelar reserva sin pago y liberar turno' : `Cancelar ${ap} y liberar turno`}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
