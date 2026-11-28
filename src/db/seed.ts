import { db } from './index.ts';
import {
  clinicSettings,
  doctors,
  galleryItems,
  specialties,
  SpecialtySchedule,
} from './schema.ts';

function buildDefaultQrSvgDataUri(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 220" width="220" height="220">
    <rect width="220" height="220" fill="#FFFFFF"/>
    <rect x="16" y="16" width="56" height="56" rx="4" fill="none" stroke="#1F5E5B" stroke-width="8"/>
    <rect x="30" y="30" width="28" height="28" rx="2" fill="#1F5E5B"/>
    <rect x="148" y="16" width="56" height="56" rx="4" fill="none" stroke="#1F5E5B" stroke-width="8"/>
    <rect x="162" y="30" width="28" height="28" rx="2" fill="#1F5E5B"/>
    <rect x="16" y="148" width="56" height="56" rx="4" fill="none" stroke="#1F5E5B" stroke-width="8"/>
    <rect x="30" y="162" width="28" height="28" rx="2" fill="#1F5E5B"/>
    <rect x="88" y="20" width="12" height="12" fill="#1A1F1C"/>
    <rect x="112" y="20" width="12" height="12" fill="#1A1F1C"/>
    <rect x="88" y="44" width="24" height="12" fill="#1A1F1C"/>
    <rect x="124" y="44" width="12" height="24" fill="#1A1F1C"/>
    <rect x="20" y="88" width="24" height="12" fill="#1A1F1C"/>
    <rect x="56" y="88" width="12" height="24" fill="#1A1F1C"/>
    <rect x="84" y="84" width="52" height="52" rx="6" fill="#FAF9F6" stroke="#B4693E" stroke-width="3"/>
    <text x="110" y="114" text-anchor="middle" font-family="sans-serif" font-size="9" font-weight="bold" fill="#1F5E5B">EJEMPLO</text>
    <rect x="148" y="88" width="16" height="16" fill="#1A1F1C"/>
    <rect x="176" y="88" width="24" height="12" fill="#1A1F1C"/>
    <rect x="152" y="116" width="20" height="16" fill="#1A1F1C"/>
    <rect x="184" y="116" width="16" height="24" fill="#1A1F1C"/>
    <rect x="88" y="152" width="16" height="20" fill="#1A1F1C"/>
    <rect x="116" y="148" width="24" height="12" fill="#1A1F1C"/>
    <rect x="148" y="152" width="16" height="24" fill="#1A1F1C"/>
    <rect x="176" y="152" width="24" height="16" fill="#1A1F1C"/>
    <rect x="88" y="184" width="36" height="16" fill="#1A1F1C"/>
    <rect x="136" y="184" width="20" height="16" fill="#1A1F1C"/>
    <rect x="168" y="184" width="32" height="16" fill="#1A1F1C"/>
  </svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf-8').toString('base64')}`;
}

const weekdaySchedule: SpecialtySchedule = {
  '0': { enabled: false, start: '09:00', end: '13:00' },
  '1': { enabled: true, start: '08:30', end: '17:30' },
  '2': { enabled: true, start: '08:30', end: '17:30' },
  '3': { enabled: true, start: '08:30', end: '17:30' },
  '4': { enabled: true, start: '08:30', end: '17:30' },
  '5': { enabled: true, start: '08:30', end: '16:30' },
  '6': { enabled: true, start: '09:00', end: '13:00' },
};

const specialistSchedule: SpecialtySchedule = {
  '0': { enabled: false, start: '09:00', end: '13:00' },
  '1': { enabled: true, start: '09:00', end: '16:30' },
  '2': { enabled: true, start: '09:00', end: '16:30' },
  '3': { enabled: true, start: '09:00', end: '16:30' },
  '4': { enabled: true, start: '09:00', end: '16:30' },
  '5': { enabled: true, start: '09:00', end: '15:00' },
  '6': { enabled: false, start: '09:00', end: '13:00' },
};

let seedPromise: Promise<void> | null = null;

