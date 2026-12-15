# Modelo de datos (ERD)

Fuente de verdad: `prisma/schema.prisma`. Este documento resume entidades y relaciones;
por legibilidad el diagrama se divide en 4 bloques. Todas las fechas son `timestamptz` (UTC).

## 1. Organización, sitios y RBAC

```mermaid
erDiagram
    Organization ||--o{ Site : tiene
    Site ||--o{ Zone : "zonas internas"
    Site ||--o{ Dock : "andenes"
    Zone |o--o{ Dock : contiene
    Site ||--o{ Checkpoint : "casetas"
    Checkpoint ||--o{ Device : "dispositivos"
    Site ||--o{ Shift : "turnos"
    Role ||--o{ RolePermission : ""
    Permission ||--o{ RolePermission : ""
    Role ||--o{ User : ""
    User ||--o{ UserSite : "alcance por sitio"
    Site ||--o{ UserSite : ""
    User ||--o{ UserCheckpoint : "casetas asignadas"
    Checkpoint ||--o{ UserCheckpoint : ""
    User |o--o| Employee : "anfitrión"

    Site {
        string id PK
        string code UK
        string name
        string timezone "IANA"
        json operatingHours
    }
    Zone {
        string id PK
        string siteId FK
        enum type "PATIO|DOCKS|OFFICES|WAREHOUSE|WORKSHOP|RESTRICTED|OTHER"
    }
    Checkpoint {
        string id PK
        string siteId FK
        string code
        enum direction "ENTRY|EXIT|MIXED"
        enum modality "PEDESTRIAN|LIGHT_VEHICLE|HEAVY_CARGO|MIXED"
    }
    Device {
        string id PK
        enum type "TABLET|CAMERA|QR_READER"
        string identifier UK
    }
    User {
        string id PK
        string email UK
        string username UK
        string passwordHash "argon2id"
        string roleId FK
        bool totpEnabled
        int failedLoginCount
        datetime lockedUntil
    }
    Role {
        string key UK "SUPERADMIN|SECURITY_MANAGER|SHIFT_SUPERVISOR|GUARD|HOST|AUDITOR"
        int idleTimeoutMinutes
    }
    Permission {
        string key UK "access.entry.create ..."
        string group
    }
```

## 2. Catálogos

```mermaid
erDiagram
    Company ||--o{ Document : "documentos con vigencia"
    Person ||--o{ Document : ""
    Company ||--o{ Person : "empleados externos"
    Person ||--o| DriverProfile : "licencia federal"
    IdentificationType ||--o{ Person : ""
    Site ||--o{ Employee : ""
    AccessLevel ||--o{ Employee : ""
    AccessLevel ||--o{ Badge : ""
    Site ||--o{ Badge : "inventario"
    Company ||--o{ Vehicle : ""
    Person ||--o{ Vehicle : "propietario"
    Employee ||--o{ Vehicle : "propietario / responsable"
    Company ||--o{ Trailer : ""
    RestrictedEntry }o--o| Person : ""
    RestrictedEntry }o--o| Vehicle : ""
    RestrictedEntry }o--o| Company : ""
    RestrictedEntry }o--o| Site : "null = global"
    OverstayRule }o--o| Site : ""

    Company {
        string rfc UK
        enum type "CLIENT|SUPPLIER|CONTRACTOR|CARRIER|CORPORATE_VISITOR"
        enum status
    }
    Document {
        enum type "CONTRACT|INSURANCE_POLICY|REPSE|IMSS|SUA|DC3|FEDERAL_LICENSE"
        datetime expiresAt
    }
    Employee {
        string employeeNumber UK
        string badgeCode UK "QR gafete permanente"
        enum status "ACTIVE|TERMINATED"
    }
    Person {
        enum type "VISITOR|CONTRACTOR|SUPPLIER|DRIVER"
        string idNumber "UK con idTypeId"
        datetime accessValidUntil
    }
    DriverProfile {
        string licenseNumber UK
        datetime licenseExpiresAt
    }
    Vehicle {
        enum category "EMPLOYEE|VISITOR|SUPPLIER|CONTRACTOR|COMPANY_UTILITY|COMPANY_PICKUP|TRACTOR"
        string plate
        string economicNumber
    }
    Trailer {
        string economicNumber
        enum type "DRY_VAN|REEFER|FLATBED|CONTAINER_20|40|53"
        enum yardStatus "IN_YARD|DEPARTED"
    }
    AccessLevel {
        string badgeColor
        enum_array allowedZoneTypes
        bool requiresEscort
    }
    Badge {
        string folio "UK con siteId"
        enum status "AVAILABLE|ASSIGNED|LOST|DAMAGED"
    }
    RestrictedEntry {
        enum targetType "PERSON|VEHICLE|COMPANY"
        enum level "BLOCK|REQUIRES_SUPERVISOR"
        datetime validUntil
    }
```

