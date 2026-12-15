import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase";
import { verifySessionCookie, COOKIE_NAME } from "@/lib/auth";

const SETTINGS_COLLECTION = "system_settings";
const MAIL_DOC_ID = "mail";
const DEFAULT_APPS_SCRIPT_URL =
  "https://script.google.com/macros/s/AKfycbzDhtmRyJ96WtZ3XAyJURoggi2vBRFi1p-h_eZRmFEbcWxx_fvkVT2-XB55AOm245Y3Ag/exec";

async function requireSettingsAdmin(request: NextRequest) {
  const sessionCookie = request.cookies.get(COOKIE_NAME)?.value;
  if (!sessionCookie) return null;

  const user = await verifySessionCookie(sessionCookie);
  if (!user) return null;

  let roleId = user.roleId;
  let modules = user.modules || [];
  let isAdmin = user.isAdmin;

  const userDoc = await db.collection("users").doc(user.uid).get();
  if (userDoc.exists) {
    const d = userDoc.data();
    if (d?.roleId) roleId = d.roleId;
    if (d?.isAdmin !== undefined) isAdmin = d.isAdmin;
  }

  if (roleId && modules.length === 0) {
    const roleDoc = await db.collection("roles").doc(roleId).get();
    if (roleDoc.exists) {
      modules = roleDoc.data()?.modules || [];
    }
  }

  const allowed =
    isAdmin === true ||
    roleId === "L0" ||
    modules.includes("settings") ||
    modules.includes("all");

  return allowed ? { ...user, roleId } : false;
}

export async function GET(request: NextRequest) {
  try {
    const authUser = await requireSettingsAdmin(request);
    if (authUser === null) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (authUser === false) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const docRef = db.collection(SETTINGS_COLLECTION).doc(MAIL_DOC_ID);
    const snap = await docRef.get();

    if (!snap.exists) {
      return NextResponse.json({
        appsScriptUrl: DEFAULT_APPS_SCRIPT_URL,
        updatedAt: null,
        updatedBy: null,
        seeded: false,
      });
    }

    const data = snap.data()!;
    const updatedAt =
      data.updatedAt && typeof data.updatedAt.toDate === "function"
        ? data.updatedAt.toDate().toISOString()
        : null;

    return NextResponse.json({
      appsScriptUrl: data.appsScriptUrl || DEFAULT_APPS_SCRIPT_URL,
      updatedAt,
      updatedBy: data.updatedBy || null,
      seeded: true,
    });
  } catch (error) {
    console.error("Failed to fetch mail settings:", error);
    return NextResponse.json(
      { error: "Failed to fetch mail settings" },
      { status: 500 },
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const authUser = await requireSettingsAdmin(request);
    if (authUser === null) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (authUser === false) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const url =
      typeof body.appsScriptUrl === "string" ? body.appsScriptUrl.trim() : "";

    if (!url || !/^https:\/\/.+/i.test(url)) {
      return NextResponse.json(
        { error: "A valid HTTPS Apps Script URL is required." },
        { status: 400 },
      );
    }

    const docRef = db.collection(SETTINGS_COLLECTION).doc(MAIL_DOC_ID);
    await docRef.set(
      {
        appsScriptUrl: url,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: authUser.email || authUser.uid,
      },
      { merge: true },
    );

    return NextResponse.json({
      success: true,
      appsScriptUrl: url,
      updatedBy: authUser.email || authUser.uid,
    });
  } catch (error) {
    console.error("Failed to update mail settings:", error);
    return NextResponse.json(
      { error: "Failed to update mail settings" },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const authUser = await requireSettingsAdmin(request);
    if (authUser === null) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (authUser === false) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    let targetUrl =
      typeof body.appsScriptUrl === "string" ? body.appsScriptUrl.trim() : "";

    if (!targetUrl) {
      const snap = await db
        .collection(SETTINGS_COLLECTION)
        .doc(MAIL_DOC_ID)
        .get();
      targetUrl = snap.data()?.appsScriptUrl || DEFAULT_APPS_SCRIPT_URL;
    }

    if (!/^https:\/\/.+/i.test(targetUrl)) {
      return NextResponse.json(
        { error: "Invalid Apps Script URL" },
        { status: 400 },
      );
    }

    const res = await fetch(targetUrl, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
    });

    const text = await res.text();
    let json: { status?: string } | null = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }

    if (!res.ok || !json) {
      return NextResponse.json(
        {
          ok: false,
          status: res.status,
          error:
            res.status === 403
              ? "Apps Script returned 403 Forbidden — check 'Who has access: Anyone'."
              : `Unexpected response (HTTP ${res.status})`,
        },
        { status: 502 },
      );
    }

    return NextResponse.json({ ok: true, response: json });
  } catch (error) {
    console.error("Apps Script health check failed:", error);
    return NextResponse.json(
      { ok: false, error: "Failed to reach Apps Script URL" },
      { status: 502 },
    );
  }
}
