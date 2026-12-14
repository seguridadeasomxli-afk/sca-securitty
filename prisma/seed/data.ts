/** Datos base ficticios para la demo. Cualquier parecido con personas o empresas reales es coincidencia. */

export const FIRST_NAMES_M = [
  "José", "Juan", "Luis", "Carlos", "Jorge", "Miguel", "Francisco", "Alejandro", "Ricardo", "Fernando", "Roberto", "Eduardo",
  "Daniel", "Héctor", "Javier", "Raúl", "Sergio", "Arturo", "Manuel", "Óscar", "Rafael", "Alberto", "Martín", "Andrés",
  "Iván", "Gerardo", "Omar", "Víctor", "Ernesto", "Rubén", "Adrián", "Hugo", "Gustavo", "Pablo", "Saúl", "Ramón",
];
export const FIRST_NAMES_F = [
  "María", "Guadalupe", "Ana", "Laura", "Verónica", "Patricia", "Alejandra", "Claudia", "Gabriela", "Adriana", "Mónica",
  "Leticia", "Sandra", "Rosa", "Diana", "Karla", "Daniela", "Fernanda", "Elena", "Silvia", "Lucía", "Mariana", "Paola",
  "Brenda", "Yolanda", "Irma", "Norma", "Cecilia", "Andrea", "Valeria", "Sofía", "Jimena",
];
export const SURNAMES = [
  "Hernández", "García", "Martínez", "López", "González", "Rodríguez", "Pérez", "Sánchez", "Ramírez", "Cruz", "Flores",
  "Gómez", "Morales", "Vázquez", "Reyes", "Jiménez", "Torres", "Díaz", "Gutiérrez", "Ruiz", "Mendoza", "Aguilar", "Ortiz",
  "Moreno", "Castillo", "Romero", "Álvarez", "Méndez", "Chávez", "Rivera", "Juárez", "Ramos", "Domínguez", "Herrera",
  "Medina", "Castro", "Vargas", "Guzmán", "Velázquez", "Salazar", "Rojas", "Contreras", "Luna", "Ortega", "Soto", "Valdez",
  "Ibarra", "Cervantes", "Delgado", "Navarro", "Bautista", "Acosta", "Espinoza", "Sandoval", "Félix", "Quintero", "Zamora",
];

export const SITES = [
  { code: "MXL", name: "Mexicali", timezone: "America/Tijuana", address: "Parque Industrial (demo), Mexicali, B.C.", border: true },
  { code: "TIJ", name: "Tijuana", timezone: "America/Tijuana", address: "Zona Industrial (demo), Tijuana, B.C.", border: true },
  { code: "ENS", name: "Ensenada", timezone: "America/Tijuana", address: "Zona Portuaria (demo), Ensenada, B.C.", border: true },
  { code: "CUA", name: "Cuautitlán", timezone: "America/Mexico_City", address: "Corredor Industrial (demo), Cuautitlán Izcalli, Edo. Méx.", border: false },
] as const;

export type CheckpointSeed = {
  code: string;
  name: string;
  direction: "ENTRY" | "EXIT" | "MIXED";
  modality: "PEDESTRIAN" | "LIGHT_VEHICLE" | "HEAVY_CARGO" | "MIXED";
};

