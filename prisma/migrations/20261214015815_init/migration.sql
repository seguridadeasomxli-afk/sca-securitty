-- CreateEnum
CREATE TYPE "ZoneType" AS ENUM ('PATIO', 'DOCKS', 'OFFICES', 'WAREHOUSE', 'WORKSHOP', 'RESTRICTED', 'OTHER');

-- CreateEnum
CREATE TYPE "CheckpointDirection" AS ENUM ('ENTRY', 'EXIT', 'MIXED');

-- CreateEnum
CREATE TYPE "CheckpointModality" AS ENUM ('PEDESTRIAN', 'LIGHT_VEHICLE', 'HEAVY_CARGO', 'MIXED');

-- CreateEnum
CREATE TYPE "DeviceType" AS ENUM ('TABLET', 'CAMERA', 'QR_READER', 'OTHER');

-- CreateEnum
CREATE TYPE "CompanyType" AS ENUM ('CLIENT', 'SUPPLIER', 'CONTRACTOR', 'CARRIER', 'CORPORATE_VISITOR');

-- CreateEnum
CREATE TYPE "CompanyStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'INACTIVE');

-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('CONTRACT', 'INSURANCE_POLICY', 'REPSE', 'IMSS', 'SUA', 'DC3', 'IMSS_REGISTRATION', 'FEDERAL_LICENSE', 'OTHER');

-- CreateEnum
CREATE TYPE "EmployeeStatus" AS ENUM ('ACTIVE', 'TERMINATED');

-- CreateEnum
CREATE TYPE "PersonType" AS ENUM ('EMPLOYEE', 'VISITOR', 'CONTRACTOR', 'SUPPLIER', 'DRIVER');

-- CreateEnum
CREATE TYPE "VehicleCategory" AS ENUM ('EMPLOYEE', 'VISITOR', 'SUPPLIER', 'CONTRACTOR', 'COMPANY_UTILITY', 'COMPANY_PICKUP', 'TRACTOR');

-- CreateEnum
CREATE TYPE "TrailerType" AS ENUM ('DRY_VAN', 'REEFER', 'FLATBED', 'CONTAINER_20', 'CONTAINER_40', 'CONTAINER_53');

-- CreateEnum
CREATE TYPE "BadgeType" AS ENUM ('VISITOR', 'CONTRACTOR', 'SUPPLIER', 'TEMPORARY');

-- CreateEnum
CREATE TYPE "BadgeStatus" AS ENUM ('AVAILABLE', 'ASSIGNED', 'LOST', 'DAMAGED');

-- CreateEnum
CREATE TYPE "RestrictedTarget" AS ENUM ('PERSON', 'VEHICLE', 'COMPANY');

-- CreateEnum
CREATE TYPE "RestrictionLevel" AS ENUM ('BLOCK', 'REQUIRES_SUPERVISOR');

-- CreateEnum
CREATE TYPE "AccessStatus" AS ENUM ('OPEN', 'CLOSED', 'DENIED', 'EXIT_BLOCKED');

