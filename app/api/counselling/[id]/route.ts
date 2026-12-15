import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireModulePermission } from "@/lib/auth/server-auth";
import {
  getCounsellingSessionById,
  updateCounsellingSession,
  deleteCounsellingSession,
} from "@/lib/storage/counselling-store";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const permResult = await requireModulePermission(req, "counselling", "view");
    if (permResult instanceof NextResponse) {
      return permResult;
    }

    const { id } = await params;
    const session = await getCounsellingSessionById(id);

    if (!session) {
      return NextResponse.json(
        { success: false, error: "Counselling session not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, session });
  } catch (error: any) {
    console.error("GET /api/counselling/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch session" },
      { status: 500 }
    );
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const permResult = await requireModulePermission(req, "counselling", "edit");
    if (permResult instanceof NextResponse) {
      return permResult;
    }

    const { id } = await params;
    const body = await req.json();

    const updated = await updateCounsellingSession(id, body, body.operatorName);

    if (!updated) {
      return NextResponse.json(
        { success: false, error: "Counselling session not found" },
        { status: 404 }
      );
    }

    revalidatePath("/");

    return NextResponse.json({
      success: true,
      message: `Updated counselling session ${updated.sessionCode}`,
      session: updated,
    });
  } catch (error: any) {
    console.error("PUT /api/counselling/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update counselling session" },
      { status: 400 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const permResult = await requireModulePermission(req, "counselling", "delete");
    if (permResult instanceof NextResponse) {
      return permResult;
    }

    const { id } = await params;
    const deleted = await deleteCounsellingSession(id);

    if (!deleted) {
      return NextResponse.json(
        { success: false, error: "Counselling session not found" },
        { status: 404 }
      );
    }

    revalidatePath("/");

    return NextResponse.json({
      success: true,
      message: "Counselling session deleted successfully",
    });
  } catch (error: any) {
    console.error("DELETE /api/counselling/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to delete session" },
      { status: 500 }
    );
  }
}
