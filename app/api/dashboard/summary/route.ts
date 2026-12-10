import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

function zoneOf(row:any){const key=Object.keys(row.row_data||{}).find(k=>/^(zone|status)$/i.test(k.trim()));const rowZone=String(row.row_data?.[key||""]??"").trim();return (rowZone||String(row.status||"")).toLowerCase().trim();}
export async function GET(){
 const supabase=await createClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const {data:profile}=await supabase.from("profiles").select("role,active").eq("id",user.id).single();
 if(!profile?.active)return NextResponse.json({error:"Active account required."},{status:403});
 const [{data:staff,error:staffError}]=await Promise.all([
  supabase.from("profiles").select("id,username,full_name").eq("role","staff").eq("active",true).order("username")
 ]);
 if(staffError)return NextResponse.json({error:staffError.message},{status:500});
 const {count:recordCount,error:countError}=await supabase.from("dataset_records").select("id",{count:"exact",head:true});
 if(countError)return NextResponse.json({error:countError.message},{status:500});
 const offsets=Array.from({length:Math.ceil((recordCount||0)/1000)},(_,index)=>index*1000);
 const pages=await Promise.all(offsets.map(offset=>supabase.from("dataset_records").select("id,assigned_to,status,student_level,intended_course,remarks,row_data").order("updated_at",{ascending:false}).range(offset,offset+999)));
 const pageError=pages.find(page=>page.error)?.error;
 if(pageError)return NextResponse.json({error:pageError.message},{status:500});
 const records=pages.flatMap(page=>page.data||[]);
 const counts={assigned:0,unassigned:0,updated:0,interested:0,red:0,yellow:0,green:0,black:0,cnr:0};
 const staffBreakdown=(staff||[]).map(member=>({id:member.id,username:member.username,full_name:member.full_name,total:0,red:0,yellow:0,green:0,black:0,untouched:0}));
 const staffMap=new Map(staffBreakdown.map(row=>[row.id,row]));
 for(const row of records){
  const zone=zoneOf(row);
  if(row.assigned_to)counts.assigned++;else counts.unassigned++;
  const gradeKey=Object.keys(row.row_data||{}).find(k=>/^(grade|class|student level)$/i.test(k.trim()));
  const courseKey=Object.keys(row.row_data||{}).find(k=>/^(course|intended course)$/i.test(k.trim()));
  const remarksKey=Object.keys(row.row_data||{}).find(k=>/^remarks?$/i.test(k.trim()));
  if(zone||row.remarks||row.student_level||row.intended_course||row.row_data?.[gradeKey||""]||row.row_data?.[courseKey||""]||row.row_data?.[remarksKey||""])counts.updated++;
  if(zone==="green")counts.interested++;
  if(["red","yellow","green","black","cnr"].includes(zone))(counts as any)[zone]++;
  const member=staffMap.get(row.assigned_to);
  if(member){member.total++;if(["red","yellow","green","black"].includes(zone))(member as any)[zone]++;else if(!zone)member.untouched++;}
 }
 return NextResponse.json({counts,staffBreakdown});
}
