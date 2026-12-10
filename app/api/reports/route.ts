import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

async function readAll(supabase:any,table:string,fields:string,orderBy:string){
 const {count,error:countError}=await supabase.from(table).select("id",{count:"exact",head:true});
 if(countError)throw new Error(countError.message);
 const offsets=Array.from({length:Math.ceil((count||0)/1000)},(_,index)=>index*1000);
 const pages=await Promise.all(offsets.map(offset=>supabase.from(table).select(fields).order(orderBy,{ascending:false}).range(offset,offset+999)));
 const failed=pages.find(page=>page.error)?.error;
 if(failed)throw new Error(failed.message);
 return pages.flatMap(page=>page.data||[]);
}
export async function GET(){
 const supabase=await createClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const {data:profile}=await supabase.from("profiles").select("role,active").eq("id",user.id).single();
 if(!profile?.active)return NextResponse.json({error:"Active account required."},{status:403});
 try{
  const [studentCalls,workbookCalls,students,records]=await Promise.all([
   readAll(supabase,"call_logs","staff_id,status,student_level,intended_course,created_at","created_at"),
   readAll(supabase,"dataset_call_logs","staff_id,status,student_level,intended_course,created_at,record:dataset_records(row_data)","created_at"),
   readAll(supabase,"students","assigned_to,status,student_level,intended_course","created_at"),
   readAll(supabase,"dataset_records","assigned_to,status,student_level,intended_course,row_data","updated_at")
  ]);
  const calls=[...studentCalls.map(row=>({...row,source:"student"})),...workbookCalls.map(row=>{const rowData=row.record?.row_data||{};const gradeKey=Object.keys(rowData).find(key=>/^(grade|class|student level)$/i.test(key.trim()));const courseKey=Object.keys(rowData).find(key=>/^(course|intended course)$/i.test(key.trim()));const {record,...safeRow}=row;return {...safeRow,student_level:safeRow.student_level||rowData[gradeKey||""]||null,intended_course:safeRow.intended_course||rowData[courseKey||""]||null,source:"workbook"};})].sort((a,b)=>new Date(b.created_at).getTime()-new Date(a.created_at).getTime());
  const assignments=[...students.map(row=>({...row,source:"student"})),...records.map(row=>{const safeRowData=Object.fromEntries(Object.entries(row.row_data||{}).filter(([key])=>/^(grade|class|student level|course|intended course|zone|status)$/i.test(key.trim())));return {...row,row_data:safeRowData,source:"workbook"};})];
  return NextResponse.json({calls,assignments});
 }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Could not load reports."},{status:500});}
}
