import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

import Dashboard from "@/components/Dashboard";

type QueryError = {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
};

function describeQueryError(error: QueryError | null, table: string) {
  if (!error) return null;
  // PGRST205 means PostgREST cannot find the table in its exposed-schema cache.
  // The table may be absent, outside the exposed schema, or awaiting a cache reload.
  const missingTable =
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /relation .* does not exist/i.test(error.message || "") ||
    /could not find the table .* in the schema cache/i.test(error.message || "");
  const permissionDenied = error.code === "42501" || error.code === "PGRST301";
  return {
    table,
    code: error.code || "UNKNOWN",
    message: error.message || "No error message was returned by Supabase.",
    details: error.details || "",
    hint: error.hint || "",
    missingTable,
    permissionDenied,
  };
}

export default async function Home() {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError) {
    console.warn("CRM authentication lookup failed:", {
      code: authError.code,
      message: authError.message,
    });
  }

  if (!user) {
    redirect("/login");
  }

  const {
    data: profile,
    error: profileError,
  } = await supabase
    .from("profiles")
    .select("username,role,full_name")
    .eq("id", user.id)
    .single();

  if (profileError) {
    console.warn("CRM profile lookup failed:", {
      code: profileError.code,
      message: profileError.message,
      details: profileError.details,
      hint: profileError.hint,
    });
  }

  if (!profile) {
    return (
      <main className="shell">
        <div className="notice">
          Your account is not configured yet. Ask an administrator
          to activate your staff profile.
        </div>
      </main>
    );
  }

  const today = new Date();
  const start = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate()
  ).toISOString();

  const { count: assigned } = await supabase
    .from("students")
    .select("*", { count: "exact", head: true })
    .eq("assigned_to", user.id);

  const { count: totalCalls } = await supabase
    .from("call_logs")
    .select("*", { count: "exact", head: true })
    .eq("staff_id", user.id);

  const { count: todayCalls } = await supabase
    .from("call_logs")
    .select("*", { count: "exact", head: true })
    .eq("staff_id", user.id)
    .gte("created_at", start);

  const { count: interested } = await supabase
    .from("students")
    .select("*", { count: "exact", head: true })
    .eq("assigned_to", user.id)
    .eq("status", "green");

  const { data: students, error: studentsError } = await supabase
    .from("students")
    .select(
      "id,full_name,phone,email,roll_number,college_name,assigned_to,status,student_level,intended_course,remarks,updated_at"
    )
    .eq("assigned_to", user.id)
    .order("updated_at", { ascending: false })
    .limit(250);

  if (studentsError) {
    console.warn("CRM students query failed:", {
      code: studentsError.code,
      message: studentsError.message,
      details: studentsError.details,
      hint: studentsError.hint,
    });
  }

  const { data: logs, error: logsError } = await supabase
    .from("call_logs")
    .select("id,created_at,status,remarks,student:students(full_name)")
    .eq("staff_id", user.id)
    .order("created_at", { ascending: false })
    .limit(8);

  if (logsError) {
    console.warn("CRM call logs query failed:", {
      code: logsError.code,
      message: logsError.message,
      details: logsError.details,
      hint: logsError.hint,
    });
  }

  const { data: staffProfiles, error: staffProfilesError } = await supabase
    .from("profiles")
    .select("id,username,full_name")
    .eq("role", "staff")
    .eq("active", true)
    .order("username");

  // Read every visible dataset row in pages; do not silently truncate large workbooks.
  const datasetRecords: any[] = [];
  let datasetRecordsError: any = null;
  const datasetPageSize = 1000;
  for (let offset = 0; ; offset += datasetPageSize) {
    const { data: pageRows, error } = await supabase
      .from("dataset_records")
      .select("id,dataset_id,row_data,assigned_to,status,student_level,intended_course,remarks,created_at,updated_at")
      .order("updated_at", { ascending: false })
      .range(offset, offset + datasetPageSize - 1);
    if (error) {
      datasetRecordsError = error;
      break;
    }
    datasetRecords.push(...(pageRows || []));
    if (!pageRows || pageRows.length < datasetPageSize) break;
  }

  const { data: datasets, error: datasetsError } = await supabase
    .from("datasets")
    .select("id,name,columns")
    .order("created_at", { ascending: false });

  const datasetErrors = [
    describeQueryError(datasetRecordsError, "dataset_records"),
    describeQueryError(datasetsError, "datasets"),
  ].filter((error): error is NonNullable<typeof error> => error !== null);

  if (datasetErrors.length) {
    console.warn("CRM dataset queries failed:", datasetErrors);
  }

  const datasetSetupError = datasetErrors.length
    ? {
        errors: datasetErrors,
        migrationRequired: datasetErrors.some((error) => error.missingTable),
        permissionIssue: datasetErrors.some((error) => error.permissionDenied),
      }
    : null;

  const datasetViews = (datasets || []).map((dataset: any) => ({
    ...dataset,
    records: (datasetRecords || []).filter(
      (record: any) => record.dataset_id === dataset.id
    ),
  }));

  // Load complete call history in pages. RLS scopes staff to their own logs and
  // allows admins to see all staff activity.
  const reportCalls: any[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data: pageRows, error } = await supabase
      .from("call_logs")
      .select("id,student_id,staff_id,staff_username,staff_name,status,student_level,intended_course,remarks,created_at,student:students(full_name,phone)")
      .order("created_at", { ascending: false })
      .range(offset, offset + 999);
    if (error) {
      console.warn("CRM call report query failed:", error.message);
      break;
    }
    reportCalls.push(...(pageRows || []).map((row: any) => ({ ...row, source: "student" })));
    if (!pageRows || pageRows.length < 1000) break;
  }

  for (let offset = 0; ; offset += 1000) {
    const { data: pageRows, error } = await supabase
      .from("dataset_call_logs")
      .select("id,record_id,staff_id,staff_username,staff_name,status,student_level,intended_course,remarks,created_at,record:dataset_records(row_data)")
      .order("created_at", { ascending: false })
      .range(offset, offset + 999);
    if (error) {
      console.warn("CRM workbook call report query failed:", error.message);
      break;
    }
    reportCalls.push(...(pageRows || []).map((row: any) => ({ ...row, source: "workbook" })));
    if (!pageRows || pageRows.length < 1000) break;
  }
  reportCalls.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  // These rows are used for current assigned-work totals; record values are never
  // inferred from call-log counts.
  const reportAssignments: any[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data: pageRows, error } = await supabase
      .from("students")
      .select("id,full_name,phone,assigned_to,status,student_level,intended_course")
      .order("created_at", { ascending: false })
      .range(offset, offset + 999);
    if (error) {
      console.warn("CRM student assignment report query failed:", error.message);
      break;
    }
    reportAssignments.push(...(pageRows || []).map((row: any) => ({ ...row, source: "student" })));
    if (!pageRows || pageRows.length < 1000) break;
  }
  reportAssignments.push(...(datasetRecords || []).map((row: any) => ({ ...row, source: "workbook" })));

  return (
    <Dashboard
      profile={profile}
      userId={user.id}
      isAdmin={profile.role === "admin"}
      reportData={{ calls: reportCalls, assignments: reportAssignments }}
      stats={{
        assigned: assigned || 0,
        totalCalls: totalCalls || 0,
        todayCalls: todayCalls || 0,
        interested: interested || 0,
      }}
      students={students || []}
      recentLogs={logs || []}
      datasets={datasetViews}
      staff={staffProfiles || []}
      datasetSetupError={datasetSetupError}
    />
  );
}
