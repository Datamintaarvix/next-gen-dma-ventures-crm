import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import {
  getPlacementProfileByStudentId,
  updateStudentPlacementProfile,
} from "@/lib/storage/placements-store";
import { requireModulePermission } from "@/lib/auth/server-auth";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireModulePermission(req, "placements", "view");
  if (authResult instanceof NextResponse) return authResult;

  try {
    const { id } = await params;
    const profile = await getPlacementProfileByStudentId(id);

    if (!profile) {
      return NextResponse.json(
        { success: false, error: "Student placement profile not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, profile });
  } catch (error: any) {
    console.error("GET /api/placements/profiles/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch profile" },
      { status: 500 }
    );
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireModulePermission(req, "placements", "edit");
  if (authResult instanceof NextResponse) return authResult;

  try {
    const { id } = await params;
    const body = await req.json();

    const updated = await updateStudentPlacementProfile(id, body);

    if (!updated) {
      return NextResponse.json(
        { success: false, error: "Student placement profile not found" },
        { status: 404 }
      );
    }

    revalidatePath("/");

    return NextResponse.json({
      success: true,
      message: `Updated placement profile for ${updated.studentName}`,
      profile: updated,
    });
  } catch (error: any) {
    console.error("PUT /api/placements/profiles/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update profile" },
      { status: 400 }
    );
  }
}