export const CHECKPOINTS: Record<string, CheckpointSeed[]> = {
  MXL: [
    { code: "C1", name: "Caseta 1 · Peatonal", direction: "MIXED", modality: "PEDESTRIAN" },
    { code: "C2", name: "Caseta 2 · Vehicular", direction: "MIXED", modality: "LIGHT_VEHICLE" },
    { code: "C3", name: "Caseta 3 · Carga", direction: "MIXED", modality: "HEAVY_CARGO" },
  ],
  TIJ: [
    { code: "C1", name: "Caseta 1 · Principal", direction: "MIXED", modality: "MIXED" },
    { code: "C2", name: "Caseta 2 · Entrada de carga", direction: "ENTRY", modality: "HEAVY_CARGO" },
    { code: "C3", name: "Caseta 3 · Salida de carga", direction: "EXIT", modality: "HEAVY_CARGO" },
  ],
  ENS: [
    { code: "C1", name: "Caseta 1 · Principal", direction: "MIXED", modality: "MIXED" },
    { code: "C2", name: "Caseta 2 · Carga", direction: "MIXED", modality: "HEAVY_CARGO" },
  ],
  CUA: [
    { code: "C1", name: "Caseta 1 · Peatonal y vehicular", direction: "MIXED", modality: "MIXED" },
    { code: "C2", name: "Caseta 2 · Entrada de carga", direction: "ENTRY", modality: "HEAVY_CARGO" },
    { code: "C3", name: "Caseta 3 · Salida de carga", direction: "EXIT", modality: "HEAVY_CARGO" },
  ],
};

export const ZONES = [
  ["Patio de maniobras", "PATIO"],
  ["Andenes", "DOCKS"],
  ["Oficinas administrativas", "OFFICES"],
  ["Almacén general", "WAREHOUSE"],
  ["Taller de mantenimiento", "WORKSHOP"],
  ["Cuarto de servidores y bóveda", "RESTRICTED"],
] as const;

export const SHIFTS = [
  { name: "Matutino", start: "06:00", end: "14:00" },
  { name: "Vespertino", start: "14:00", end: "22:00" },
  { name: "Nocturno", start: "22:00", end: "06:00" },
] as const;

export const DEPARTMENTS: { name: string; positions: string[]; office: boolean; weight: number }[] = [
  { name: "Operaciones", positions: ["Operador de montacargas", "Auxiliar de operaciones", "Coordinador de operaciones", "Supervisor de patio"], office: false, weight: 30 },
  { name: "Almacén", positions: ["Almacenista", "Auxiliar de almacén", "Inventarios", "Jefe de almacén"], office: false, weight: 22 },
  { name: "Logística", positions: ["Analista de tráfico", "Coordinador de embarques", "Documentador aduanal"], office: true, weight: 10 },
  { name: "Mantenimiento", positions: ["Técnico de mantenimiento", "Electricista", "Mecánico"], office: false, weight: 8 },
  { name: "Seguridad Patrimonial", positions: ["Coordinador de seguridad", "Monitorista CCTV"], office: false, weight: 5 },
  { name: "Calidad", positions: ["Inspector de calidad", "Analista de calidad"], office: true, weight: 5 },
  { name: "Recursos Humanos", positions: ["Generalista de RH", "Reclutador", "Nóminas"], office: true, weight: 5 },
  { name: "Finanzas", positions: ["Contador", "Cuentas por pagar", "Facturación"], office: true, weight: 5 },
  { name: "Sistemas", positions: ["Soporte técnico", "Administrador de redes"], office: true, weight: 3 },
  { name: "Dirección", positions: ["Gerente de sitio", "Asistente de dirección"], office: true, weight: 2 },
];

