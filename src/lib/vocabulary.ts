export type BusinessType = 'medical' | 'dental' | 'beauty' | 'vet';

export interface Vocab {
  label: string;
  place: string;
  atPlace: string;
  professional: string;
  professionals: string;
  theProfessional: string;
  service: string;
  services: string;
  theService: string;
  aService: string;
  ofService: string;
  client: string;
  theClient: string;
  appointment: string;
  appointments: string;
  theAppointment: string;
  anAppointment: string;
  chooseProfessional: string;
  chooseService: string;
  teamTitle: string;
  badge: string;
  gallery: string;
  heroTagline: string;
}

const VOCAB: Record<BusinessType, Vocab> = {
  medical: {
    label: 'Centro médico', place: 'consultorio', atPlace: 'en el consultorio',
    professional: 'Doctor', professionals: 'Doctores', theProfessional: 'el doctor',
    service: 'Especialidad', services: 'Especialidades', theService: 'la especialidad', ofService: 'de la especialidad', aService: 'una especialidad',
    client: 'Paciente', theClient: 'el paciente',
    appointment: 'Cita', appointments: 'Citas', theAppointment: 'la cita', anAppointment: 'una cita',
    chooseProfessional: 'Elige a tu doctor', chooseService: 'Elige la especialidad',
    teamTitle: 'Nuestro equipo médico',
    badge: 'Atención médica personalizada',
    gallery: 'Conoce nuestras salas de espera, consultorios privados y áreas de diagnóstico.',
    heroTagline: 'Atención médica de calidad, con reserva en línea.',
  },
  dental: {
    label: 'Consultorio odontológico', place: 'consultorio odontológico', atPlace: 'en el consultorio odontológico',
    professional: 'Odontólogo', professionals: 'Odontólogos', theProfessional: 'el odontólogo',
    service: 'Tratamiento', services: 'Tratamientos', theService: 'el tratamiento', ofService: 'del tratamiento', aService: 'un tratamiento',
    client: 'Paciente', theClient: 'el paciente',
    appointment: 'Cita', appointments: 'Citas', theAppointment: 'la cita', anAppointment: 'una cita',
    chooseProfessional: 'Elige a tu odontólogo', chooseService: 'Elige el tratamiento',
    teamTitle: 'Nuestro equipo de odontólogos',
    badge: 'Atención odontológica personalizada',
    gallery: 'Conoce nuestras instalaciones, consultorios y equipos de atención.',
    heroTagline: 'Cuidamos tu sonrisa. Reserva tu cita en línea.',
  },
  beauty: {
    label: 'Centro de belleza', place: 'salón', atPlace: 'en el salón',
    professional: 'Especialista', professionals: 'Especialistas', theProfessional: 'la especialista',
    service: 'Servicio', services: 'Servicios', theService: 'el servicio', ofService: 'del servicio', aService: 'un servicio',
    client: 'Cliente', theClient: 'el cliente',
    appointment: 'Reserva', appointments: 'Reservas', theAppointment: 'la reserva', anAppointment: 'una reserva',
    chooseProfessional: 'Elige a tu especialista', chooseService: 'Elige el servicio',
    teamTitle: 'Nuestro equipo',
    badge: 'Belleza y cuidado personal',
    gallery: 'Conoce nuestro salón, nuestras instalaciones y nuestro trabajo.',
    heroTagline: 'Belleza y cuidado personal. Reserva tu turno en línea.',
  },
  vet: {
    label: 'Veterinaria', place: 'veterinaria', atPlace: 'en la veterinaria',
    professional: 'Veterinario', professionals: 'Veterinarios', theProfessional: 'el veterinario',
    service: 'Servicio', services: 'Servicios', theService: 'el servicio', ofService: 'del servicio', aService: 'un servicio',
    client: 'Cliente', theClient: 'el cliente',
    appointment: 'Cita', appointments: 'Citas', theAppointment: 'la cita', anAppointment: 'una cita',
    chooseProfessional: 'Elige a tu veterinario', chooseService: 'Elige el servicio',
    teamTitle: 'Nuestro equipo veterinario',
    badge: 'Cuidado veterinario personalizado',
    gallery: 'Conoce nuestras instalaciones y áreas de atención.',
    heroTagline: 'Cuidamos a tu mascota. Reserva su cita en línea.',
  },
};

export const BUSINESS_TYPES = (Object.keys(VOCAB) as BusinessType[]).map((k) => ({
  value: k,
  label: VOCAB[k].label,
}));

export function isBusinessType(v: unknown): v is BusinessType {
  return typeof v === 'string' && v in VOCAB;
}

export function vocabFor(type?: string | null): Vocab {
  return isBusinessType(type) ? VOCAB[type] : VOCAB.medical;
}
