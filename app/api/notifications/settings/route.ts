import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import {
  getNotificationSettings,
  updateNotificationSettings,
} from "@/lib/storage/notifications-store";
import { requireAuth, requireModulePermission } from "@/lib/auth/server-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authResult = await requireAuth(req);
  if (authResult instanceof NextResponse) return authResult;

  try {
    const settings = await getNotificationSettings();
    return NextResponse.json({
      success: true,
      settings,
    });
  } catch (err: any) {
    console.error("GET /api/notifications/settings error:", err);
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch notification settings" },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const authResult = await requireModulePermission(req, "settings", "edit");
  if (authResult instanceof NextResponse) return authResult;

  try {
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, error: "Invalid notification settings payload" },
        { status: 400 }
      );
    }

    const updated = await updateNotificationSettings(body);
    revalidatePath("/");

    return NextResponse.json({
      success: true,
      message: "Notification settings updated successfully",
      settings: updated,
    });
  } catch (err: any) {
    console.error("PUT /api/notifications/settings error:", err);
    return NextResponse.json(
      { success: false, error: err.message || "Failed to update notification settings" },
      { status: 500 }
    );
  }
}