export const COMPANIES: { name: string; trade: string; type: "CLIENT" | "SUPPLIER" | "CONTRACTOR" | "CARRIER" | "CORPORATE_VISITOR" }[] = [
  { name: "Transportes del Desierto Cachanilla S.A. de C.V.", trade: "Transportes Cachanilla", type: "CARRIER" },
  { name: "Autotransportes Baja Norte S.A. de C.V.", trade: "Baja Norte", type: "CARRIER" },
  { name: "Fletes y Logística Pacífico S.A. de C.V.", trade: "Fletes Pacífico", type: "CARRIER" },
  { name: "Transportes Rumbo Frontera S.A. de C.V.", trade: "Rumbo Frontera", type: "CARRIER" },
  { name: "Carga Express del Noroeste S.A. de C.V.", trade: "Carga Express NO", type: "CARRIER" },
  { name: "Autolíneas Sierra Juárez S.A. de C.V.", trade: "Sierra Juárez", type: "CARRIER" },
  { name: "Transportes Valle Imperial S.A. de C.V.", trade: "Valle Imperial", type: "CARRIER" },
  { name: "Logística Altiplano S.A. de C.V.", trade: "Altiplano", type: "CARRIER" },
  { name: "Fletes del Bajío Central S.A. de C.V.", trade: "Bajío Central", type: "CARRIER" },
  { name: "Transportes Cuautli S.A. de C.V.", trade: "Cuautli", type: "CARRIER" },
  { name: "Autotransportes Río Colorado S.A. de C.V.", trade: "Río Colorado", type: "CARRIER" },
  { name: "Servicios de Carga Mar de Cortés S.A. de C.V.", trade: "Mar de Cortés", type: "CARRIER" },
  { name: "Transportes Puerta Norte S.A. de C.V.", trade: "Puerta Norte", type: "CARRIER" },
  { name: "Arrastres y Contenedores del Puerto S.A. de C.V.", trade: "Contenedores del Puerto", type: "CARRIER" },
  { name: "Carga Segura Metropolitana S.A. de C.V.", trade: "Carga Segura Metro", type: "CARRIER" },
  { name: "Empaques y Tarimas del Norte S.A. de C.V.", trade: "Tarimas del Norte", type: "SUPPLIER" },
  { name: "Suministros Industriales Calafia S.A. de C.V.", trade: "Suministros Calafia", type: "SUPPLIER" },
  { name: "Papelería y Oficina Integral S.A. de C.V.", trade: "Oficina Integral", type: "SUPPLIER" },
  { name: "Combustibles y Lubricantes del Valle S.A. de C.V.", trade: "Lubricantes del Valle", type: "SUPPLIER" },
  { name: "Comedor Industrial Sabor Norteño S.A. de C.V.", trade: "Sabor Norteño", type: "SUPPLIER" },
  { name: "Agua Purificada Manantial S.A. de C.V.", trade: "Manantial", type: "SUPPLIER" },
  { name: "Refacciones Montacargas Pro S.A. de C.V.", trade: "Montacargas Pro", type: "SUPPLIER" },
  { name: "Equipo de Protección Personal Seguro S.A. de C.V.", trade: "EPP Seguro", type: "SUPPLIER" },
  { name: "Mantenimiento Electromecánico Integral S.A. de C.V.", trade: "MEI", type: "CONTRACTOR" },
  { name: "Limpieza Industrial Brillo S.A. de C.V.", trade: "Brillo", type: "CONTRACTOR" },
  { name: "Construcciones y Obra Civil Peninsular S.A. de C.V.", trade: "Obra Civil Peninsular", type: "CONTRACTOR" },
  { name: "Control de Plagas Ecosano S.A. de C.V.", trade: "Ecosano", type: "CONTRACTOR" },
  { name: "Sistemas Contra Incendio Vulcano S.A. de C.V.", trade: "Vulcano", type: "CONTRACTOR" },
  { name: "Refrigeración Industrial Polar S.A. de C.V.", trade: "Polar", type: "CONTRACTOR" },
  { name: "Jardinería y Áreas Verdes Oasis S.A. de C.V.", trade: "Oasis", type: "CONTRACTOR" },
  { name: "Redes y Telecomunicaciones Enlace S.A. de C.V.", trade: "Enlace", type: "CONTRACTOR" },
  { name: "Manufacturas Electrónicas del Pacífico S.A. de C.V.", trade: "MEP", type: "CLIENT" },
  { name: "Agroexportadora Valle de Mexicali S.A. de C.V.", trade: "Agroexport Valle", type: "CLIENT" },
  { name: "Dispositivos Médicos Frontera S.A. de C.V.", trade: "DM Frontera", type: "CLIENT" },
  { name: "Autopartes Integradas del Centro S.A. de C.V.", trade: "Autopartes Centro", type: "CLIENT" },
  { name: "Bebidas y Alimentos del Golfo S.A. de C.V.", trade: "Alimentos del Golfo", type: "CLIENT" },
  { name: "Comercializadora Aeroespacial Baja S.A. de C.V.", trade: "Aero Baja", type: "CLIENT" },
  { name: "Electrodomésticos Hogar Norte S.A. de C.V.", trade: "Hogar Norte", type: "CLIENT" },
  { name: "Consultoría en Comercio Exterior Global S.C.", trade: "CCE Global", type: "CORPORATE_VISITOR" },
  { name: "Auditores Asociados en Seguridad S.C.", trade: "Auditores Asociados", type: "CORPORATE_VISITOR" },
  { name: "Aseguradora Patrimonial Confianza S.A.", trade: "Confianza Seguros", type: "CORPORATE_VISITOR" },
  { name: "Agencia Aduanal Línea Internacional S.C.", trade: "AA Línea Internacional", type: "CORPORATE_VISITOR" },
  { name: "Certificadora de Procesos Calidad Total S.C.", trade: "Calidad Total", type: "CORPORATE_VISITOR" },
];

