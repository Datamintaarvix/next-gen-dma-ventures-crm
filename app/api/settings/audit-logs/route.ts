import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { readAuditLogsFromDisk, logAuditAction } from "@/lib/storage/settings-store";
import { AuditCategory } from "@/lib/validations/settings";
import { requireAdmin } from "@/lib/auth/server-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const adminAuth = await requireAdmin(request);
    if (adminAuth instanceof NextResponse) return adminAuth;

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.toLowerCase().trim() || "";
    const category = searchParams.get("category") as AuditCategory | null;
    const rawPage = parseInt(searchParams.get("page") || "1", 10);
    const rawLimit = parseInt(searchParams.get("limit") || "15", 10);
    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 15;

    let logs = await readAuditLogsFromDisk();

    if (category && category !== ("all" as any)) {
      logs = logs.filter((l) => l.category === category);
    }

    if (search) {
      logs = logs.filter(
        (l) =>
          l.action.toLowerCase().includes(search) ||
          l.user.toLowerCase().includes(search) ||
          l.details.toLowerCase().includes(search) ||
          (l.affectedRecordId && l.affectedRecordId.toLowerCase().includes(search))
      );
    }

    const total = logs.length;
    const totalPages = Math.ceil(total / limit) || 1;
    const startIndex = (page - 1) * limit;
    const paginatedLogs = logs.slice(startIndex, startIndex + limit);

    return NextResponse.json({
      success: true,
      data: paginatedLogs,
      pagination: {
        total,
        page,
        limit,
        totalPages,
      },
    });
  } catch (error: any) {
    console.error("Error reading audit logs:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load audit logs." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const adminAuth = await requireAdmin(request);
    if (adminAuth instanceof NextResponse) return adminAuth;

    const actingStaff = adminAuth.auth.staff;
    const actingUser = adminAuth.auth.user;
    const body = await request.json();
    const { action, category, details, affectedRecordId } = body;

    if (!action || !details) {
      return NextResponse.json(
        { success: false, error: "Action and details are required to log an audit entry." },
        { status: 400 }
      );
    }

    const newLog = await logAuditAction({
      user: actingStaff?.fullName || actingUser?.email || "Administrator",
      userEmail: actingStaff?.email || actingUser?.email || "admin@nextgendma.com",
      action,
      category: category || "System",
      details,
      affectedRecordId,
    });
    revalidatePath("/");

    return NextResponse.json({
      success: true,
      log: newLog,
    });
  } catch (error: any) {
    console.error("Error creating audit log entry:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to create audit log." },
      { status: 500 }
    );
  }
}
