-- ShifaCare one-shot database setup: paste into Supabase SQL Editor and Run.
-- Creates tables + double-booking indexes, then seeds demo data. Safe to re-run seed part.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('RECEPTION', 'PATIENT', 'DOCTOR');

-- CreateEnum
CREATE TYPE "ApptStatus" AS ENUM ('BOOKED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ChangeAction" AS ENUM ('BOOKED', 'RESCHEDULED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PendingType" AS ENUM ('BOOK', 'RESCHEDULE', 'CANCEL');

-- CreateEnum
CREATE TYPE "PendingState" AS ENUM ('OPEN', 'CONFIRMED', 'DECLINED', 'SUPERSEDED', 'FAILED');

-- CreateTable
CREATE TABLE "Doctor" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "speciality" TEXT NOT NULL,
    "gender" TEXT NOT NULL,
    "workingDays" INTEGER[],
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,

    CONSTRAINT "Doctor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "doctorId" TEXT,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Appointment" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "status" "ApptStatus" NOT NULL DEFAULT 'BOOKED',
    "reason" TEXT,
    "forChild" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Appointment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeLog" (
    "id" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "action" "ChangeAction" NOT NULL,
    "oldStartAt" TIMESTAMP(3),
    "newStartAt" TIMESTAMP(3),
    "byUserId" TEXT NOT NULL,
    "byRole" "Role" NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PendingAction" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "type" "PendingType" NOT NULL,
    "state" "PendingState" NOT NULL DEFAULT 'OPEN',
    "appointmentId" TEXT,
    "doctorId" TEXT,
    "newStartAt" TIMESTAMP(3),
    "forChild" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "resultReply" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PendingAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatMessage" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "language" TEXT,
    "meta" JSONB,
    "pendingId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatState" (
    "patientId" TEXT NOT NULL,
    "draft" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatState_pkey" PRIMARY KEY ("patientId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Doctor_slug_key" ON "Doctor"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "Appointment_doctorId_startAt_idx" ON "Appointment"("doctorId", "startAt");

-- CreateIndex
CREATE INDEX "Appointment_patientId_startAt_idx" ON "Appointment"("patientId", "startAt");

-- CreateIndex
CREATE INDEX "PendingAction_patientId_state_idx" ON "PendingAction"("patientId", "state");

-- CreateIndex
CREATE INDEX "ChatMessage_patientId_createdAt_idx" ON "ChatMessage"("patientId", "createdAt");

-- CreateIndex
CREATE INDEX "ChatMessage_pendingId_idx" ON "ChatMessage"("pendingId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "Doctor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "Doctor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeLog" ADD CONSTRAINT "ChangeLog_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- No two BOOKED rows may share a doctor slot (the double-booking guarantee)
CREATE UNIQUE INDEX "appointments_doctor_slot_booked"
  ON "Appointment" ("doctorId", "startAt") WHERE "status" = 'BOOKED';
-- No patient may hold two BOOKED appointments at the same instant (defence in depth)
CREATE UNIQUE INDEX "appointments_patient_slot_booked"
  ON "Appointment" ("patientId", "startAt") WHERE "status" = 'BOOKED';


-- ===== Seed data (demo doctors, users, appointments) =====
INSERT INTO "Doctor" ("id","slug","name","speciality","gender","workingDays","startMinute","endMinute") VALUES
  ('doc-nadia','nadia','Dr. Nadia Rehman','General Physician','f',ARRAY[1,2,3,4,5],600,780),
  ('doc-kashif','kashif','Dr. Kashif Mir','Dentist','m',ARRAY[1,3,5],900,1080),
  ('doc-amna','amna','Dr. Amna Farooq','Paediatrician (children)','f',ARRAY[2,4],660,840)
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "User" ("id","email","passwordHash","name","role","doctorId") VALUES
  ('user-reception','reception@shifacare.example','$2a$10$fYq7kXx0cbBlSyt2uGm7IugXOeLFgRnqDJeOH4y9Cf2FzmGkijfd2','Reception','RECEPTION',NULL),
  ('user-bilal','bilal@shifacare.example','$2a$10$fYq7kXx0cbBlSyt2uGm7IugXOeLFgRnqDJeOH4y9Cf2FzmGkijfd2','Bilal Hassan','PATIENT',NULL),
  ('user-usama','usama@shifacare.example','$2a$10$fYq7kXx0cbBlSyt2uGm7IugXOeLFgRnqDJeOH4y9Cf2FzmGkijfd2','Usama Tariq','PATIENT',NULL),
  ('user-rabia','rabia@shifacare.example','$2a$10$fYq7kXx0cbBlSyt2uGm7IugXOeLFgRnqDJeOH4y9Cf2FzmGkijfd2','Rabia Anwar','PATIENT',NULL),
  ('user-hira','hira@shifacare.example','$2a$10$fYq7kXx0cbBlSyt2uGm7IugXOeLFgRnqDJeOH4y9Cf2FzmGkijfd2','Hira Siddiqui','PATIENT',NULL),
  ('user-nadia','nadia@shifacare.example','$2a$10$fYq7kXx0cbBlSyt2uGm7IugXOeLFgRnqDJeOH4y9Cf2FzmGkijfd2','Dr. Nadia Rehman','DOCTOR','doc-nadia'),
  ('user-kashif','kashif@shifacare.example','$2a$10$fYq7kXx0cbBlSyt2uGm7IugXOeLFgRnqDJeOH4y9Cf2FzmGkijfd2','Dr. Kashif Mir','DOCTOR','doc-kashif'),
  ('user-amna','amna@shifacare.example','$2a$10$fYq7kXx0cbBlSyt2uGm7IugXOeLFgRnqDJeOH4y9Cf2FzmGkijfd2','Dr. Amna Farooq','DOCTOR','doc-amna')
ON CONFLICT ("email") DO NOTHING;

INSERT INTO "Appointment" ("id","patientId","doctorId","startAt","status","forChild","createdAt","updatedAt") VALUES
  ('seed-bilal','user-bilal','doc-nadia','2026-12-17T06:00:00Z','BOOKED',false,now(),now()),
  ('seed-usama','user-usama','doc-kashif','2026-12-16T11:00:00Z','BOOKED',false,now(),now()),
  ('seed-rabia','user-rabia','doc-amna','2026-12-17T06:00:00Z','BOOKED',true,now(),now())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "ChangeLog" ("id","appointmentId","action","newStartAt","byUserId","byRole","note","createdAt") VALUES
  ('seed-log-bilal','seed-bilal','BOOKED','2026-12-17T06:00:00Z','user-reception','RECEPTION','Seed data',now()),
  ('seed-log-usama','seed-usama','BOOKED','2026-12-16T11:00:00Z','user-reception','RECEPTION','Seed data',now()),
  ('seed-log-rabia','seed-rabia','BOOKED','2026-12-17T06:00:00Z','user-reception','RECEPTION','Seed data',now())
ON CONFLICT ("id") DO NOTHING;