export const CAR_MAKES: [string, string[]][] = [
  ["Nissan", ["Versa", "Sentra", "March", "NP300", "Kicks"]],
  ["Chevrolet", ["Aveo", "Silverado", "Onix", "Tornado", "Captiva"]],
  ["Volkswagen", ["Jetta", "Vento", "Virtus", "Taos"]],
  ["Toyota", ["Corolla", "Hilux", "Tacoma", "RAV4", "Yaris"]],
  ["Ford", ["Ranger", "Lobo", "Escape", "Territory"]],
  ["Honda", ["Civic", "City", "CR-V", "HR-V"]],
  ["Kia", ["Rio", "Forte", "Sportage", "Seltos"]],
  ["Mazda", ["Mazda 3", "CX-5", "CX-30"]],
  ["Dodge", ["Attitude", "Ram 700", "Durango"]],
  ["Hyundai", ["Grand i10", "Accent", "Tucson"]],
];
export const TRUCK_MAKES: [string, string[]][] = [
  ["Kenworth", ["T680", "T880", "W900"]],
  ["Freightliner", ["Cascadia", "M2 106"]],
  ["International", ["LT", "RH", "HV"]],
  ["Volvo", ["VNL 760", "VNL 860"]],
  ["Peterbilt", ["579", "389"]],
];
export const COLORS = ["Blanco", "Gris", "Plata", "Negro", "Rojo", "Azul", "Arena", "Verde", "Vino"];
export const PLATE_STATES = ["Baja California", "Baja California", "Baja California", "Sonora", "Estado de México", "Ciudad de México", "Jalisco", "Nuevo León", "Sinaloa", "Federal (SCT)"];
export const CONTAINER_OWNERS = ["MSC", "MAE", "CMA", "HLX", "ONE", "EGL", "COS", "YML"];

export const VISIT_REASONS = [
  "Junta de trabajo",
  "Entrevista de trabajo",
  "Auditoría",
  "Servicio técnico",
  "Entrega de documentos",
  "Recolección / entrega de material",
  "Capacitación",
  "Visita comercial",
  "Mantenimiento programado",
  "Inspección de autoridad",
];

export const ID_TYPES = [
  ["INE", "INE"],
  ["PASAPORTE", "Pasaporte"],
  ["LICENCIA", "Licencia de conducir"],
  ["LIC_FEDERAL", "Licencia federal"],
  ["GAFETE", "Gafete corporativo"],
  ["CEDULA", "Cédula profesional"],
  ["OTRO", "Otro"],
] as const;

export const DECLARED_ITEMS = [
  "Laptop Dell Latitude",
  "Laptop HP EliteBook",
  "Laptop Lenovo ThinkPad",
  "Taladro inalámbrico",
  "Multímetro Fluke",
  "Caja de herramientas",
  "Cámara fotográfica",
  "Tablet Samsung",
  "Pulidora angular",
];

export const INSPECTION_POINTS = 17;
