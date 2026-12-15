import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { acceptPlacementOffer } from "@/lib/storage/placements-store";
import { requireModulePermission } from "@/lib/auth/server-auth";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireModulePermission(req, "placements", "edit");
  if (authResult instanceof NextResponse) return authResult;

  try {
    const { id } = await params;
    const offer = await acceptPlacementOffer(id);

    if (!offer) {
      return NextResponse.json(
        { success: false, error: "Placement offer not found" },
        { status: 404 }
      );
    }

    revalidatePath("/");

    return NextResponse.json({
      success: true,
      message: `Offer accepted! ${offer.studentName} is officially placed at ${offer.companyName} (${offer.offeredSalaryDisplay})`,
      offer,
    });
  } catch (error: any) {
    console.error("POST /api/placements/offers/[id]/accept error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to accept offer" },
      { status: 400 }
    );
  }
}
