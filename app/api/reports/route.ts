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
   readAll(supabase,"call_logs","id,student_id,staff_id,staff_username,staff_name,status,student_level,intended_course,remarks,created_at,student:students(full_name,phone)","created_at"),
   readAll(supabase,"dataset_call_logs","id,record_id,staff_id,staff_username,staff_name,status,student_level,intended_course,remarks,created_at,record:dataset_records(row_data)","created_at"),
   readAll(supabase,"students","id,full_name,phone,assigned_to,status,student_level,intended_course","created_at"),
   readAll(supabase,"dataset_records","id,dataset_id,row_data,assigned_to,status,student_level,intended_course,remarks","updated_at")
  ]);
  const calls=[...studentCalls.map(row=>({...row,source:"student"})),...workbookCalls.map(row=>({...row,source:"workbook"}))].sort((a,b)=>new Date(b.created_at).getTime()-new Date(a.created_at).getTime());
  const assignments=[...students.map(row=>({...row,source:"student"})),...records.map(row=>({...row,source:"workbook"}))];
  return NextResponse.json({calls,assignments});
 }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Could not load reports."},{status:500});}
}
