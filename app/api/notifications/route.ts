import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import {
  getAllNotifications,
  getNotificationKPIs,
  createNotification,
  NotificationActor,
} from "@/lib/storage/notifications-store";
import { notificationSchema } from "@/lib/validations/notification";
import { requireAuth, AuthContextResult } from "@/lib/auth/server-auth";

export const dynamic = "force-dynamic";

function toActor(auth: AuthContextResult): NotificationActor {
  return {
    isAdmin: auth.isAdmin,
    role: auth.role,
    staffId: auth.staff?.id || null,
    fullName: auth.staff?.fullName || null,
    email: auth.staff?.email || auth.user?.email || null,
  };
}

export async function GET(req: NextRequest) {
  const authResult = await requireAuth(req);
  if (authResult instanceof NextResponse) return authResult;
  const actor = toActor(authResult.auth);

  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status") || "All";
    const type = searchParams.get("type") || "All";
    const priority = searchParams.get("priority") || "All";
    const search = searchParams.get("search") || undefined;
    const limit = searchParams.get("limit") ? parseInt(searchParams.get("limit")!, 10) : undefined;

    let list = await getAllNotifications(
      {
        status,
        type,
        priority,
        search,
      },
      actor
    );

    if (limit && limit > 0) {
      list = list.slice(0, limit);
    }

    const kpis = await getNotificationKPIs(actor);

    return NextResponse.json({
      success: true,
      notifications: list,
      kpis,
      totalCount: list.length,
    });
  } catch (err: any) {
    console.error("GET /api/notifications error:", err);
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch notifications" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const authResult = await requireAuth(req);
  if (authResult instanceof NextResponse) return authResult;
  const { auth } = authResult;

  try {
    const body = await req.json();
    const validatedData = notificationSchema.parse(body);

    const payload = auth.isAdmin
      ? validatedData
      : {
          ...validatedData,
          recipientRole: auth.role || "All",
          recipientName: auth.staff?.fullName || auth.user?.email || null,
        };

    const created = await createNotification(payload);
    revalidatePath("/");

    return NextResponse.json(
      {
        success: true,
        message: "Notification created successfully",
        notification: created,
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error("POST /api/notifications error:", err);
    const errorMsg =
      err.errors && Array.isArray(err.errors)
        ? err.errors.map((e: any) => `${e.path.join(".")}: ${e.message}`).join(", ")
        : err.message || "Validation error";

    return NextResponse.json(
      { success: false, error: errorMsg },
      { status: 400 }
    );
  }
}