Catálogos simples sin relaciones relevantes: `IdentificationType`, `VisitReason`,
`MovementType` (LOAD, UNLOAD, EMPTY, TRAILER_SWAP, YARD_MOVE), `OperationType`
(EXPORT, DOMESTIC, IMPORT, TRANSIT), `SystemSetting`.

## 3. Registros de acceso

```mermaid
erDiagram
    Site ||--o{ AccessRecord : ""
    Employee |o--o{ AccessRecord : "empleado"
    Person |o--o{ AccessRecord : "externo"
    Employee |o--o{ AccessRecord : "anfitrión"
    Badge |o--o{ AccessRecord : "gafete"
    Visit |o--o{ AccessRecord : "pre-registro"
    AccessRecord ||--o{ DeclaredItem : "pertenencias"
    VehicleAccess |o--o{ AccessRecord : "ocupantes"
    CargoAccess |o--o{ AccessRecord : "chofer y acompañantes"
    Checkpoint ||--o{ AccessRecord : "caseta entrada / salida"
    User ||--o{ AccessRecord : "guardia entrada / salida"

    Site ||--o{ VehicleAccess : "vehículos ligeros"
    Vehicle |o--o{ VehicleAccess : ""
    Vehicle ||--o{ UtilityTrip : "salidas de utilitarios"

    Site ||--o{ CargoAccess : "carga"
    Person |o--o{ CargoAccess : "chofer"
    Vehicle |o--o{ CargoAccess : "tracto"
    Trailer |o--o{ CargoAccess : "remolque entrada / salida"
    Shipment |o--o{ CargoAccess : "embarque"
    Dock |o--o{ CargoAccess : "andén"
    CargoAccess ||--o{ Seal : "sellos ENTRY|LOADING|EXIT"
    CargoAccess ||--o{ Inspection : "17 puntos"
    Inspection ||--|{ InspectionItem : "puntos 1..17"
    Trailer ||--o{ YardStay : "estancia en patio"
    CargoAccess |o--o{ YardStay : "llegada / salida"

    AccessRecord {
        string clientId UK "idempotencia offline (entrada)"
        string exitClientId UK "idempotencia offline (salida)"
        datetime entrySyncedAt "capturada sin conexión"
        datetime exitSyncedAt
        enum personType
        string fullNameSnapshot
        enum status "OPEN|CLOSED|DENIED|EXIT_BLOCKED"
        datetime entryAt
        datetime exitAt
        bool badgeReturned
    }
    VehicleAccess {
        string clientId UK
        string plate
        enum category
        int occupantCount
        json checklist
    }
    UtilityTrip {
        string clientId UK
        int odometerOut
        int odometerIn
        int fuelOut
        int fuelIn
        datetime expectedReturnAt
    }
    CargoAccess {
        string clientId UK
        string tractorPlate
        string tractorEconomic
        string containerNumber
        string shipmentCode
        bool loadedOnEntry
        bool loadedOnExit
        datetime dockArrivalAt
        datetime dockReleasedAt
    }
    Seal {
        enum phase "ENTRY|LOADING|EXIT"
        string number
        enum type
        bool matches
    }
    Shipment {
        string code "UK con siteId"
        string_array documentedSeals
    }
    YardStay {
        bool loaded
        enum status "IN_YARD|DEPARTED"
        datetime arrivedAt
        datetime departedAt
    }
```

