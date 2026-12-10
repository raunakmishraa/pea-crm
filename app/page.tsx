import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import Dashboard from "@/components/Dashboard";

type QueryError={code?:string;message?:string;details?:string;hint?:string};
function describeQueryError(error:QueryError|null,table:string){
 if(!error)return null;
 const missingTable=error.code==="42P01"||error.code==="PGRST205"||/relation .* does not exist/i.test(error.message||"")||/could not find the table .* in the schema cache/i.test(error.message||"");
 const permissionDenied=error.code==="42501"||error.code==="PGRST301";
 return {table,code:error.code||"UNKNOWN",message:error.message||"No error message was returned by Supabase.",details:error.details||"",hint:error.hint||"",missingTable,permissionDenied};
}
export default async function Home(){
 const supabase=await createClient();
 const {data:{user},error:authError}=await supabase.auth.getUser();
 if(authError)console.warn("CRM authentication lookup failed:",{code:authError.code,message:authError.message});
 if(!user)redirect("/login");
 const {data:profile,error:profileError}=await supabase.from("profiles").select("username,role,full_name").eq("id",user.id).single();
 if(profileError)console.warn("CRM profile lookup failed:",{code:profileError.code,message:profileError.message,details:profileError.details,hint:profileError.hint});
 if(!profile)return <main className="shell"><div className="notice">Your account is not configured yet. Ask an administrator to activate your staff profile.</div></main>;
 const today=new Date();const start=new Date(today.getFullYear(),today.getMonth(),today.getDate()).toISOString();
 // Keep the first server render lean: run independent, small queries concurrently.
 const [assignedResult,totalCallsResult,todayCallsResult,interestedResult,studentsResult,logsResult,staffResult,datasetsResult]=await Promise.all([
  supabase.from("students").select("*",{count:"exact",head:true}).eq("assigned_to",user.id),
  supabase.from("call_logs").select("*",{count:"exact",head:true}).eq("staff_id",user.id),
  supabase.from("call_logs").select("*",{count:"exact",head:true}).eq("staff_id",user.id).gte("created_at",start),
  supabase.from("students").select("*",{count:"exact",head:true}).eq("assigned_to",user.id).eq("status","green"),
  supabase.from("students").select("id,full_name,phone,email,roll_number,college_name,assigned_to,status,student_level,intended_course,remarks,updated_at").eq("assigned_to",user.id).order("updated_at",{ascending:false}).limit(250),
  supabase.from("call_logs").select("id,created_at,status,remarks,student:students(full_name)").eq("staff_id",user.id).order("created_at",{ascending:false}).limit(8),
  supabase.from("profiles").select("id,username,full_name").eq("role","staff").eq("active",true).order("username"),
  supabase.from("datasets").select("id,name,columns").order("created_at",{ascending:false})
 ]);
 if(studentsResult.error)console.warn("CRM students query failed:",studentsResult.error.message);
 if(logsResult.error)console.warn("CRM call logs query failed:",logsResult.error.message);
 if(staffResult.error)console.warn("CRM staff query failed:",staffResult.error.message);
 const datasetError=describeQueryError(datasetsResult.error,"datasets");
 const datasetSetupError=datasetError?{errors:[datasetError],migrationRequired:datasetError.missingTable,permissionIssue:datasetError.permissionDenied}:null;
 return <Dashboard profile={profile} userId={user.id} isAdmin={profile.role==="admin"} reportData={{calls:[],assignments:[]}} reportDataLoaded={false}
  stats={{assigned:assignedResult.count||0,totalCalls:totalCallsResult.count||0,todayCalls:todayCallsResult.count||0,interested:interestedResult.count||0}}
  students={studentsResult.data||[]} recentLogs={logsResult.data||[]} datasets={(datasetsResult.data||[]).map((dataset:any)=>({...dataset,records:[]}))}
  staff={staffResult.data||[]} datasetSetupError={datasetSetupError}/>;
}
