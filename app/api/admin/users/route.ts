import { NextResponse } from "next/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role,active")
      .eq("id", user.id)
      .single();

    if (profileError || profile?.role !== "admin" || !profile.active) {
      return NextResponse.json({ error: "Administrator access required." }, { status: 403 });
    }

    const body = await request.json();
    const email = String(body.email || "").trim().toLowerCase();
    const username = String(body.username || "").trim();
    const fullName = String(body.full_name || "").trim();
    const password = String(body.password || "");

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !username || !fullName) {
      return NextResponse.json(
        { error: "Enter a valid email, username, and full name." },
        { status: 400 }
      );
    }

    if (password.length < 8) {
      return NextResponse.json(
        { error: "Password must contain at least 8 characters." },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json(
        { error: "Server setup is missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY." },
        { status: 500 }
      );
    }

    const adminClient = createSupabaseClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Create a confirmed account directly. This does not send an invitation or confirmation email.
    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, username },
    });

    if (createError || !created.user) {
      return NextResponse.json(
        { error: createError?.message || "Could not create staff account." },
        { status: 400 }
      );
    }

    // Use a narrowly scoped SECURITY DEFINER RPC for profile creation.
    // The database function is executable only by service_role and validates the
    // requested profile values; no broad authenticated INSERT grant is needed.
    const { error: insertError } = await adminClient.rpc("create_staff_profile", {
      p_user_id: created.user.id,
      p_username: username,
      p_full_name: fullName,
    });

    if (insertError) {
      await adminClient.auth.admin.deleteUser(created.user.id);
      console.error("Staff profile insert failed:", {
        code: insertError.code,
        message: insertError.message,
        details: insertError.details,
        hint: insertError.hint,
      });
      return NextResponse.json(
        { error: `Staff account could not be completed because the profile could not be created: ${insertError.message}. Apply supabase/create_staff_profile_function.sql and verify the service-role key is configured.` },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Staff account created. Give the staff member their login email and password securely.",
      login: { email, username },
    });
  } catch (error) {
    console.error("Staff account creation failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unexpected server error." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role,active")
      .eq("id", user.id)
      .single();

    if (profileError || profile?.role !== "admin" || !profile.active) {
      return NextResponse.json({ error: "Administrator access required." }, { status: 403 });
    }

    const body = await request.json();
    const userId = String(body.user_id || "").trim();
    if (!userId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
      return NextResponse.json({ error: "A valid staff user ID is required." }, { status: 400 });
    }
    if (userId === user.id) {
      return NextResponse.json({ error: "You cannot delete your own administrator account." }, { status: 400 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json(
        { error: "Server setup is missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY." },
        { status: 500 }
      );
    }

    const adminClient = createSupabaseClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: deletion, error: deleteError } = await adminClient.rpc("delete_staff_user", {
      p_user_id: userId,
    });

    if (deleteError) {
      console.error("Staff deletion RPC failed:", {
        code: deleteError.code,
        message: deleteError.message,
        details: deleteError.details,
        hint: deleteError.hint,
      });
      return NextResponse.json(
        { error: `Could not delete staff account: ${deleteError.message}. Run the latest supabase/delete_staff_user.sql migration in this Supabase project, then retry.` },
        { status: 500 }
      );
    }

    // Verify the Auth account is gone before telling the dashboard it succeeded.
    const { data: remainingProfile, error: verifyError } = await adminClient
      .from("profiles")
      .select("id")
      .eq("id", userId)
      .maybeSingle();
    if (verifyError || remainingProfile) {
      return NextResponse.json(
        { error: verifyError?.message || "The account still exists after the deletion operation. No success was reported." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `Staff account deleted. ${Number(deletion?.unassigned_students || 0) + Number(deletion?.unassigned_workbook_records || 0)} record(s) are now unassigned; their statuses, remarks, workbook values and call history were preserved.`,
      unassigned_students: deletion?.unassigned_students || 0,
      unassigned_workbook_records: deletion?.unassigned_workbook_records || 0,
    });
  } catch (error) {
    console.error("Staff account deletion failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unexpected server error." },
      { status: 500 }
    );
  }
}
