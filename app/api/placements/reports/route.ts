import { NextRequest, NextResponse } from "next/server";
import { getPlacementAnalytics } from "@/lib/storage/placements-store";
import { requireModulePermission } from "@/lib/auth/server-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authResult = await requireModulePermission(req, "placements", "view");
  if (authResult instanceof NextResponse) return authResult;

  try {
    const analytics = await getPlacementAnalytics();

    return NextResponse.json({
      success: true,
      ...analytics,
    });
  } catch (error: any) {
    console.error("GET /api/placements/reports error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch placement analytics" },
      { status: 500 }
    );
  }
}
