export interface DaySchedule {
  enabled: boolean;
  start: string;
  end: string;
}

export type SpecialtySchedule = Record<string, DaySchedule>;

export interface ClinicSettings {
  id: number;
  clinicName: string;
  tagline: string;
  description: string;
  address: string;
  phone: string;
  contactEmail: string;
  primaryColor: string;
  accentColor: string;
  surfaceColor: string;
  heroImageUrl: string;
  logoUrl: string;
  unpaidHoldHours: number;
  businessType: string;
  paymentQrImage: string;
  paymentBankName: string;
  paymentAccountHolder: string;
  paymentAccountNumber: string;
  paymentInstructions: string;
}

export interface Specialty {
  id: number;
  name: string;
  description: string;
  durationMinutes: number;
  capacity: number;
  priceCents: number;
  currency: string;
  scheduleJson: SpecialtySchedule;
  isActive: boolean;
  sortOrder: number;
}

export interface Doctor {
  id: number;
  name: string;
  title: string;
  specialtyId: number | null;
  specialtyName: string;
  credentials: string;
  bio: string;
  photoUrl: string;
  sortOrder: number;
  isActive: boolean;
}

export interface GalleryItem {
  id: number;
  title: string;
  caption: string;
  imageUrl: string;
  sortOrder: number;
}

export type AppointmentStatus = 'pending_payment' | 'pending_validation' | 'confirmed' | 'cancelled';

export interface Appointment {
  id: number;
  bookingCode: string;
  specialtyId: number;
  specialtyName: string;
  appointmentDate: string;
  appointmentTime: string;
  durationMinutes: number;
  priceCents: number;
  patientName: string;
  patientEmail: string;
  patientPhone: string;
  notes: string;
  status: AppointmentStatus;
  receiptImage?: string;
  hasReceipt?: boolean;
  receiptReference: string;
  receiptPayerName: string;
  receiptBank: string;
  paymentVerified: boolean;
  paymentVerifiedAt: string | null;
  emailNotificationSent: boolean;
  emailSentAt: string | null;
  adminNotes: string;
  createdAt: string;
}

export interface TimeSlot {
  time: string;
  available: boolean;
  reason: 'occupied' | 'past' | null;
  remaining?: number;
}

export interface AdminUser {
  id: number;
  uid: string;
  email: string;
  name: string;
  role: string;
}
