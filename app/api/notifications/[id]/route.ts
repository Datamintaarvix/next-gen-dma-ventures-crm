import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import {
  markAsRead,
  markAsUnread,
  archiveNotification,
  deleteNotification,
  toggleImportant,
  NotificationActor,
  NotificationForbiddenError,
} from "@/lib/storage/notifications-store";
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

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const authResult = await requireAuth(req);
  if (authResult instanceof NextResponse) return authResult;
  const actor = toActor(authResult.auth);

  try {
    const id = params.id?.trim();
    if (!id) {
      return NextResponse.json(
        { success: false, error: "Notification ID is required" },
        { status: 400 }
      );
    }

    const { action } = await req.json();

    let updated = null;
    if (action === "read") {
      updated = await markAsRead(id, actor);
    } else if (action === "unread") {
      updated = await markAsUnread(id, actor);
    } else if (action === "archive") {
      updated = await archiveNotification(id, actor);
    } else if (action === "toggle-important") {
      updated = await toggleImportant(id, actor);
    } else {
      return NextResponse.json(
        { success: false, error: "Invalid action" },
        { status: 400 }
      );
    }

    if (!updated) {
      return NextResponse.json(
        { success: false, error: "Notification not found" },
        { status: 404 }
      );
    }

    revalidatePath("/");

    return NextResponse.json({
      success: true,
      notification: updated,
    });
  } catch (err: any) {
    if (err instanceof NotificationForbiddenError) {
      return NextResponse.json(
        { success: false, error: err.message },
        { status: 403 }
      );
    }
    console.error(`PATCH /api/notifications/${params.id} error:`, err);
    return NextResponse.json(
      { success: false, error: err.message || "Failed to update notification" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const authResult = await requireAuth(req);
  if (authResult instanceof NextResponse) return authResult;
  const actor = toActor(authResult.auth);

  try {
    const id = params.id?.trim();
    if (!id) {
      return NextResponse.json(
        { success: false, error: "Notification ID is required" },
        { status: 400 }
      );
    }

    const deleted = await deleteNotification(id, actor);
    if (!deleted) {
      return NextResponse.json(
        { success: false, error: "Notification not found" },
        { status: 404 }
      );
    }

    revalidatePath("/");

    return NextResponse.json({
      success: true,
      message: "Notification removed successfully",
    });
  } catch (err: any) {
    if (err instanceof NotificationForbiddenError) {
      return NextResponse.json(
        { success: false, error: err.message },
        { status: 403 }
      );
    }
    console.error(`DELETE /api/notifications/${params.id} error:`, err);
    return NextResponse.json(
      { success: false, error: err.message || "Failed to delete notification" },
      { status: 500 }
    );
  }
}
