import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase";
import { verifySessionCookie, COOKIE_NAME } from "@/lib/auth";

const DEFAULT_APPS_SCRIPT_URL =
  process.env.TICKETS_APPS_SCRIPT_URL ||
  "https://script.google.com/macros/s/AKfycbzD0VtL4HXyMr63RXnaY063E_gghxZm_gRPiNCWw4L63QTdUugMA94GYKAkMU02Ss1Ztg/exec";

const SETTINGS_COLLECTION = "system_settings";
const TICKETS_DOC_ID = "tickets";

const ALLOWED_ACTIONS = new Set([
  "sendSingleTicket",
  "sendTicketsFromSheet",
  "testSendTicketsFromSheet",
  "testSingleTicket",
]);

async function resolveTicketsScriptUrl(): Promise<string> {
  try {
    const snap = await db
      .collection(SETTINGS_COLLECTION)
      .doc(TICKETS_DOC_ID)
      .get();
    const dbUrl = snap.data()?.appsScriptUrl;
    if (typeof dbUrl === "string" && dbUrl.trim()) {
      return dbUrl.trim();
    }
  } catch {
    // ignore and fall back to default/env URL
  }
  return DEFAULT_APPS_SCRIPT_URL;
}

async function requireAdminUser(request: NextRequest) {
  const token = request.cookies.get(COOKIE_NAME)?.value;
  if (!token) return null;
  const user = await verifySessionCookie(token);
  return user;
}

export async function GET(request: NextRequest) {
  const user = await requireAdminUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const appsScriptUrl = await resolveTicketsScriptUrl();
  return NextResponse.json({ appsScriptUrl });
}

export async function PUT(request: NextRequest) {
  const user = await requireAdminUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const body = await request.json();
    const url =
      typeof body.appsScriptUrl === "string" ? body.appsScriptUrl.trim() : "";

    if (!url || !/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/i.test(url)) {
      return NextResponse.json(
        {
          error:
            "A valid Apps Script Web App URL (https://script.google.com/macros/s/.../exec) is required.",
        },
        { status: 400 },
      );
    }

    await db
      .collection(SETTINGS_COLLECTION)
      .doc(TICKETS_DOC_ID)
      .set(
        {
          appsScriptUrl: url,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: user.email || user.uid,
        },
        { merge: true },
      );

    return NextResponse.json({ success: true, appsScriptUrl: url });
  } catch {
    return NextResponse.json(
      { error: "Failed to save ticket Apps Script URL" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (!body.action || !ALLOWED_ACTIONS.has(body.action)) {
      return NextResponse.json(
        { status: "error", message: "Invalid action" },
        { status: 400 }
      );
    }

    const scriptUrl = await resolveTicketsScriptUrl();

    const res = await fetch(scriptUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "follow",
    });

    const text = await res.text();
    let data: { status?: string; message?: string } | null = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }

    if (!data) {
      const hint =
        res.status === 403
          ? "Apps Script returned 403 Forbidden. Redeploy the Ticket Apps Script as a Web App with 'Execute as: Me' and 'Who has access: Anyone', then update the URL in Send Tickets."
          : res.status === 401
            ? "Apps Script returned 401 Unauthorized. Check Web App access settings ('Anyone')."
            : `Apps Script returned HTTP ${res.status} (non-JSON response). Check deployment URL and permissions.`;

      return NextResponse.json(
        { status: "error", message: hint },
        { status: 502 },
      );
    }

    return NextResponse.json(data, { status: res.ok ? 200 : 502 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json(
      { status: "error", message },
      { status: 500 }
    );
  }
}
