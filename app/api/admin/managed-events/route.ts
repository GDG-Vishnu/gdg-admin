import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { FieldValue } from "firebase-admin/firestore";
import { computeEventStatus } from "@/lib/utils";

const COLLECTION = "managed_events";

/** Convert a Firestore Timestamp (or serialised {_seconds}) to an ISO string. */
function tsToISO(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (typeof value === "object") {
    if ("toDate" in (value as any) && typeof (value as any).toDate === "function") {
      return (value as any).toDate().toISOString();
    }
    const secs = (value as any)._seconds ?? (value as any).seconds;
    if (typeof secs === "number") return new Date(secs * 1000).toISOString();
  }
  return null;
}

/** Normalise all date fields on an event document to ISO strings. */
function normaliseDates(data: Record<string, any>): Record<string, any> {
  return {
    ...data,
    startDate: tsToISO(data.startDate),
    endDate: tsToISO(data.endDate),
    registrationStart: tsToISO(data.registrationStart),
    registrationEnd: tsToISO(data.registrationEnd),
    createdAt: tsToISO(data.createdAt),
    updatedAt: tsToISO(data.updatedAt),
  };
}

/**
 * GET /api/admin/managed-events — List all managed events
 * Auto-updates each event's status based on its start/end dates.
 */
export async function GET() {
  try {
    const snapshot = await db
      .collection(COLLECTION)
      .orderBy("createdAt", "desc")
      .get();

    const batch = db.batch();
    let hasUpdates = false;

    const events = snapshot.docs.map((doc) => {
      const data = doc.data();
      const computed = computeEventStatus(data.startDate, data.endDate);
      if (data.status !== computed) {
        batch.update(doc.ref, { status: computed, updatedAt: FieldValue.serverTimestamp() });
        hasUpdates = true;
        data.status = computed;
      }
      return { eventId: doc.id, ...normaliseDates(data) };
    });

    if (hasUpdates) await batch.commit();

    return NextResponse.json(events);
  } catch (error) {
    console.error("Failed to fetch managed events:", error);
    return NextResponse.json(
      { error: "Failed to fetch managed events" },
      { status: 500 },
    );
  }
}

/** Extract a Google Sheet ID from either a raw ID or a full Google Sheets URL. */
function extractGoogleSheetId(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : trimmed;
}

/**
 * POST /api/admin/managed-events — Create a new managed event
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const whatsappLink = typeof body.whatsappLink === "string" ? body.whatsappLink.trim() : "";
    const googleSheetId = extractGoogleSheetId(body.googleSheetId);

    const data = {
      title: body.title ?? "",
      description: body.description ?? "",
      bannerImage: body.bannerImage ?? "",
      posterImage: body.posterImage ?? "",
      startDate: body.startDate ?? null,
      endDate: body.endDate ?? null,
      venue: body.venue ?? "",
      mode: body.mode ?? "OFFLINE",
      status: body.status ?? "UPCOMING",
      eventType: body.eventType ?? "WORKSHOP",
      maxParticipants: body.maxParticipants ?? 0,
      registrationStart: body.registrationStart ?? null,
      registrationEnd: body.registrationEnd ?? null,
      isRegistrationOpen: body.isRegistrationOpen ?? false,
      whatsappLink,
      googleSheetId,
      createdBy: body.createdBy ?? "",
      tags: body.tags ?? [],
      keyHighlights: body.keyHighlights ?? [],
      Theme: Array.isArray(body.Theme) ? body.Theme : [],
      eligibilityCriteria: body.eligibilityCriteria ? {
        yearOfGrad: body.eligibilityCriteria.yearOfGrad ?? [],
        Dept: Array.isArray(body.eligibilityCriteria.Dept)
          ? body.eligibilityCriteria.Dept.map((d: string) => d.replace(/&/g, ""))
          : [],
      } : {
        yearOfGrad: [],
        Dept: [],
      },
      executiveBoard: body.executiveBoard ?? {
        organiser: "",
        coOrganiser: "",
        facilitator: "",
      },
      eventOfficials: body.eventOfficials ?? [],
      faqs: body.faqs ?? [],
      rules: body.rules ?? [],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (!data.title) {
      return NextResponse.json(
        { error: "Title is required" },
        { status: 400 },
      );
    }

    if (!whatsappLink || !/^https?:\/\/.+/i.test(whatsappLink)) {
      return NextResponse.json(
        { error: "A valid WhatsApp group link (https://...) is required" },
        { status: 400 },
      );
    }

    if (!googleSheetId) {
      return NextResponse.json(
        { error: "Google Sheet ID (or Sheets URL) is required" },
        { status: 400 },
      );
    }

    const docRef = await db.collection(COLLECTION).add(data);
    const created = await docRef.get();

    return NextResponse.json(
      { eventId: docRef.id, ...normaliseDates(created.data() as Record<string, any>) },
      { status: 201 },
    );
  } catch (error) {
    console.error("Failed to create managed event:", error);
    return NextResponse.json(
      { error: "Failed to create managed event" },
      { status: 500 },
    );
  }
}