-- CreateEnum
CREATE TYPE "VisitStatus" AS ENUM ('SCHEDULED', 'ARRIVED', 'COMPLETED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "SealPhase" AS ENUM ('ENTRY', 'LOADING', 'EXIT');

-- CreateEnum
CREATE TYPE "SealType" AS ENUM ('BOLT', 'CABLE', 'PLASTIC', 'ELECTRONIC', 'OTHER');

-- CreateEnum
CREATE TYPE "InspectionPhase" AS ENUM ('ENTRY', 'EXIT');

-- CreateEnum
CREATE TYPE "InspectionResult" AS ENUM ('APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "YardStatus" AS ENUM ('IN_YARD', 'DEPARTED');

-- CreateEnum
CREATE TYPE "AlertType" AS ENUM ('RESTRICTED_MATCH', 'SEAL_MISMATCH', 'EXIT_WITHOUT_ENTRY', 'DUPLICATE_ENTRY', 'OVERSTAY', 'BADGE_NOT_RETURNED', 'EXPIRED_DOCUMENT', 'INSPECTION_REJECTED', 'VISITOR_NO_HOST', 'UTILITY_OVERDUE', 'OFF_HOURS_ENTRY');

-- CreateEnum
CREATE TYPE "AlertSeverity" AS ENUM ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "AuthorizationType" AS ENUM ('RESTRICTED_OVERRIDE', 'SEAL_RELEASE', 'EXPIRED_DOCUMENT_OVERRIDE', 'OFF_HOURS_OVERRIDE', 'RECORD_AMENDMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "AmendmentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "EvidenceKind" AS ENUM ('PERSON_PHOTO', 'ID_PHOTO', 'SIGNATURE', 'VEHICLE_PHOTO', 'SEAL_PHOTO', 'INSPECTION_PHOTO', 'LOG_PHOTO', 'DOCUMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "ReportFrequency" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "MusterCheckStatus" AS ENUM ('PENDING', 'PRESENT', 'MISSING');

-- CreateTable
CREATE TABLE "organizations" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sites" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "address" TEXT,
    "operatingHours" JSONB,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "sites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "zones" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "ZoneType" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "docks" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "zoneId" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "docks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checkpoints" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "direction" "CheckpointDirection" NOT NULL,
    "modality" "CheckpointModality" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "checkpoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "devices" (
    "id" TEXT NOT NULL,
    "checkpointId" TEXT NOT NULL,
    "type" "DeviceType" NOT NULL,
    "name" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastSeenAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shifts" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "system" BOOLEAN NOT NULL DEFAULT false,
    "idleTimeoutMinutes" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "group" TEXT NOT NULL,
    "description" TEXT NOT NULL,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "roleId" TEXT NOT NULL,
    "permissionId" TEXT NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("roleId","permissionId")
);

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "employeeId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "totpSecret" TEXT,
    "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
    "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ(3),
    "lastLoginAt" TIMESTAMPTZ(3),
    "passwordChangedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_sites" (
    "userId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,

    CONSTRAINT "user_sites_pkey" PRIMARY KEY ("userId","siteId")
);

-- CreateTable
CREATE TABLE "user_checkpoints" (
    "userId" TEXT NOT NULL,
    "checkpointId" TEXT NOT NULL,

    CONSTRAINT "user_checkpoints_pkey" PRIMARY KEY ("userId","checkpointId")
);

-- CreateTable
CREATE TABLE "companies" (
    "id" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "tradeName" TEXT,
    "rfc" TEXT NOT NULL,
    "type" "CompanyType" NOT NULL,
    "status" "CompanyStatus" NOT NULL DEFAULT 'ACTIVE',
    "phone" TEXT,
    "email" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" TEXT NOT NULL,
    "companyId" TEXT,
    "personId" TEXT,
    "type" "DocumentType" NOT NULL,
    "number" TEXT,
    "issuedAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identification_types" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "identification_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_levels" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "badgeColor" TEXT NOT NULL,
    "allowedZoneTypes" "ZoneType"[],
    "requiresEscort" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "access_levels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" TEXT NOT NULL,
    "employeeNumber" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "position" TEXT,
    "department" TEXT,
    "siteId" TEXT NOT NULL,
    "badgeCode" TEXT NOT NULL,
    "accessLevelId" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "status" "EmployeeStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "persons" (
    "id" TEXT NOT NULL,
    "type" "PersonType" NOT NULL,
    "fullName" TEXT NOT NULL,
    "companyId" TEXT,
    "idTypeId" TEXT,
    "idNumber" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "accessValidFrom" TIMESTAMPTZ(3),
    "accessValidUntil" TIMESTAMPTZ(3),
    "notes" TEXT,
    "anonymizedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "persons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "driver_profiles" (
    "personId" TEXT NOT NULL,
    "licenseNumber" TEXT NOT NULL,
    "licenseType" TEXT NOT NULL,
    "licenseExpiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "driver_profiles_pkey" PRIMARY KEY ("personId")
);

-- CreateTable
CREATE TABLE "vehicles" (
    "id" TEXT NOT NULL,
    "category" "VehicleCategory" NOT NULL,
    "plate" TEXT NOT NULL,
    "plateState" TEXT,
    "economicNumber" TEXT,
    "make" TEXT,
    "model" TEXT,
    "year" INTEGER,
    "color" TEXT,
    "vehicleType" TEXT,
    "companyId" TEXT,
    "ownerPersonId" TEXT,
    "ownerEmployeeId" TEXT,
    "assignedArea" TEXT,
    "responsibleEmployeeId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trailers" (
    "id" TEXT NOT NULL,
    "economicNumber" TEXT NOT NULL,
    "plate" TEXT,
    "plateState" TEXT,
    "type" "TrailerType" NOT NULL,
    "containerNumber" TEXT,
    "companyId" TEXT,
    "yardStatus" "YardStatus" NOT NULL DEFAULT 'DEPARTED',
    "currentSiteId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "trailers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "badges" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "folio" TEXT NOT NULL,
    "type" "BadgeType" NOT NULL,
    "accessLevelId" TEXT NOT NULL,
    "status" "BadgeStatus" NOT NULL DEFAULT 'AVAILABLE',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "badges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visit_reasons" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "visit_reasons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "movement_types" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "movement_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operation_types" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "operation_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "restricted_entries" (
    "id" TEXT NOT NULL,
    "targetType" "RestrictedTarget" NOT NULL,
    "siteId" TEXT,
    "personId" TEXT,
    "vehicleId" TEXT,
    "companyId" TEXT,
    "fullName" TEXT,
    "idNumber" TEXT,
    "plate" TEXT,
    "rfc" TEXT,
    "reason" TEXT NOT NULL,
    "level" "RestrictionLevel" NOT NULL,
    "validFrom" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMPTZ(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "restricted_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "overstay_rules" (
    "id" TEXT NOT NULL,
    "siteId" TEXT,
    "personType" "PersonType",
    "vehicleCategory" "VehicleCategory",
    "warnMinutes" INTEGER NOT NULL,
    "limitMinutes" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "overstay_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visits" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "hostEmployeeId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "personId" TEXT,
    "visitorName" TEXT NOT NULL,
    "visitorEmail" TEXT,
    "visitorCompanyName" TEXT,
    "companyId" TEXT,
    "reasonId" TEXT,
    "scheduledStart" TIMESTAMPTZ(3) NOT NULL,
    "scheduledEnd" TIMESTAMPTZ(3) NOT NULL,
    "qrToken" TEXT NOT NULL,
    "status" "VisitStatus" NOT NULL DEFAULT 'SCHEDULED',
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_records" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "personType" "PersonType" NOT NULL,
    "employeeId" TEXT,
    "personId" TEXT,
    "fullNameSnapshot" TEXT NOT NULL,
    "companyId" TEXT,
    "companySnapshot" TEXT,
    "idTypeId" TEXT,
    "idNumber" TEXT,
    "hostEmployeeId" TEXT,
    "hostConfirmedAt" TIMESTAMPTZ(3),
    "reasonId" TEXT,
    "reasonText" TEXT,
    "authorizedBy" TEXT,
    "badgeId" TEXT,
    "badgeReturned" BOOLEAN,
    "accessLevelId" TEXT,
    "visitId" TEXT,
    "vehicleAccessId" TEXT,
    "status" "AccessStatus" NOT NULL DEFAULT 'OPEN',
    "entryAt" TIMESTAMPTZ(3) NOT NULL,
    "exitAt" TIMESTAMPTZ(3),
    "entryCheckpointId" TEXT NOT NULL,
    "exitCheckpointId" TEXT,
    "entryUserId" TEXT NOT NULL,
    "exitUserId" TEXT,
    "privacyAcceptedAt" TIMESTAMPTZ(3),
    "notes" TEXT,
    "exitNotes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "access_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "declared_items" (
    "id" TEXT NOT NULL,
    "accessRecordId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "serialNumber" TEXT,
    "verifiedAtExit" BOOLEAN,

    CONSTRAINT "declared_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_access" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "vehicleId" TEXT,
    "category" "VehicleCategory" NOT NULL,
    "plate" TEXT NOT NULL,
    "plateState" TEXT,
    "make" TEXT,
    "model" TEXT,
    "color" TEXT,
    "vehicleType" TEXT,
    "driverName" TEXT NOT NULL,
    "occupantCount" INTEGER NOT NULL DEFAULT 1,
    "occupantNames" TEXT[],
    "checklist" JSONB,
    "parkingSpot" TEXT,
    "status" "AccessStatus" NOT NULL DEFAULT 'OPEN',
    "entryAt" TIMESTAMPTZ(3) NOT NULL,
    "exitAt" TIMESTAMPTZ(3),
    "entryCheckpointId" TEXT NOT NULL,
    "exitCheckpointId" TEXT,
    "entryUserId" TEXT NOT NULL,
    "exitUserId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "vehicle_access_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "utility_trips" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "responsibleEmployeeId" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "authorizedBy" TEXT NOT NULL,
    "expectedReturnAt" TIMESTAMPTZ(3),
    "departedAt" TIMESTAMPTZ(3) NOT NULL,
    "returnedAt" TIMESTAMPTZ(3),
    "odometerOut" INTEGER NOT NULL,
    "odometerIn" INTEGER,
    "fuelOut" INTEGER NOT NULL,
    "fuelIn" INTEGER,
    "checklistOut" JSONB,
    "checklistIn" JSONB,
    "status" "AccessStatus" NOT NULL DEFAULT 'OPEN',
    "departureCheckpointId" TEXT NOT NULL,
    "returnCheckpointId" TEXT,
    "departureUserId" TEXT NOT NULL,
    "returnUserId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "utility_trips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipments" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "customerRef" TEXT,
    "bolNumber" TEXT,
    "operationTypeId" TEXT,
    "documentedSeals" TEXT[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shipments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cargo_access" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "driverPersonId" TEXT,
    "driverName" TEXT NOT NULL,
    "licenseNumber" TEXT NOT NULL,
    "licenseExpiresAt" TIMESTAMPTZ(3),
    "carrierCompanyId" TEXT,
    "carrierSnapshot" TEXT NOT NULL,
    "tractorVehicleId" TEXT,
    "tractorPlate" TEXT NOT NULL,
    "tractorEconomic" TEXT,
    "entryTrailerId" TEXT,
    "entryTrailerPlate" TEXT,
    "entryTrailerEconomic" TEXT,
    "exitTrailerId" TEXT,
    "exitTrailerPlate" TEXT,
    "exitTrailerEconomic" TEXT,
    "containerNumber" TEXT,
    "movementTypeId" TEXT NOT NULL,
    "operationTypeId" TEXT NOT NULL,
    "shipmentId" TEXT,
    "shipmentCode" TEXT,
    "customerRef" TEXT,
    "bolNumber" TEXT,
    "loadedOnEntry" BOOLEAN NOT NULL,
    "loadedOnExit" BOOLEAN,
    "dockId" TEXT,
    "dockArrivalAt" TIMESTAMPTZ(3),
    "dockReleasedAt" TIMESTAMPTZ(3),
    "companions" JSONB NOT NULL DEFAULT '[]',
    "status" "AccessStatus" NOT NULL DEFAULT 'OPEN',
    "entryAt" TIMESTAMPTZ(3) NOT NULL,
    "exitAt" TIMESTAMPTZ(3),
    "entryCheckpointId" TEXT NOT NULL,
    "exitCheckpointId" TEXT,
    "entryUserId" TEXT NOT NULL,
    "exitUserId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "cargo_access_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seals" (
    "id" TEXT NOT NULL,
    "cargoAccessId" TEXT NOT NULL,
    "phase" "SealPhase" NOT NULL,
    "number" TEXT NOT NULL,
    "type" "SealType" NOT NULL,
    "position" TEXT,
    "matches" BOOLEAN,
    "recordedById" TEXT NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspections" (
    "id" TEXT NOT NULL,
    "cargoAccessId" TEXT NOT NULL,
    "phase" "InspectionPhase" NOT NULL,
    "result" "InspectionResult" NOT NULL,
    "performedById" TEXT NOT NULL,
    "performedAt" TIMESTAMPTZ(3) NOT NULL,
    "notes" TEXT,

    CONSTRAINT "inspections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_items" (
    "id" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "point" INTEGER NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "notes" TEXT,

    CONSTRAINT "inspection_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "yard_stays" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "trailerId" TEXT NOT NULL,
    "loaded" BOOLEAN NOT NULL,
    "operationTypeId" TEXT,
    "location" TEXT,
    "status" "YardStatus" NOT NULL DEFAULT 'IN_YARD',
    "arrivedAt" TIMESTAMPTZ(3) NOT NULL,
    "departedAt" TIMESTAMPTZ(3),
    "arrivalCargoAccessId" TEXT,
    "departureCargoAccessId" TEXT,

    CONSTRAINT "yard_stays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alerts" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "checkpointId" TEXT,
    "type" "AlertType" NOT NULL,
    "severity" "AlertSeverity" NOT NULL,
    "title" TEXT NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "accessRecordId" TEXT,
    "vehicleAccessId" TEXT,
    "cargoAccessId" TEXT,
    "status" "AlertStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" TIMESTAMPTZ(3),
    "acknowledgedById" TEXT,
    "resolvedAt" TIMESTAMPTZ(3),
    "resolvedById" TEXT,
    "resolution" TEXT,

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exception_authorizations" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "type" "AuthorizationType" NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "justification" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "grantedById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exception_authorizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "record_amendments" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "changes" JSONB NOT NULL,
    "justification" TEXT NOT NULL,
    "status" "AmendmentStatus" NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "record_amendments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_handovers" (
    "id" TEXT NOT NULL,
    "checkpointId" TEXT NOT NULL,
    "shiftId" TEXT,
    "outgoingUserId" TEXT NOT NULL,
    "incomingUserId" TEXT,
    "summary" JSONB NOT NULL,
    "notes" TEXT,
    "outgoingSignedAt" TIMESTAMPTZ(3) NOT NULL,
    "incomingSignedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shift_handovers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_log_entries" (
    "id" TEXT NOT NULL,
    "checkpointId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shift_log_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "muster_events" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "startedById" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(3),
    "notes" TEXT,

    CONSTRAINT "muster_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "muster_checks" (
    "id" TEXT NOT NULL,
    "musterId" TEXT NOT NULL,
    "accessRecordId" TEXT NOT NULL,
    "status" "MusterCheckStatus" NOT NULL DEFAULT 'PENDING',
    "checkedAt" TIMESTAMPTZ(3),
    "checkedById" TEXT,

    CONSTRAINT "muster_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evidences" (
    "id" TEXT NOT NULL,
    "kind" "EvidenceKind" NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "purgedAt" TIMESTAMPTZ(3),

    CONSTRAINT "evidences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "link" TEXT,
    "readAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "before" JSONB,
    "after" JSONB,
    "ip" TEXT,
    "userAgent" TEXT,
    "deviceId" TEXT,
    "prevHash" TEXT,
    "hash" TEXT NOT NULL,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scheduled_reports" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "frequency" "ReportFrequency" NOT NULL,
    "format" TEXT NOT NULL,
    "filters" JSONB NOT NULL DEFAULT '{}',
    "recipients" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastRunAt" TIMESTAMPTZ(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "scheduled_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "sites_code_key" ON "sites"("code");

-- CreateIndex
CREATE INDEX "zones_siteId_idx" ON "zones"("siteId");

-- CreateIndex
CREATE UNIQUE INDEX "docks_siteId_code_key" ON "docks"("siteId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "checkpoints_siteId_code_key" ON "checkpoints"("siteId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "devices_identifier_key" ON "devices"("identifier");

-- CreateIndex
CREATE UNIQUE INDEX "shifts_siteId_name_key" ON "shifts"("siteId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "roles_key_key" ON "roles"("key");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "users_employeeId_key" ON "users"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "companies_rfc_key" ON "companies"("rfc");

-- CreateIndex
CREATE INDEX "companies_legalName_idx" ON "companies"("legalName");

-- CreateIndex
CREATE INDEX "documents_expiresAt_idx" ON "documents"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "identification_types_code_key" ON "identification_types"("code");

-- CreateIndex
CREATE UNIQUE INDEX "access_levels_name_key" ON "access_levels"("name");

-- CreateIndex
CREATE UNIQUE INDEX "employees_employeeNumber_key" ON "employees"("employeeNumber");

-- CreateIndex
CREATE UNIQUE INDEX "employees_badgeCode_key" ON "employees"("badgeCode");

-- CreateIndex
CREATE INDEX "employees_siteId_idx" ON "employees"("siteId");

-- CreateIndex
CREATE INDEX "employees_fullName_idx" ON "employees"("fullName");

-- CreateIndex
CREATE INDEX "persons_fullName_idx" ON "persons"("fullName");

-- CreateIndex
CREATE INDEX "persons_type_idx" ON "persons"("type");

-- CreateIndex
CREATE UNIQUE INDEX "persons_idTypeId_idNumber_key" ON "persons"("idTypeId", "idNumber");

-- CreateIndex
CREATE UNIQUE INDEX "driver_profiles_licenseNumber_key" ON "driver_profiles"("licenseNumber");

-- CreateIndex
CREATE INDEX "vehicles_plate_idx" ON "vehicles"("plate");

-- CreateIndex
CREATE INDEX "vehicles_economicNumber_idx" ON "vehicles"("economicNumber");

-- CreateIndex
CREATE INDEX "trailers_plate_idx" ON "trailers"("plate");

-- CreateIndex
CREATE INDEX "trailers_containerNumber_idx" ON "trailers"("containerNumber");

-- CreateIndex
CREATE UNIQUE INDEX "trailers_companyId_economicNumber_key" ON "trailers"("companyId", "economicNumber");

-- CreateIndex
CREATE UNIQUE INDEX "badges_siteId_folio_key" ON "badges"("siteId", "folio");

-- CreateIndex
CREATE UNIQUE INDEX "visit_reasons_name_key" ON "visit_reasons"("name");

-- CreateIndex
CREATE UNIQUE INDEX "movement_types_code_key" ON "movement_types"("code");

-- CreateIndex
CREATE UNIQUE INDEX "operation_types_code_key" ON "operation_types"("code");

-- CreateIndex
CREATE INDEX "restricted_entries_idNumber_idx" ON "restricted_entries"("idNumber");

-- CreateIndex
CREATE INDEX "restricted_entries_plate_idx" ON "restricted_entries"("plate");

-- CreateIndex
CREATE UNIQUE INDEX "visits_qrToken_key" ON "visits"("qrToken");

-- CreateIndex
CREATE INDEX "visits_siteId_scheduledStart_idx" ON "visits"("siteId", "scheduledStart");

-- CreateIndex
CREATE UNIQUE INDEX "access_records_clientId_key" ON "access_records"("clientId");

-- CreateIndex
CREATE INDEX "access_records_siteId_status_idx" ON "access_records"("siteId", "status");

-- CreateIndex
CREATE INDEX "access_records_siteId_entryAt_idx" ON "access_records"("siteId", "entryAt");

-- CreateIndex
CREATE INDEX "access_records_employeeId_status_idx" ON "access_records"("employeeId", "status");

-- CreateIndex
CREATE INDEX "access_records_personId_status_idx" ON "access_records"("personId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_access_clientId_key" ON "vehicle_access"("clientId");

-- CreateIndex
CREATE INDEX "vehicle_access_siteId_status_idx" ON "vehicle_access"("siteId", "status");

-- CreateIndex
CREATE INDEX "vehicle_access_plate_status_idx" ON "vehicle_access"("plate", "status");

-- CreateIndex
CREATE INDEX "vehicle_access_siteId_entryAt_idx" ON "vehicle_access"("siteId", "entryAt");

-- CreateIndex
CREATE UNIQUE INDEX "utility_trips_clientId_key" ON "utility_trips"("clientId");

-- CreateIndex
CREATE INDEX "utility_trips_siteId_status_idx" ON "utility_trips"("siteId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "shipments_siteId_code_key" ON "shipments"("siteId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "cargo_access_clientId_key" ON "cargo_access"("clientId");

-- CreateIndex
CREATE INDEX "cargo_access_siteId_status_idx" ON "cargo_access"("siteId", "status");

-- CreateIndex
CREATE INDEX "cargo_access_tractorPlate_status_idx" ON "cargo_access"("tractorPlate", "status");

-- CreateIndex
CREATE INDEX "cargo_access_siteId_entryAt_idx" ON "cargo_access"("siteId", "entryAt");

-- CreateIndex
CREATE INDEX "seals_cargoAccessId_phase_idx" ON "seals"("cargoAccessId", "phase");

-- CreateIndex
CREATE INDEX "seals_number_idx" ON "seals"("number");

-- CreateIndex
CREATE INDEX "inspections_cargoAccessId_idx" ON "inspections"("cargoAccessId");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_items_inspectionId_point_key" ON "inspection_items"("inspectionId", "point");

-- CreateIndex
CREATE INDEX "yard_stays_siteId_status_idx" ON "yard_stays"("siteId", "status");

-- CreateIndex
CREATE INDEX "yard_stays_trailerId_status_idx" ON "yard_stays"("trailerId", "status");

-- CreateIndex
CREATE INDEX "alerts_siteId_status_idx" ON "alerts"("siteId", "status");

-- CreateIndex
CREATE INDEX "alerts_createdAt_idx" ON "alerts"("createdAt");

-- CreateIndex
CREATE INDEX "exception_authorizations_entityType_entityId_idx" ON "exception_authorizations"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "record_amendments_entityType_entityId_idx" ON "record_amendments"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "shift_handovers_checkpointId_createdAt_idx" ON "shift_handovers"("checkpointId", "createdAt");

-- CreateIndex
CREATE INDEX "shift_log_entries_checkpointId_createdAt_idx" ON "shift_log_entries"("checkpointId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "muster_checks_musterId_accessRecordId_key" ON "muster_checks"("musterId", "accessRecordId");

-- CreateIndex
CREATE UNIQUE INDEX "evidences_objectKey_key" ON "evidences"("objectKey");

-- CreateIndex
CREATE INDEX "evidences_entityType_entityId_idx" ON "evidences"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "evidences_kind_createdAt_idx" ON "evidences"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "notifications_userId_readAt_idx" ON "notifications"("userId", "readAt");

-- CreateIndex
CREATE INDEX "audit_logs_entityType_entityId_idx" ON "audit_logs"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "audit_logs_userId_at_idx" ON "audit_logs"("userId", "at");

-- CreateIndex
CREATE INDEX "audit_logs_at_idx" ON "audit_logs"("at");

-- AddForeignKey
ALTER TABLE "sites" ADD CONSTRAINT "sites_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zones" ADD CONSTRAINT "zones_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "docks" ADD CONSTRAINT "docks_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "docks" ADD CONSTRAINT "docks_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkpoints" ADD CONSTRAINT "checkpoints_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_checkpointId_fkey" FOREIGN KEY ("checkpointId") REFERENCES "checkpoints"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sites" ADD CONSTRAINT "user_sites_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sites" ADD CONSTRAINT "user_sites_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_checkpoints" ADD CONSTRAINT "user_checkpoints_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_checkpoints" ADD CONSTRAINT "user_checkpoints_checkpointId_fkey" FOREIGN KEY ("checkpointId") REFERENCES "checkpoints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_personId_fkey" FOREIGN KEY ("personId") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_accessLevelId_fkey" FOREIGN KEY ("accessLevelId") REFERENCES "access_levels"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "persons" ADD CONSTRAINT "persons_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "persons" ADD CONSTRAINT "persons_idTypeId_fkey" FOREIGN KEY ("idTypeId") REFERENCES "identification_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "driver_profiles" ADD CONSTRAINT "driver_profiles_personId_fkey" FOREIGN KEY ("personId") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_ownerPersonId_fkey" FOREIGN KEY ("ownerPersonId") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_ownerEmployeeId_fkey" FOREIGN KEY ("ownerEmployeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_responsibleEmployeeId_fkey" FOREIGN KEY ("responsibleEmployeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trailers" ADD CONSTRAINT "trailers_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trailers" ADD CONSTRAINT "trailers_currentSiteId_fkey" FOREIGN KEY ("currentSiteId") REFERENCES "sites"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badges" ADD CONSTRAINT "badges_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badges" ADD CONSTRAINT "badges_accessLevelId_fkey" FOREIGN KEY ("accessLevelId") REFERENCES "access_levels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restricted_entries" ADD CONSTRAINT "restricted_entries_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restricted_entries" ADD CONSTRAINT "restricted_entries_personId_fkey" FOREIGN KEY ("personId") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restricted_entries" ADD CONSTRAINT "restricted_entries_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restricted_entries" ADD CONSTRAINT "restricted_entries_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restricted_entries" ADD CONSTRAINT "restricted_entries_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overstay_rules" ADD CONSTRAINT "overstay_rules_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_hostEmployeeId_fkey" FOREIGN KEY ("hostEmployeeId") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_personId_fkey" FOREIGN KEY ("personId") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_reasonId_fkey" FOREIGN KEY ("reasonId") REFERENCES "visit_reasons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_records" ADD CONSTRAINT "access_records_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_records" ADD CONSTRAINT "access_records_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_records" ADD CONSTRAINT "access_records_personId_fkey" FOREIGN KEY ("personId") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_records" ADD CONSTRAINT "access_records_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_records" ADD CONSTRAINT "access_records_idTypeId_fkey" FOREIGN KEY ("idTypeId") REFERENCES "identification_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_records" ADD CONSTRAINT "access_records_hostEmployeeId_fkey" FOREIGN KEY ("hostEmployeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_records" ADD CONSTRAINT "access_records_reasonId_fkey" FOREIGN KEY ("reasonId") REFERENCES "visit_reasons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_records" ADD CONSTRAINT "access_records_badgeId_fkey" FOREIGN KEY ("badgeId") REFERENCES "badges"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_records" ADD CONSTRAINT "access_records_accessLevelId_fkey" FOREIGN KEY ("accessLevelId") REFERENCES "access_levels"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_records" ADD CONSTRAINT "access_records_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_records" ADD CONSTRAINT "access_records_vehicleAccessId_fkey" FOREIGN KEY ("vehicleAccessId") REFERENCES "vehicle_access"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_records" ADD CONSTRAINT "access_records_entryCheckpointId_fkey" FOREIGN KEY ("entryCheckpointId") REFERENCES "checkpoints"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_records" ADD CONSTRAINT "access_records_exitCheckpointId_fkey" FOREIGN KEY ("exitCheckpointId") REFERENCES "checkpoints"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_records" ADD CONSTRAINT "access_records_entryUserId_fkey" FOREIGN KEY ("entryUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_records" ADD CONSTRAINT "access_records_exitUserId_fkey" FOREIGN KEY ("exitUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "declared_items" ADD CONSTRAINT "declared_items_accessRecordId_fkey" FOREIGN KEY ("accessRecordId") REFERENCES "access_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_access" ADD CONSTRAINT "vehicle_access_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_access" ADD CONSTRAINT "vehicle_access_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_access" ADD CONSTRAINT "vehicle_access_entryCheckpointId_fkey" FOREIGN KEY ("entryCheckpointId") REFERENCES "checkpoints"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_access" ADD CONSTRAINT "vehicle_access_exitCheckpointId_fkey" FOREIGN KEY ("exitCheckpointId") REFERENCES "checkpoints"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_access" ADD CONSTRAINT "vehicle_access_entryUserId_fkey" FOREIGN KEY ("entryUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_access" ADD CONSTRAINT "vehicle_access_exitUserId_fkey" FOREIGN KEY ("exitUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_trips" ADD CONSTRAINT "utility_trips_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_trips" ADD CONSTRAINT "utility_trips_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_trips" ADD CONSTRAINT "utility_trips_responsibleEmployeeId_fkey" FOREIGN KEY ("responsibleEmployeeId") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_trips" ADD CONSTRAINT "utility_trips_departureCheckpointId_fkey" FOREIGN KEY ("departureCheckpointId") REFERENCES "checkpoints"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_trips" ADD CONSTRAINT "utility_trips_returnCheckpointId_fkey" FOREIGN KEY ("returnCheckpointId") REFERENCES "checkpoints"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_trips" ADD CONSTRAINT "utility_trips_departureUserId_fkey" FOREIGN KEY ("departureUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_trips" ADD CONSTRAINT "utility_trips_returnUserId_fkey" FOREIGN KEY ("returnUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_operationTypeId_fkey" FOREIGN KEY ("operationTypeId") REFERENCES "operation_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargo_access" ADD CONSTRAINT "cargo_access_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargo_access" ADD CONSTRAINT "cargo_access_driverPersonId_fkey" FOREIGN KEY ("driverPersonId") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargo_access" ADD CONSTRAINT "cargo_access_carrierCompanyId_fkey" FOREIGN KEY ("carrierCompanyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargo_access" ADD CONSTRAINT "cargo_access_tractorVehicleId_fkey" FOREIGN KEY ("tractorVehicleId") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargo_access" ADD CONSTRAINT "cargo_access_entryTrailerId_fkey" FOREIGN KEY ("entryTrailerId") REFERENCES "trailers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargo_access" ADD CONSTRAINT "cargo_access_exitTrailerId_fkey" FOREIGN KEY ("exitTrailerId") REFERENCES "trailers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargo_access" ADD CONSTRAINT "cargo_access_movementTypeId_fkey" FOREIGN KEY ("movementTypeId") REFERENCES "movement_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargo_access" ADD CONSTRAINT "cargo_access_operationTypeId_fkey" FOREIGN KEY ("operationTypeId") REFERENCES "operation_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargo_access" ADD CONSTRAINT "cargo_access_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "shipments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargo_access" ADD CONSTRAINT "cargo_access_dockId_fkey" FOREIGN KEY ("dockId") REFERENCES "docks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargo_access" ADD CONSTRAINT "cargo_access_entryCheckpointId_fkey" FOREIGN KEY ("entryCheckpointId") REFERENCES "checkpoints"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargo_access" ADD CONSTRAINT "cargo_access_exitCheckpointId_fkey" FOREIGN KEY ("exitCheckpointId") REFERENCES "checkpoints"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargo_access" ADD CONSTRAINT "cargo_access_entryUserId_fkey" FOREIGN KEY ("entryUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargo_access" ADD CONSTRAINT "cargo_access_exitUserId_fkey" FOREIGN KEY ("exitUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seals" ADD CONSTRAINT "seals_cargoAccessId_fkey" FOREIGN KEY ("cargoAccessId") REFERENCES "cargo_access"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seals" ADD CONSTRAINT "seals_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_cargoAccessId_fkey" FOREIGN KEY ("cargoAccessId") REFERENCES "cargo_access"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_performedById_fkey" FOREIGN KEY ("performedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_items" ADD CONSTRAINT "inspection_items_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yard_stays" ADD CONSTRAINT "yard_stays_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yard_stays" ADD CONSTRAINT "yard_stays_trailerId_fkey" FOREIGN KEY ("trailerId") REFERENCES "trailers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yard_stays" ADD CONSTRAINT "yard_stays_operationTypeId_fkey" FOREIGN KEY ("operationTypeId") REFERENCES "operation_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yard_stays" ADD CONSTRAINT "yard_stays_arrivalCargoAccessId_fkey" FOREIGN KEY ("arrivalCargoAccessId") REFERENCES "cargo_access"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yard_stays" ADD CONSTRAINT "yard_stays_departureCargoAccessId_fkey" FOREIGN KEY ("departureCargoAccessId") REFERENCES "cargo_access"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_checkpointId_fkey" FOREIGN KEY ("checkpointId") REFERENCES "checkpoints"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_accessRecordId_fkey" FOREIGN KEY ("accessRecordId") REFERENCES "access_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_vehicleAccessId_fkey" FOREIGN KEY ("vehicleAccessId") REFERENCES "vehicle_access"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_cargoAccessId_fkey" FOREIGN KEY ("cargoAccessId") REFERENCES "cargo_access"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_acknowledgedById_fkey" FOREIGN KEY ("acknowledgedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exception_authorizations" ADD CONSTRAINT "exception_authorizations_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exception_authorizations" ADD CONSTRAINT "exception_authorizations_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exception_authorizations" ADD CONSTRAINT "exception_authorizations_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "record_amendments" ADD CONSTRAINT "record_amendments_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "record_amendments" ADD CONSTRAINT "record_amendments_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_handovers" ADD CONSTRAINT "shift_handovers_checkpointId_fkey" FOREIGN KEY ("checkpointId") REFERENCES "checkpoints"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_handovers" ADD CONSTRAINT "shift_handovers_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_handovers" ADD CONSTRAINT "shift_handovers_outgoingUserId_fkey" FOREIGN KEY ("outgoingUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_handovers" ADD CONSTRAINT "shift_handovers_incomingUserId_fkey" FOREIGN KEY ("incomingUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_log_entries" ADD CONSTRAINT "shift_log_entries_checkpointId_fkey" FOREIGN KEY ("checkpointId") REFERENCES "checkpoints"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_log_entries" ADD CONSTRAINT "shift_log_entries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "muster_events" ADD CONSTRAINT "muster_events_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "muster_events" ADD CONSTRAINT "muster_events_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "muster_checks" ADD CONSTRAINT "muster_checks_musterId_fkey" FOREIGN KEY ("musterId") REFERENCES "muster_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "muster_checks" ADD CONSTRAINT "muster_checks_accessRecordId_fkey" FOREIGN KEY ("accessRecordId") REFERENCES "access_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "muster_checks" ADD CONSTRAINT "muster_checks_checkedById_fkey" FOREIGN KEY ("checkedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidences" ADD CONSTRAINT "evidences_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_reports" ADD CONSTRAINT "scheduled_reports_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