## 4. Operación, alertas, auditoría

```mermaid
erDiagram
    Site ||--o{ Alert : ""
    AccessRecord |o--o{ Alert : ""
    VehicleAccess |o--o{ Alert : ""
    CargoAccess |o--o{ Alert : ""
    User |o--o{ Alert : "atendió / resolvió"
    Site ||--o{ ExceptionAuthorization : ""
    User ||--o{ ExceptionAuthorization : "solicita / autoriza"
    User ||--o{ RecordAmendment : "solicita / revisa"
    Checkpoint ||--o{ ShiftHandover : "entrega de turno"
    Checkpoint ||--o{ ShiftLogEntry : "novedades"
    Site ||--o{ MusterEvent : "evacuación"
    MusterEvent ||--o{ MusterCheck : "pase de lista"
    AccessRecord ||--o{ MusterCheck : ""
    User ||--o{ AuditLog : ""
    User ||--o{ Notification : ""
    User ||--o{ ScheduledReport : ""

    ScheduledReport {
        enum frequency "DAILY|WEEKLY|MONTHLY"
        string format "xlsx|pdf"
        json filters "solo filtros base (D-047)"
        string[] recipients
        int hour "hora local 0-23"
        string timezone
        datetime nextRunAt
        string lastStatus "OK|ERROR"
        datetime deletedAt
    }
    Alert {
        enum type
        enum severity "CRITICAL|HIGH|MEDIUM|LOW"
        enum status "OPEN|ACKNOWLEDGED|RESOLVED"
        string resolution
        datetime notifiedAt "aviso enviado (D-038)"
    }
    ExceptionAuthorization {
        enum type "RESTRICTED_OVERRIDE|SEAL_RELEASE|..."
        string entityType
        string entityId
        string justification
    }
    RecordAmendment {
        string entityType "AccessRecord"
        string entityId
        json changes "campo → from/to"
        string justification
        enum status "PENDING|APPROVED|REJECTED"
        datetime reviewedAt
    }
    AuditLog {
        bigint id PK
        string action
        json before
        json after
        string ip
        string prevHash
        string hash "cadena SHA-256"
    }
    Evidence {
        enum kind
        string entityType
        string entityId
        string objectKey UK
        string sha256
        datetime purgedAt
    }
```

`Evidence` es polimórfica (`entityType` + `entityId`): fotos de persona, identificación,
firma, sellos, puntos de inspección, novedades y documentos.

Registros abiertos únicos (índices parciales hechos a mano, ver D-021, D-028 y D-029): un
registro abierto por empleado y por persona; un viaje abierto por utilitario; un remolque y
un tracto (transportista + económico) por unidad de carga abierta. `CargoAccess.blockedReason`
guarda el motivo visible de una salida bloqueada (los sellos esperados quedan en la alerta). `CargoAccess.releaseAuthorizationId` apunta a la
`ExceptionAuthorization` de una liberación remota pendiente de registrarse en caseta (D-037).

Fase 4: `MusterEvent`/`MusterCheck` (evacuación con pase de lista, D-039), `ShiftLogEntry`
(novedades con fotos `LOG_PHOTO`) y `ShiftHandover` (resumen congelado en `summary`, firmas
`SIGNATURE` de quien entrega y quien recibe, D-040).

Fase 6:
- `AccessRecord.exitClientId` (único) hace idempotente la salida sincronizada desde la cola sin
  conexión; `entrySyncedAt`/`exitSyncedAt` marcan que el movimiento se capturó sin conexión
  (`entryAt`/`exitAt` guardan la hora real de captura) — D-048.
- `RecordAmendment` se usa para enmiendas de registros cerrados (`entityType = "AccessRecord"`,
  `changes` = `{campo: {from, to}}`), con solicitante y revisor distintos — D-051.
- `Evidence.purgedAt`: archivo borrado por la retención (D-049); la fila se conserva.
  `Person.anonymizedAt` y los `*Snapshot` de `AccessRecord` se reemplazan al anonimizar (D-050).
