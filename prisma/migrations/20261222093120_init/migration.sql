-- CreateEnum
CREATE TYPE "ResourceType" AS ENUM ('FACULTY', 'ROOM');

-- CreateEnum
CREATE TYPE "RoomKind" AS ENUM ('CLASSROOM', 'LAB');

-- CreateEnum
CREATE TYPE "LectureStatus" AS ENUM ('UNCHANGED', 'CHANGED', 'UNRESOLVED');

-- CreateEnum
CREATE TYPE "ParseSource" AS ENUM ('AI', 'FALLBACK');

-- CreateEnum
CREATE TYPE "NoticeStatus" AS ENUM ('RESCHEDULED', 'SUBSTITUTE', 'ROOM_CHANGED', 'UPDATED', 'UNRESOLVED');

-- CreateEnum
CREATE TYPE "HistoryEventType" AS ENUM ('DISRUPTION_APPLIED', 'DISRUPTION_UNDONE', 'TIMETABLE_IMPORTED', 'DEMO_RESET');

-- CreateTable
CREATE TABLE "TimetableConfig" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "name" TEXT NOT NULL,
    "dayStart" INTEGER NOT NULL,
    "dayEnd" INTEGER NOT NULL,
    "slotDurationMinutes" INTEGER NOT NULL,
    "slotsJson" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimetableConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Faculty" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "qualifiedSubjects" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isOriginallyScheduled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Faculty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Room" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "RoomKind" NOT NULL,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isOriginallyScheduled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentClass" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentClass_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AvailabilityWindow" (
    "id" TEXT NOT NULL,
    "resourceType" "ResourceType" NOT NULL,
    "facultyId" TEXT,
    "roomId" TEXT,
    "startTime" INTEGER NOT NULL,
    "endTime" INTEGER NOT NULL,
    "dayOfWeek" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AvailabilityWindow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Disruption" (
    "id" TEXT NOT NULL,
    "rawMessage" TEXT NOT NULL,
    "resourceType" "ResourceType" NOT NULL,
    "resourceId" TEXT NOT NULL,
    "resourceName" TEXT NOT NULL,
    "startTime" INTEGER NOT NULL,
    "endTime" INTEGER NOT NULL,
    "reason" TEXT,
    "source" "ParseSource" NOT NULL,
    "providerLabel" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "actorUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Disruption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lecture" (
    "id" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "requiresLab" BOOLEAN NOT NULL DEFAULT false,
    "startTime" INTEGER NOT NULL,
    "endTime" INTEGER NOT NULL,
    "facultyId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "originalStartTime" INTEGER NOT NULL,
    "originalEndTime" INTEGER NOT NULL,
    "originalFacultyId" TEXT NOT NULL,
    "originalRoomId" TEXT NOT NULL,
    "status" "LectureStatus" NOT NULL DEFAULT 'UNCHANGED',
    "wasPreviouslyRepaired" BOOLEAN NOT NULL DEFAULT false,
    "lastModifiedByDisruptionId" TEXT,
    "lastChangeReason" TEXT,
    "dayOfWeek" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lecture_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProposalBatch" (
    "id" TEXT NOT NULL,
    "disruptionId" TEXT NOT NULL,
    "baseConfigVersion" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProposalBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProposalOption" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "reasonSummary" TEXT NOT NULL,
    "proposedLecturesJson" JSONB NOT NULL,
    "changesJson" JSONB NOT NULL,
    "validationJson" JSONB NOT NULL,
    "unresolvedLectureIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "usedSecondaryDisplacement" BOOLEAN NOT NULL DEFAULT false,
    "secondaryRelocatedLectureIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isApplied" BOOLEAN NOT NULL DEFAULT false,
    "appliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProposalOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentNotice" (
    "id" TEXT NOT NULL,
    "disruptionId" TEXT NOT NULL,
    "lectureId" TEXT NOT NULL,
    "className" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" "NoticeStatus" NOT NULL,
    "originalTimeRange" TEXT NOT NULL,
    "updatedTimeRange" TEXT,
    "originalFaculty" TEXT NOT NULL,
    "updatedFaculty" TEXT,
    "originalRoom" TEXT NOT NULL,
    "updatedRoom" TEXT,
    "summaryText" TEXT NOT NULL,
    "copyText" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityHistory" (
    "id" TEXT NOT NULL,
    "type" "HistoryEventType" NOT NULL,
    "disruptionId" TEXT,
    "proposalOptionId" TEXT,
    "actorUserId" TEXT,
    "rawMessage" TEXT,
    "resourceSummary" TEXT,
    "timeRange" TEXT,
    "parseSource" "ParseSource",
    "providerLabel" TEXT,
    "affectedCount" INTEGER NOT NULL DEFAULT 0,
    "resolvedCount" INTEGER NOT NULL DEFAULT 0,
    "unresolvedCount" INTEGER NOT NULL DEFAULT 0,
    "changesSummary" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "validationPassed" BOOLEAN NOT NULL DEFAULT true,
    "snapshotBeforeJson" JSONB,
    "snapshotAfterJson" JSONB,
    "undoneByEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TimetableConfig_name_key" ON "TimetableConfig"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Faculty_slug_key" ON "Faculty"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Room_slug_key" ON "Room"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "StudentClass_name_key" ON "StudentClass"("name");

-- CreateIndex
CREATE INDEX "AvailabilityWindow_facultyId_idx" ON "AvailabilityWindow"("facultyId");

-- CreateIndex
CREATE INDEX "AvailabilityWindow_roomId_idx" ON "AvailabilityWindow"("roomId");

-- CreateIndex
CREATE INDEX "AvailabilityWindow_resourceType_startTime_endTime_idx" ON "AvailabilityWindow"("resourceType", "startTime", "endTime");

-- CreateIndex
CREATE INDEX "Disruption_isActive_createdAt_idx" ON "Disruption"("isActive", "createdAt");

-- CreateIndex
CREATE INDEX "Disruption_resourceType_resourceId_idx" ON "Disruption"("resourceType", "resourceId");

-- CreateIndex
CREATE INDEX "Lecture_classId_idx" ON "Lecture"("classId");

-- CreateIndex
CREATE INDEX "Lecture_facultyId_idx" ON "Lecture"("facultyId");

-- CreateIndex
CREATE INDEX "Lecture_roomId_idx" ON "Lecture"("roomId");

-- CreateIndex
CREATE INDEX "Lecture_startTime_endTime_idx" ON "Lecture"("startTime", "endTime");

-- CreateIndex
CREATE INDEX "ProposalBatch_disruptionId_idx" ON "ProposalBatch"("disruptionId");

-- CreateIndex
CREATE INDEX "ProposalOption_batchId_idx" ON "ProposalOption"("batchId");

-- CreateIndex
CREATE UNIQUE INDEX "ProposalOption_batchId_rank_key" ON "ProposalOption"("batchId", "rank");

-- CreateIndex
CREATE INDEX "StudentNotice_isActive_createdAt_idx" ON "StudentNotice"("isActive", "createdAt");

-- CreateIndex
CREATE INDEX "StudentNotice_className_idx" ON "StudentNotice"("className");

-- CreateIndex
CREATE INDEX "StudentNotice_disruptionId_idx" ON "StudentNotice"("disruptionId");

-- CreateIndex
CREATE INDEX "ActivityHistory_createdAt_idx" ON "ActivityHistory"("createdAt");

-- CreateIndex
CREATE INDEX "ActivityHistory_type_idx" ON "ActivityHistory"("type");

-- AddForeignKey
ALTER TABLE "AvailabilityWindow" ADD CONSTRAINT "AvailabilityWindow_facultyId_fkey" FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AvailabilityWindow" ADD CONSTRAINT "AvailabilityWindow_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lecture" ADD CONSTRAINT "Lecture_classId_fkey" FOREIGN KEY ("classId") REFERENCES "StudentClass"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lecture" ADD CONSTRAINT "Lecture_facultyId_fkey" FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lecture" ADD CONSTRAINT "Lecture_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lecture" ADD CONSTRAINT "Lecture_lastModifiedByDisruptionId_fkey" FOREIGN KEY ("lastModifiedByDisruptionId") REFERENCES "Disruption"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProposalBatch" ADD CONSTRAINT "ProposalBatch_disruptionId_fkey" FOREIGN KEY ("disruptionId") REFERENCES "Disruption"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProposalOption" ADD CONSTRAINT "ProposalOption_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ProposalBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentNotice" ADD CONSTRAINT "StudentNotice_disruptionId_fkey" FOREIGN KEY ("disruptionId") REFERENCES "Disruption"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentNotice" ADD CONSTRAINT "StudentNotice_lectureId_fkey" FOREIGN KEY ("lectureId") REFERENCES "Lecture"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityHistory" ADD CONSTRAINT "ActivityHistory_disruptionId_fkey" FOREIGN KEY ("disruptionId") REFERENCES "Disruption"("id") ON DELETE SET NULL ON UPDATE CASCADE;
