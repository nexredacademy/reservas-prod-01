# Sistema Integral de Reservas y Gestión para Centro Médico

Plataforma web completa en español para la gestión de citas médicas, compuesta por una landing page editorial personalizable con agendamiento interactivo y pago por transferencia QR, y un panel administrativo conectado a PostgreSQL y Gmail para validar comprobantes y confirmar reservas automáticamente.

---

## Revisión del Usuario y Decisiones Críticas

> [!IMPORTANT]
> Este plan incorpora las definiciones confirmadas en la entrevista inicial. Durante la fase de construcción se solicitará tu confirmación en la interfaz para habilitar la base de datos PostgreSQL (Cloud SQL) y el acceso de envío mediante tu cuenta de Gmail (Google OAuth).

- **Notificaciones por correo**: Envío real desde la cuenta de Gmail del administrador mediante Google OAuth al validar el pago de una cita (con diálogo de confirmación previo).
- **Persistencia e infraestructura**: Servidor backend en Node/Express con PostgreSQL mediante Drizzle ORM, preparado tanto para el entorno Cloud SQL como para ejecución contenerizada completa con Docker (`Dockerfile` y `docker-compose`).
- **Flujo de reserva en calendario**: El paciente selecciona únicamente la especialidad deseada y escoge fecha y hora dentro del horario general configurado para dicha especialidad.
- **Idioma y estética inicial**: Toda la interfaz, landing y correos en español, con estética clínica cálida y editorial, manteniendo la paleta corporativa personalizable en tiempo real desde el panel administrativo.

---

## 1. Visión General y Concepto Principal

- **Qué hace**: Permite a los pacientes conocer el centro médico, sus especialidades, equipo médico e instalaciones, y agendar citas en línea eligiendo una especialidad y un horario disponible. Al finalizar, el paciente visualiza el código QR del consultorio y sube la imagen y datos de su comprobante de transferencia. El administrador gestiona la identidad visual (nombre y paleta corporativa), horarios por especialidad, doctores, galería, QR de pago y valida cada comprobante desde su panel, disparando un correo automático de confirmación por Gmail.
- **Público objetivo**:
  - *Pacientes*: Buscan agendar consultas médicas de forma clara, rápida y confiable desde escritorio o móvil.
  - *Administradores del consultorio*: Requieren control total sobre la imagen del centro, disponibilidad por especialidad, verificación visual de pagos por transferencia y comunicación automática con el paciente.
- **Valor principal**: Elimina la coordinación manual por mensajería y centraliza agenda, identidad de marca y validación de transferencias con respaldo documental en un solo flujo.

---

## 2. Experiencia de Usuario y Diseño Visual

### Flujos Principales de Usuario

1. **Landing Pública y Agendamiento del Paciente**:
   - El visitante recorre la presentación del centro médico (nombre y descripción configurables), explora las especialidades con sus horarios y tarifas, conoce al equipo médico y navega la galería de instalaciones.
   - Al hacer clic en **Agendar cita**, selecciona una **Especialidad**; el calendario interactivo calcula dinámicamente los días hábiles y bloques horarios libres según la configuración de esa especialidad y las reservas existentes (pendientes o confirmadas).
   - El paciente ingresa sus datos de contacto (nombre completo, correo electrónico, teléfono y motivo de consulta) y avanza al paso final de **Pago por Transferencia**.
   - Se muestra la imagen del código QR configurada por el administrador junto con los datos bancarios. El paciente adjunta la imagen del comprobante de transferencia y registra el número de referencia/titular.
   - La cita se registra como **Pendiente de validación**, bloqueando el horario elegido y mostrando un resumen con código de reserva.

2. **Panel de Control Administrativo**:
   - El administrador inicia sesión con su cuenta de Google (y autoriza el envío de correos con Gmail).
   - **Gestión de Citas y Pagos**: Visualiza la lista filtrable de reservas (pendientes, confirmadas, canceladas), abre el visor del comprobante subido por el paciente y ejecuta **Validar pago y confirmar** (previo modal de confirmación que detalla el envío del correo al paciente vía Gmail) o **Cancelar cita** (liberando el horario).
   - **Horarios por Especialidad**: Configura cada especialidad (nombre, descripción, duración de consulta, tarifa, días de atención y rango horario de inicio/fin).
   - **Doctores y Galería**: Agrega, edita o elimina perfiles médicos (nombre, especialidad, reseña, fotografía) y fotografías de la galería del centro.
   - **Configuración e Identidad**: Modifica en vivo el nombre del centro médico, texto descriptivo general, datos de contacto, imagen del código QR, instrucciones bancarias y la **paleta corporativa** (color primario, color de acento y tono de superficie), reflejándose automáticamente en toda la landing pública.

