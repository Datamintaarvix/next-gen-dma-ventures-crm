import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getOffers, recordPlacementOffer } from "@/lib/storage/placements-store";
import { recordOfferSchema } from "@/lib/validations/placement";
import { requireModulePermission } from "@/lib/auth/server-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authResult = await requireModulePermission(req, "placements", "view");
  if (authResult instanceof NextResponse) return authResult;

  try {
    const offers = await getOffers();
    return NextResponse.json({
      success: true,
      count: offers.length,
      offers,
    });
  } catch (error: any) {
    console.error("GET /api/placements/offers error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch offers" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const authResult = await requireModulePermission(req, "placements", "create");
  if (authResult instanceof NextResponse) return authResult;

  try {
    const body = await req.json();
    const parsed = recordOfferSchema.safeParse(body);

    if (!parsed.success) {
      const errorMsg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ");
      return NextResponse.json(
        { success: false, error: errorMsg, issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const offer = await recordPlacementOffer(parsed.data);
    revalidatePath("/");

    return NextResponse.json({
      success: true,
      message: `Placement offer of ${offer.offeredSalaryDisplay} recorded for ${offer.studentName}`,
      offer,
    });
  } catch (error: any) {
    console.error("POST /api/placements/offers error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to record placement offer" },
      { status: 400 }
    );
  }
}
