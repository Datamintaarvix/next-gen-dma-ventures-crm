import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { markAllAsRead, NotificationActor } from "@/lib/storage/notifications-store";
import { requireAuth } from "@/lib/auth/server-auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const authResult = await requireAuth(req);
  if (authResult instanceof NextResponse) return authResult;
  const { auth } = authResult;

  const actor: NotificationActor = {
    isAdmin: auth.isAdmin,
    role: auth.role,
    staffId: auth.staff?.id || null,
    fullName: auth.staff?.fullName || null,
    email: auth.staff?.email || auth.user?.email || null,
  };

  try {
    const updatedCount = await markAllAsRead(actor);
    revalidatePath("/");

    return NextResponse.json({
      success: true,
      message: `Marked ${updatedCount} notifications as read`,
      updatedCount,
    });
  } catch (err: any) {
    console.error("POST /api/notifications/read-all error:", err);
    return NextResponse.json(
      { success: false, error: err.message || "Failed to mark all as read" },
      { status: 500 }
    );
  }
}
