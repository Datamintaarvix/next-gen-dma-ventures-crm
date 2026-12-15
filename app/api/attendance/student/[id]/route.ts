import { NextRequest, NextResponse } from "next/server";
import { requireModulePermission } from "@/lib/auth/server-auth";
import { getStudentAttendanceProfile } from "@/lib/storage/attendance-store";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const permResult = await requireModulePermission(req, "attendance", "view");
    if (permResult instanceof NextResponse) {
      return permResult;
    }

    const { id } = await params;
    const profile = await getStudentAttendanceProfile(id);

    if (!profile) {
      return NextResponse.json(
        { success: false, error: "Student not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      profile,
    });
  } catch (error: any) {
    console.error("GET /api/attendance/student/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch student attendance profile" },
      { status: 500 }
    );
  }
}