### Identidad Visual y Tema

- **Dirección estética**: Clínica cálida y editorial — transmite cercanía humana, rigor médico y serenidad sin caer en plantillas hospitalarias frías ni saturación tecnológica.
- **Sistema de color y tokens (60-30-10)**:
  - *Lienzo neutral (60%)*: Blanco cálido papel (`#FAF9F6`) como `--background`, manteniendo alto contraste de lectura (`#1A1F1C`).
  - *Superficies estructurales (30%)*: Superficie limpia (`#FFFFFF` / `#F3F1EC`) con bordes finos (`1px solid rgba(26,31,28,0.08)`), sin sombras pesadas ni tarjetas anidadas.
  - *Acento corporativo configurable (10%)*: Verde salvia profundo (`#1F5E5B`) como `--primary` por defecto y terracota sobria / ámbar clínico (`#B4693E`) como `--accent` por defecto, sobrescritos dinámicamente mediante variables CSS desde la base de datos cuando el administrador personaliza su paleta.
  - *Estados semánticos*: Verde (`#16A34A` + etiqueta "Confirmada"), Ámbar (`#D97706` + etiqueta "Pendiente de validación") y Carmesí (`#DC2626` + etiqueta "Cancelada"), siempre acompañados de texto explícito.
- **Tipografía y jerarquía**:
  - *Títulos y marca*: `Fraunces` (editorial con serifa cálida y humanista) con ajuste `text-wrap: balance`.
  - *Cuerpo y controles*: `Plus Jakarta Sans` (legibilidad limpia a 15–16px para descripciones y formularios).
  - *Horarios, precios y métricas*: `JetBrains Mono` con `tabular-nums` para alineación perfecta en calendario, tarifas y tabla de citas.
- **Navegación y contención visual**:
  - Barra superior estricta de 3 zonas: nombre del centro en una sola línea, 4 enlaces de sección (`Especialidades`, `Doctores`, `Galería`, `Reservar`) y un botón de acción (`Agendar cita` / acceso administrativo discreto).
  - Metadatos sin píldoras decorativas (separadores tipográficos `·`), máximo un nivel de elevación en tarjetas y activos visuales generados a medida para la clínica, doctores y galería inicial.

### Retroalimentación Interactiva y Movimiento

- Transiciones suaves (`150–200ms`) solo en `transform` y `opacity` al cambiar de mes/día en el calendario o abrir el visor de comprobantes.
- Estados explícitos de carga (esqueletos en tabla y calendario), estados vacíos guiados y mensajes de confirmación inmediatos al crear reservas, actualizar paleta o enviar el correo de confirmación.

---

## 3. Decisiones Clave de Producto y Compromisos

- **Citas por especialidad con horario general vs. agenda individual por doctor**:
  - *Enfoque elegido*: La disponibilidad del calendario se calcula directamente a partir de los días, rango horario y duración configurados en cada especialidad, mostrando todos los doctores en la landing como equipo del centro.
  - *Por qué*: Responde exactamente al flujo elegido, agiliza la reserva del paciente en menos pasos y permite administrar turnos generales por área clínica sin fricción.
- **Base de datos PostgreSQL compatible con Cloud SQL y Docker**:
  - *Enfoque elegido*: Backend Express conectado mediante `pg` Pool (método de objeto con variables `SQL_*`) y Drizzle ORM, junto con archivos `Dockerfile` y `docker-compose` listos para levantar backend y PostgreSQL en contenedores.
  - *Por qué*: Garantiza integridad referencial para evitar reservas duplicadas en el mismo horario, funciona nativamente con el aprovisionamiento en la nube y entrega al cliente el empaquetado Docker solicitado.
- **Almacenamiento de imágenes (QR, comprobantes, doctores, galería)**:
  - *Enfoque elegido*: Almacenamiento controlado de imágenes optimizadas/validadas en formato seguro dentro de PostgreSQL (o servidas vía endpoint dedicado con validación de tipo MIME y límite de tamaño).
  - *Por qué*: Asegura portabilidad total tanto en el entorno administrado como dentro de un contenedor Docker sin depender de volúmenes externos adicionales ni enlaces rotos.
