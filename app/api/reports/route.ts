import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

async function readAll(queryFactory:()=>any){
 const rows:any[]=[];
 for(let offset=0;;offset+=1000){
  const {data,error}=await queryFactory().range(offset,offset+999);
  if(error)throw new Error(error.message);
  rows.push(...(data||[]));
  if(!data||data.length<1000)break;
 }
 return rows;
}
export async function GET(){
 const supabase=await createClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const {data:profile}=await supabase.from("profiles").select("role,active").eq("id",user.id).single();
 if(!profile?.active)return NextResponse.json({error:"Active account required."},{status:403});
 try{
  const [studentCalls,workbookCalls,students,records]=await Promise.all([
   readAll(()=>supabase.from("call_logs").select("id,student_id,staff_id,staff_username,staff_name,status,student_level,intended_course,remarks,created_at,student:students(full_name,phone)").order("created_at",{ascending:false})),
   readAll(()=>supabase.from("dataset_call_logs").select("id,record_id,staff_id,staff_username,staff_name,status,student_level,intended_course,remarks,created_at,record:dataset_records(row_data)").order("created_at",{ascending:false})),
   readAll(()=>supabase.from("students").select("id,full_name,phone,assigned_to,status,student_level,intended_course").order("created_at",{ascending:false})),
   readAll(()=>supabase.from("dataset_records").select("id,dataset_id,row_data,assigned_to,status,student_level,intended_course,remarks").order("updated_at",{ascending:false}))
  ]);
  const calls=[...studentCalls.map(row=>({...row,source:"student"})),...workbookCalls.map(row=>({...row,source:"workbook"}))].sort((a,b)=>new Date(b.created_at).getTime()-new Date(a.created_at).getTime());
  const assignments=[...students.map(row=>({...row,source:"student"})),...records.map(row=>({...row,source:"workbook"}))];
  return NextResponse.json({calls,assignments});
 }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Could not load reports."},{status:500});}
}