export async function ensureInitialSeed(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function runSeed(): Promise<void> {
  const existingSettings = await db.select({ id: clinicSettings.id }).from(clinicSettings).limit(1);
  if (existingSettings.length > 0) {
    return;
  }

  await db.insert(clinicSettings).values({
    clinicName: 'Clínica Serena Salud',
    tagline: 'Medicina preventiva y atención especializada en un entorno sereno',
    description:
      'Somos un consultorio médico integral dedicado al cuidado cercano, el diagnóstico oportuno y el seguimiento personalizado. Nuestros especialistas atienden en horarios amplios y espacios diseñados para brindarte calma y confianza en cada consulta.',
    address: 'Dirección por configurar',
    phone: '+591 7XXX XXXX',
    contactEmail: 'contacto@ejemplo.com',
    primaryColor: '#1F5E5B',
    accentColor: '#B4693E',
    surfaceColor: '#FAF9F6',
    heroImageUrl: '/src/assets/images/hero_clinic_editorial_1795830428809.jpg',
    paymentQrImage: buildDefaultQrSvgDataUri(),
    paymentBankName: 'Banco por configurar',
    paymentAccountHolder: 'Titular por configurar',
    paymentAccountNumber: 'Cuenta por configurar',
    paymentInstructions:
      'Escanea el código QR con la aplicación de tu banco (QR Simple) o transfiere a la cuenta indicada. Al completar el pago, adjunta la captura del comprobante y el número de transacción para validar tu cita.',
  });

  const existingSpecs = await db.select({ id: specialties.id }).from(specialties).limit(1);
  let insertedSpecs: { id: number; name: string }[] = [];

  if (existingSpecs.length === 0) {
    insertedSpecs = await db
      .insert(specialties)
      .values([
        {
          name: 'Medicina General e Interna',
          description:
            'Evaluación clínica integral, control de enfermedades crónicas, chequeos preventivos y orientación diagnóstica.',
          durationMinutes: 30,
          priceCents: 15000,
          currency: 'BOB',
          scheduleJson: weekdaySchedule,
          isActive: true,
          sortOrder: 1,
        },
        {
          name: 'Cardiología Preventiva',
          description:
            'Valoración cardiovascular completa, control de hipertensión, lectura electrocardiográfica y plan de riesgo vascular.',
          durationMinutes: 45,
          priceCents: 25000,
          currency: 'BOB',
          scheduleJson: specialistSchedule,
          isActive: true,
          sortOrder: 2,
        },
        {
          name: 'Dermatología Clínica',
          description:
            'Diagnóstico y tratamiento de afecciones de la piel, cabello y uñas con dermatoscopia digital de precisión.',
          durationMinutes: 30,
          priceCents: 20000,
          currency: 'BOB',
          scheduleJson: weekdaySchedule,
          isActive: true,
          sortOrder: 3,
        },
        {
          name: 'Nutrición y Metabolismo',
          description:
            'Planes nutricionales clínicos personalizados para salud metabólica, digestiva y composición corporal.',
          durationMinutes: 45,
          priceCents: 18000,
          currency: 'BOB',
          scheduleJson: weekdaySchedule,
          isActive: true,
          sortOrder: 4,
        },
      ])
      .returning({ id: specialties.id, name: specialties.name });
  }

  const existingDoctors = await db.select({ id: doctors.id }).from(doctors).limit(1);
  if (existingDoctors.length === 0) {
    const specMap = new Map(insertedSpecs.map((s) => [s.name, s.id]));
    await db.insert(doctors).values([
      {
        name: 'Dra. Sofía Valenzuela',
        title: 'Directora Médica · Medicina Interna',
        specialtyId: specMap.get('Medicina General e Interna') ?? null,
        specialtyName: 'Medicina General e Interna',
        credentials: 'Matrícula profesional por completar · 12 años de experiencia clínica',
        bio: 'Especialista en medicina preventiva del adulto, enfoque integrativo y manejo coordinado de patologías metabólicas.',
        photoUrl: '/src/assets/images/doctor_portrait_1_1795830428912.jpg',
        sortOrder: 1,
        isActive: true,
      },
      {
        name: 'Dr. Alejandro Mendoza',
        title: 'Cardiólogo Clínico y Preventivo',
        specialtyId: specMap.get('Cardiología Preventiva') ?? null,
        specialtyName: 'Cardiología Preventiva',
        credentials: 'Matrícula profesional por completar · Fellowship en Ecocardiografía',
        bio: 'Dedicado a la detección temprana del riesgo cardiovascular, hipertensión arterial y medicina del deporte.',
        photoUrl: '/src/assets/images/doctor_portrait_2_1795830429054.jpg',
        sortOrder: 2,
        isActive: true,
      },
      {
        name: 'Dra. Valeria Castañeda',
        title: 'Dermatóloga Clínica',
        specialtyId: specMap.get('Dermatología Clínica') ?? null,
        specialtyName: 'Dermatología Clínica',
        credentials: 'Matrícula profesional por completar · Dermatoscopia Avanzada',
        bio: 'Atención cercana para salud cutánea, dermatología clínica del adulto y prevención oncológica de piel.',
        photoUrl: '/src/assets/images/clinic_gallery_consultation_1795830429917.jpg',
        sortOrder: 3,
        isActive: true,
      },
    ]);
  }

  const existingGallery = await db.select({ id: galleryItems.id }).from(galleryItems).limit(1);
  if (existingGallery.length === 0) {
    await db.insert(galleryItems).values([
      {
        title: 'Recepción y Sala de Estar',
        caption:
          'Materiales nobles, vegetación natural y luz de día para recibirte sin el estrés de una clínica convencional.',
        imageUrl: '/src/assets/images/hero_clinic_editorial_1795830428809.jpg',
        sortOrder: 1,
      },
      {
        title: 'Consultorios Privados',
        caption:
          'Salas acústicamente aisladas preparadas para escuchar tu historia clínica con tiempo y privacidad.',
        imageUrl: '/src/assets/images/clinic_gallery_consultation_1795830429917.jpg',
        sortOrder: 2,
      },
      {
        title: 'Suite de Diagnóstico',
        caption:
          'Equipos clínicos de precisión en un ambiente luminoso y confortable para estudios ambulatorios.',
        imageUrl: '/src/assets/images/clinic_gallery_diagnostics_1795830429975.jpg',
        sortOrder: 3,
      },
    ]);
  }
}
