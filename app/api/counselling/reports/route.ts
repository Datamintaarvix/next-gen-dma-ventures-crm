import { NextRequest, NextResponse } from "next/server";
import { requireModulePermission } from "@/lib/auth/server-auth";
import { getCounsellorPerformanceReports } from "@/lib/storage/counselling-store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const permResult = await requireModulePermission(req, "counselling", "view");
    if (permResult instanceof NextResponse) {
      return permResult;
    }

    const reportData = await getCounsellorPerformanceReports();

    return NextResponse.json({
      success: true,
      ...reportData,
    });
  } catch (error: any) {
    console.error("GET /api/counselling/reports error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch reports" },
      { status: 500 }
    );
  }
}