- **Envío de correo por Gmail OAuth con confirmación previa**:
  - *Enfoque elegido*: El cliente envía la solicitud autenticada con el token de acceso de Gmail del administrador hacia el endpoint del backend (o Gmail API) únicamente tras confirmar en un cuadro de diálogo explícito.
  - *Por qué*: Cumple con las mejores prácticas de seguridad para flujos OAuth en navegador y evita envíos accidentales de correos antes de revisar el comprobante.

---

## 4. Arquitectura Técnica y Estrategia de Datos

### Diagrama de Sistema y Flujo de Componentes

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    CLIENTE WEB (React + Tailwind v4)                    │
│                                                                         │
│  ┌──────────────────────────┐       ┌────────────────────────────────┐  │
│  │   Landing y Agendamiento │       │   Panel Administrativo (Auth)  │  │
│  │  • Tema dinámico (CSS)   │       │  • Visor de comprobantes       │  │
│  │  • Especialidades        │       │  • Validar / Cancelar + Gmail  │  │
│  │  • Calendario por turno  │       │  • Config: Nombre, Paleta, QR  │  │
│  │  • Carga comprobante QR  │       │  • CRUD Especialidades/Docs/Gal│  │
│  └────────────┬─────────────┘       └───────────────┬────────────────┘  │
└───────────────┼─────────────────────────────────────┼───────────────────┘
                │ HTTP / JSON                         │ Bearer (Firebase + Gmail)
                ▼                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                  SERVIDOR BACKEND (Express + TypeScript)                │
│                                                                         │
│  • Rutas públicas: configuración landing, slots libres, crear reserva   │
│  • Rutas admin protegidas: verificación Firebase Auth + rol admin       │
│  • Servicio Gmail: armado RFC 2822 y envío con token OAuth del admin    │
│  • Validación de colisión de horarios y MIME/tamaño de comprobantes     │
└───────────────────────────────────────┬─────────────────────────────────┘
                                        │ Drizzle ORM + pg Pool (SQL_*)
                                        ▼
┌─────────────────────────────────────────────────────────────────────────┐
│             POSTGRESQL (Cloud SQL / Contenedor Docker Postgres)         │
│                                                                         │
│  [clinic_settings]  [specialties]  [doctors]  [gallery]  [appointments] │
└─────────────────────────────────────────────────────────────────────────┘
```

### Modelo de Datos Relacional

- **Usuarios Administradores**: `uid` de Firebase Auth, correo electrónico, rol y fecha de registro (sincronización automática al iniciar sesión; el correo del propietario inicial queda autorizado como administrador).
- **Configuración del Centro (`clinic_settings`)**: Nombre del centro médico, descripción general, dirección, teléfono, correo de contacto, paleta corporativa (`primaryColor`, `accentColor`, `surfaceColor`), imagen del QR de pago e instrucciones de transferencia bancaria.
- **Especialidades (`specialties`)**: Nombre, descripción, duración de cita en minutos, tarifa, estado activo y configuración de horarios disponibles por día de la semana (p. ej. lunes a sábado con hora de inicio y fin).
- **Doctores (`doctors`)**: Nombre completo, especialidad asociada, biografía breve, fotografía y orden de visualización.
- **Galería (`gallery_items`)**: Título, descripción breve, imagen y orden de visualización.
- **Citas y Comprobantes (`appointments`)**: Referencia a especialidad, fecha (`YYYY-MM-DD`), hora (`HH:mm`), datos del paciente (nombre, correo, teléfono, notas), estado (`pending_validation`, `confirmed`, `cancelled`), imagen del comprobante de transferencia, referencia bancaria/titular, marca de validación de pago y estado de notificación por correo.

### Mapeo Interactivo y Salvaguardas de Seguridad

- **Cálculo de disponibilidad en tiempo real**: Al seleccionar especialidad y fecha, el servidor genera los bloques horarios válidos según la regla del día y descuenta las citas que no estén canceladas, garantizando que dos pacientes no reserven el mismo bloque.
- **Salvaguardas de seguridad integradas**:
  - Todas las credenciales de base de datos se leen exclusivamente desde variables de entorno en el servidor (`SQL_*`), sin exponer secretos al cliente.
  - Todas las consultas a PostgreSQL utilizan consultas parametrizadas mediante Drizzle ORM, y las cargas de imágenes validan tipo de archivo permitido y límite de tamaño antes de persistirse.
  - Las rutas administrativas verifican el token de Firebase Auth y el rol autorizado en el servidor antes de permitir cambios de configuración, validaciones de pago o lectura de datos privados de pacientes.
