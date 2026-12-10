 "use client";
import { useEffect,useMemo,useState } from "react";
import { createClient } from "@/lib/supabase/client";
type Student={id:string;full_name:string|null;phone:string|null;email:string|null;roll_number:string|null;college_name:string|null;assigned_to:string|null;status:string|null;student_level:string|null;intended_course:string|null;remarks:string|null;updated_at:string};
const statuses=[["red","Not interested"],["yellow","May be interested"],["green","Interested"],["black","Completely not interested"],["cnr","CNR"]];
const reportStatusKeys=["red","yellow","green","black","cnr"];
function reportLevel(value:any){const raw=value&&typeof value==="object"?(value.student_level||Object.entries(value.row_data||{}).find(([key])=>/^(grade|class|student level)$/i.test(key.trim()))?.[1]):value;const v=String(raw||"").toLowerCase().replace(/^class\s+/,"").trim();return v==="dropper"||v==="droppers"?"droppers":v==="11"||v==="12"?v:"others";}
function reportCourse(value:any){const raw=value&&typeof value==="object"?(value.intended_course||Object.entries(value.row_data||{}).find(([key])=>/^(course|intended course)$/i.test(key.trim()))?.[1]):value;const v=String(raw||"").toLowerCase().trim();return ["medical","engineering","csit"].includes(v)?v:"others";}
function reportZone(value:any){const raw=value&&typeof value==="object"?(Object.entries(value.row_data||{}).find(([key])=>/^(zone|status)$/i.test(key.trim()))?.[1]??value.status):value;return String(raw||"").toLowerCase().trim();}
function dateKey(date:Date){return [date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");}
function mondayStart(date:Date){const d=new Date(date.getFullYear(),date.getMonth(),date.getDate());d.setDate(d.getDate()-((d.getDay()+6)%7));return d;}
function groupCallsBy(rows:any[],keyFn:(date:Date)=>string){const map=new Map<string,number>();for(const row of rows){const d=new Date(row.created_at);if(!Number.isNaN(d.getTime())){const key=keyFn(d);map.set(key,(map.get(key)||0)+1);}}return Array.from(map,([label,calls])=>({label,calls})).sort((a,b)=>a.label.localeCompare(b.label));}
export default function Dashboard({profile,userId,isAdmin,stats,students:initial,recentLogs,datasets=[],staff=[],reportData={calls:[],assignments:[]},reportDataLoaded=false,datasetSetupError=null}:{profile:any;userId:string;isAdmin:boolean;stats:any;students:Student[];recentLogs:any[];datasets?:any[];staff?:{id:string;username:string;full_name:string|null}[];reportData?:{calls:any[];assignments:any[]};reportDataLoaded?:boolean;datasetSetupError?:{errors:Array<{table:string;code:string;message:string;details:string;hint:string;missingTable:boolean;permissionDenied:boolean}>;migrationRequired:boolean;permissionIssue:boolean}|null}){
 const [datasetFilter,setDatasetFilter]=useState({grade:"",course:"",zone:"",remarks:""}); const [dashboardSummary,setDashboardSummary]=useState<any>(null); const [reportsLoaded,setReportsLoaded]=useState(reportDataLoaded); const [reportsLoading,setReportsLoading]=useState(false);
 const [students,setStudents]=useState(initial); const [staffMembers,setStaffMembers]=useState(staff); const [reportCalls,setReportCalls]=useState(reportData.calls||[]); const [reportAssignments,setReportAssignments]=useState(reportData.assignments||[]); const [reportDataReady,setReportDataReady]=useState(reportDataLoaded); const [reportsLoading,setReportsLoading]=useState(false); const [recordsLoaded,setRecordsLoaded]=useState(false); const [deletingStaff,setDeletingStaff]=useState<string[]>([]); const [recentActivity,setRecentActivity]=useState(recentLogs); const [search,setSearch]=useState(""); const [mobileNavOpen,setMobileNavOpen]=useState(false); const [workbookNavOpen,setWorkbookNavOpen]=useState(false); const [view,setView]=useState<"dashboard"|"reports"|"workbooks"|"team">("dashboard"); const [hydrated,setHydrated]=useState(false); const [minimizedBooks,setMinimizedBooks]=useState<string[]>(()=>datasets.map((dataset:any)=>dataset.id)); const [selectedWorkbookId,setSelectedWorkbookId]=useState<string|null>(null); const [liveDatasets,setLiveDatasets]=useState(datasets); const [assigningRecords,setAssigningRecords]=useState<string[]>([]); const [selectedRecordIds,setSelectedRecordIds]=useState<string[]>([]); const [bulkAssignee,setBulkAssignee]=useState(""); const [bulkAssigning,setBulkAssigning]=useState(false); const [deletingDatasets,setDeletingDatasets]=useState<string[]>([]); const [selected,setSelected]=useState<Student|null>(null); const [saving,setSaving]=useState(false); const [msg,setMsg]=useState(""); const [creatingUser,setCreatingUser]=useState(false); const [userMsg,setUserMsg]=useState("");
 const supabase=createClient();
 useEffect(()=>{
  const channel=supabase.channel("workbook-live-updates")
   .on("postgres_changes",{event:"*",schema:"public",table:"datasets"},payload=>{
    const changed=(payload.new||payload.old) as any;
    if(payload.eventType==="DELETE"){setSelectedWorkbookId(prev=>prev===changed?.id?null:prev);setLiveDatasets(prev=>{const removed=prev.find((ds:any)=>ds.id===changed?.id);const removedIds=new Set((removed?.records||[]).map((r:any)=>r.id));setSelectedRecordIds(ids=>ids.filter(id=>!removedIds.has(id)));return prev.filter(ds=>ds.id!==changed?.id);});return;}
    if(payload.eventType==="INSERT"){setLiveDatasets(prev=>prev.some(ds=>ds.id===changed.id)?prev:[{...changed,records:[]},...prev]);return;}
    setLiveDatasets(prev=>prev.map(ds=>ds.id===changed.id?{...ds,...changed}:ds));
   })
   .on("postgres_changes",{event:"*",schema:"public",table:"dataset_records"},payload=>{
    const record=(payload.new||payload.old) as any;
    if(!record?.id)return;
    setReportAssignments(prev=>payload.eventType==="DELETE"?prev.filter(row=>row.id!==record.id):prev.some(row=>row.id===record.id)?prev.map(row=>row.id===record.id?{...row,...record,source:"workbook"}:row):[{...record,source:"workbook"},...prev]);
    setLiveDatasets(prev=>{
     const found=prev.some(ds=>ds.id===record.dataset_id);
     if(!found&&payload.eventType!=="DELETE")return [...prev,{id:record.dataset_id,name:"Loading workbook…",columns:[],records:[payload.new]}];
     return prev.map(ds=>{
      if(ds.id!==record.dataset_id)return ds;
      if(payload.eventType==="DELETE")return {...ds,records:(ds.records||[]).filter((r:any)=>r.id!==record.id)};
      const exists=(ds.records||[]).some((r:any)=>r.id===record.id);
      return {...ds,records:exists?(ds.records||[]).map((r:any)=>r.id===record.id?{...r,...payload.new}:r):[...(ds.records||[]),payload.new]};
     });
    });
    if(payload.eventType!=="DELETE")void supabase.from("datasets").select("id,name,columns").eq("id",record.dataset_id).maybeSingle().then(({data}:any)=>{if(data)setLiveDatasets(prev=>prev.map(ds=>ds.id===data.id?{...ds,...data}:ds));});
    fetch("/api/dashboard/summary",{cache:"no-store"}).then(response=>response.ok?response.json():null).then(data=>{if(data)setDashboardSummary(data);}).catch(()=>{});
   })
   .on("postgres_changes",{event:"*",schema:"public",table:"students"},payload=>{
    const changed=(payload.new||payload.old) as any;
    if(changed?.id){setReportAssignments(prev=>payload.eventType==="DELETE"?prev.filter(row=>row.id!==changed.id):prev.some(row=>row.id===changed.id)?prev.map(row=>row.id===changed.id?{...row,...changed,source:"student"}:row):[{...changed,source:"student"},...prev]);}
   })
   .on("postgres_changes",{event:"*",schema:"public",table:"profiles"},payload=>{
    const changed=(payload.new||payload.old) as any;
    if(payload.eventType==="DELETE"){setStaffMembers(prev=>prev.filter(member=>member.id!==changed?.id));return;}
    if(changed?.role==="staff"&&changed?.active!==false){setStaffMembers(prev=>prev.some(member=>member.id===changed.id)?prev.map(member=>member.id===changed.id?{...member,...changed}:member):[...prev,{id:changed.id,username:changed.username,full_name:changed.full_name}]);}
   })
   .on("postgres_changes",{event:"*",schema:"public",table:"call_logs"},payload=>{
    const changed=(payload.new||payload.old) as any;
    if(changed?.id){setReportCalls(prev=>payload.eventType==="DELETE"?prev.filter(row=>row.id!==changed.id):prev.some(row=>row.id===changed.id)?prev.map(row=>row.id===changed.id?{...row,...changed,source:"student"}:row):[{...changed,source:"student"},...prev]);}
   })
   .on("postgres_changes",{event:"*",schema:"public",table:"dataset_call_logs"},payload=>{
    const changed=(payload.new||payload.old) as any;
    if(changed?.id){setReportCalls(prev=>payload.eventType==="DELETE"?prev.filter(row=>row.id!==changed.id):prev.some(row=>row.id===changed.id)?prev.map(row=>row.id===changed.id?{...row,...changed,source:"workbook"}:row):[{...changed,source:"workbook"},...prev]);}
   })
   .on("postgres_changes",{event:"*",schema:"public",table:"call_logs"},async()=>{
    const {data:{user}}=await supabase.auth.getUser();
    if(!user)return;
    const {data,error}=await supabase.from("call_logs").select("id,created_at,status,remarks,student:students(full_name)").eq("staff_id",user.id).order("created_at",{ascending:false}).limit(8);
    if(!error&&data)setRecentActivity(data as any[]);
   }).subscribe();
  return ()=>{void supabase.removeChannel(channel);};
 },[]);
 useEffect(()=>{if(!selectedWorkbookId)return;const current=liveDatasets.find((ds:any)=>ds.id===selectedWorkbookId);if(!current||current.records?.length)return;let active=true;supabase.from("dataset_records").select("id,dataset_id,row_data,assigned_to,status,student_level,intended_course,remarks,created_at,updated_at").eq("dataset_id",selectedWorkbookId).order("updated_at",{ascending:false}).then(({data,error}:any)=>{if(!active)return;if(error)setMsg("Could not load workbook: "+error.message);else setLiveDatasets(prev=>prev.map(ds=>ds.id===selectedWorkbookId?{...ds,records:data||[]}:ds));});return()=>{active=false;};},[selectedWorkbookId]);
 useEffect(()=>{setHydrated(true);},[]);
 useEffect(()=>{
  let active=true;
  const loadRecords=async()=>{
   const rows:any[]=[];
   for(let offset=0;;offset+=1000){
    const {data,error}=await supabase.from("dataset_records").select("id,dataset_id,row_data,assigned_to,status,student_level,intended_course,remarks,created_at,updated_at").order("updated_at",{ascending:false}).range(offset,offset+999);
    if(error){if(active)setMsg("Workbook metrics could not be loaded: "+error.message);break;}
    rows.push(...(data||[]));if(!data||data.length<1000)break;
   }
   if(!active)return;
   const grouped=new Map<string,any[]>();
   rows.forEach(row=>{const list=grouped.get(row.dataset_id)||[];list.push(row);grouped.set(row.dataset_id,list);});
   setLiveDatasets(prev=>prev.map(ds=>{const current=new Map((ds.records||[]).map((row:any)=>[row.id,row]));return {...ds,records:(grouped.get(ds.id)||[]).map(row=>({...row,...(current.get(row.id)||{})}))};}));
   setReportAssignments(prev=>[...prev.filter(row=>row.source!=="workbook"),...rows.map(row=>({...row,source:"workbook"}))]);
   setRecordsLoaded(true);
  };
  void loadRecords();
  return()=>{active=false;};
 },[]);
 useEffect(()=>{
  if(view!=="reports"||reportDataReady)return;
  let active=true;
  const loadReports=async()=>{
   setReportsLoading(true);const calls:any[]=[];
   for(const table of ["call_logs","dataset_call_logs"]){
    for(let offset=0;;offset+=1000){
     const fields=table==="call_logs"?"id,student_id,staff_id,staff_username,staff_name,status,student_level,intended_course,remarks,created_at,student:students(full_name,phone)":"id,record_id,staff_id,staff_username,staff_name,status,student_level,intended_course,remarks,created_at,record:dataset_records(row_data)";
     const {data,error}=await supabase.from(table).select(fields).order("created_at",{ascending:false}).range(offset,offset+999);
     if(error){if(active)setMsg("Call report data could not be loaded: "+error.message);break;}
     calls.push(...(data||[]).map((row:any)=>({...row,source:table==="call_logs"?"student":"workbook"})));
     if(!data||data.length<1000)break;
    }
   }
   const assignments:any[]=[];
   for(let offset=0;;offset+=1000){
    const {data,error}=await supabase.from("students").select("id,full_name,phone,assigned_to,status,student_level,intended_course").order("created_at",{ascending:false}).range(offset,offset+999);
    if(error){if(active)setMsg("Student assignment metrics could not be loaded: "+error.message);break;}
    assignments.push(...(data||[]).map((row:any)=>({...row,source:"student"})));
    if(!data||data.length<1000)break;
   }
   if(!active)return;
   const workbookRows=liveDatasets.flatMap((ds:any)=>(ds.records||[]).map((row:any)=>({...row,source:"workbook"})));
   setReportCalls(calls.sort((a,b)=>new Date(b.created_at).getTime()-new Date(a.created_at).getTime()));
   setReportAssignments([...assignments,...workbookRows]);setReportDataReady(true);setReportsLoading(false);
  };
  void loadReports();
  return()=>{active=false;};
 },[view,reportDataReady]);
 useEffect(()=>{let active=true;fetch("/api/dashboard/summary",{cache:"no-store"}).then(async response=>{if(!response.ok)throw new Error((await response.json()).error||"Could not load dashboard metrics.");return response.json();}).then(data=>{if(active)setDashboardSummary(data);}).catch(error=>console.error("Dashboard metrics unavailable:",error));return()=>{active=false;};},[]);
 useEffect(()=>{if((view!=="reports"&&view!=="team")||reportsLoaded||reportsLoading)return;setReportsLoading(true);fetch("/api/reports",{cache:"no-store"}).then(async response=>{if(!response.ok)throw new Error((await response.json()).error||"Could not load reports.");return response.json();}).then(data=>{setReportCalls(data.calls||[]);setReportAssignments(data.assignments||[]);setReportsLoaded(true);}).catch(error=>setMsg("Reports could not be loaded: "+error.message)).finally(()=>setReportsLoading(false));},[view,reportsLoaded]);
 useEffect(()=>{const syncView=()=>{const path=window.location.pathname;const query=new URLSearchParams(window.location.search);const next=path==="/reports"||query.get("view")==="reports"?"reports":path==="/workbooks"||query.get("view")==="workbooks"?"workbooks":path==="/team"||query.get("view")==="team"?"team":"dashboard";setView(next);const datasetId=query.get("dataset");if(datasetId)setSelectedWorkbookId(datasetId);};syncView();window.addEventListener("popstate",syncView);return()=>window.removeEventListener("popstate",syncView);},[]);
 const workbookRecords=useMemo(()=>liveDatasets.flatMap((ds:any)=>ds.records||[]),[liveDatasets]);
 const assignedCount=dashboardSummary?.counts?.assigned??workbookRecords.filter((r:any)=>r.assigned_to).length;
 const unassignedCount=dashboardSummary?.counts?.unassigned??(workbookRecords.length-workbookRecords.filter((r:any)=>r.assigned_to).length);
 const updatedCount=dashboardSummary?.counts?.updated??workbookRecords.filter((r:any)=>reportZone(r)||r.remarks||r.student_level||r.intended_course).length;
 const interestedCount=dashboardSummary?.counts?.interested??workbookRecords.filter((r:any)=>reportZone(r)==="green").length;
 const staffBreakdown=staffMembers.map(member=>{
  const summaryRow=dashboardSummary?.staffBreakdown?.find((row:any)=>row.id===member.id);
  if(summaryRow)return summaryRow;
  const rows=workbookRecords.filter((r:any)=>r.assigned_to===member.id);
  const zones=rows.map((r:any)=>reportZone(r));
  return {...member,total:rows.length,red:zones.filter((z:string)=>z==="red").length,yellow:zones.filter((z:string)=>z==="yellow").length,green:zones.filter((z:string)=>z==="green").length,black:zones.filter((z:string)=>z==="black").length,untouched:zones.filter((z:string)=>!z).length};
 });
 useEffect(()=>{if(!recordsLoaded||!reportDataReady)return;setReportAssignments(prev=>[...prev.filter(row=>row.source!=="workbook"),...workbookRecords.map((row:any)=>({...row,source:"workbook"}))]);},[recordsLoaded,reportDataReady,workbookRecords]);
 const staffReports=useMemo(()=>staffMembers.map(member=>{
  const calls=reportCalls.filter(row=>row.staff_id===member.id);
  const assigned=reportAssignments.filter(row=>row.assigned_to===member.id);
  const now=new Date();const today=dateKey(now);const weekStart=mondayStart(now);const monthStart=new Date(now.getFullYear(),now.getMonth(),1);
  const inRange=(row:any,start:Date)=>new Date(row.created_at)>=start;
  const statusCounts=Object.fromEntries(reportStatusKeys.map(key=>[key,calls.filter(row=>String(row.status||"").toLowerCase()===key).length]));
  const levelCalls:Record<string,number>={ "11":0,"12":0,droppers:0,others:0 };const courseCalls:Record<string,number>={medical:0,engineering:0,csit:0,others:0};
  calls.forEach(row=>{levelCalls[reportLevel(row)]++;courseCalls[reportCourse(row)]++;});
  const assignedLevels:Record<string,number>={ "11":0,"12":0,droppers:0,others:0 };const assignedCourses:Record<string,number>={medical:0,engineering:0,csit:0,others:0};
  assigned.forEach(row=>{assignedLevels[reportLevel(row)]++;assignedCourses[reportCourse(row)]++;});
  return {...member,calls,assignedRows:assigned,totalAssigned:assigned.length,totalCalls:calls.length,todayCalls:calls.filter(row=>dateKey(new Date(row.created_at))===today).length,weekCalls:calls.filter(row=>inRange(row,weekStart)).length,monthCalls:calls.filter(row=>inRange(row,monthStart)).length,statusCounts,levelCalls,courseCalls,assignedLevels,assignedCourses};
 }),[staffMembers,reportCalls,reportAssignments]);
 const personalCalls=reportCalls.filter(row=>row.staff_id===userId);
 const personalAssigned=reportAssignments.filter(row=>row.assigned_to===userId);
 const dailyLabels=Array.from({length:7},(_,i)=>{const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-(6-i));return d;});
 const weeklyLabels=Array.from({length:4},(_,i)=>{const d=mondayStart(new Date());d.setDate(d.getDate()-(3-i)*7);return d;});
 const barsFor=(rows:any[],dates:Date[],kind:"day"|"week")=>dates.map(d=>{const end=new Date(d);if(kind==="day")end.setDate(end.getDate()+1);else end.setDate(end.getDate()+7);return {label:kind==="day"?d.toLocaleDateString(undefined,{weekday:"short"}):d.toLocaleDateString(undefined,{month:"short",day:"numeric"}),calls:rows.filter(row=>{const t=new Date(row.created_at);return t>=d&&t<end;}).length};});
 const maxBar=(bars:any[])=>Math.max(1,...bars.map(x=>x.calls));
 function renderBars(title:string,bars:any[]){const max=maxBar(bars);return <div className="report-chart"><div className="report-chart-title">{title}</div><div className="report-bars">{bars.map((bar:any,i:number)=><div className="report-bar-column" key={bar.label+i}><div className="report-bar-value">{bar.calls}</div><div className="report-bar-track"><div className="report-bar-fill" style={{height:(bar.calls/max*100)+"%"}}/></div><div className="report-bar-label">{bar.label}</div></div>)}</div></div>;}
  function downloadStaffReport(member:any){
   if(!isAdmin)return;
   const safe=(value:any)=>String(value??"").normalize("NFKD").replace(/[^\x20-\x7E]/g," ").replace(/([\\()])/g,"\\$1");
   const commands:string[]=[];
   const textAt=(x:number,y:number,size:number,value:any)=>commands.push("BT /F1 "+size+" Tf "+x+" "+y+" Td ("+safe(value)+") Tj ET");
   const rect=(x:number,y:number,w:number,h:number,gray=0.92)=>commands.push("q "+gray+" g "+x+" "+y+" "+w+" "+h+" re f Q");
   const barChart=(title:string,bars:any[],x:number,y:number,width:number)=>{
    textAt(x,y,11,title);const max=Math.max(1,...bars.map(row=>row.calls));const gap=7;const barWidth=(width-gap*Math.max(0,bars.length-1))/Math.max(1,bars.length);
    bars.forEach((bar:any,index:number)=>{const bx=x+index*(barWidth+gap);const height=Math.max(2,42*bar.calls/max);rect(bx,y-58,barWidth,44,0.94);commands.push("q 0.06 0.36 0.30 rg "+bx+" "+(y-58)+" "+Math.max(3,barWidth-2)+" "+height+" re f Q");textAt(bx,y-70,7,String(bar.label).slice(0,9));textAt(bx,y-48+height,7,bar.calls);});
   };
   const calls=member.calls||[];const assigned=member.assignedRows||[];const today=dateKey(new Date());const week=mondayStart(new Date());const month=new Date(new Date().getFullYear(),new Date().getMonth(),1);
   textAt(42,800,20,"PEA CRM - Staff performance report");textAt(42,780,11,"Staff: "+(member.full_name||member.username)+"  @"+member.username);textAt(42,764,8,"Generated: "+new Date().toLocaleString());
   const metrics=[["Assigned",assigned.length],["Today",calls.filter((r:any)=>dateKey(new Date(r.created_at))===today).length],["This week",calls.filter((r:any)=>new Date(r.created_at)>=week).length],["This month",calls.filter((r:any)=>new Date(r.created_at)>=month).length],["Total calls",calls.length]];
   metrics.forEach((metric:any,index:number)=>{const x=42+(index%3)*170;const y=730-Math.floor(index/3)*58;rect(x,y-18,150,42,0.95);textAt(x+9,y+7,8,metric[0]);textAt(x+9,y-9,16,metric[1]);});
   const callStatus=reportStatusKeys.map(key=>({label:key.toUpperCase(),calls:calls.filter((r:any)=>String(r.status||"").toLowerCase()===key).length}));
   const assignedStatus=reportStatusKeys.map(key=>({label:key.toUpperCase(),calls:assigned.filter((r:any)=>reportZone(r)===key).length}));
   const drawStatus=(title:string,rows:any[],y:number)=>{textAt(42,y,11,title);const max=Math.max(1,...rows.map(r=>r.calls));rows.forEach((row:any,index:number)=>{const yy=y-22-index*18;textAt(42,yy,8,row.label);rect(112,yy-2,235,7,0.93);commands.push("q 0.06 0.36 0.30 rg 112 "+(yy-2)+" "+Math.max(2,230*row.calls/max)+" 7 re f Q");textAt(360,yy,8,row.calls);});};
   drawStatus("Call outcomes",callStatus,600);drawStatus("Currently assigned by zone",assignedStatus,480);
   textAt(42,350,11,"Calls by grade");textAt(42,332,8,"Grade 11: "+(member.levelCalls?.["11"]||0));textAt(42,316,8,"Grade 12: "+(member.levelCalls?.["12"]||0));textAt(42,300,8,"Droppers: "+(member.levelCalls?.droppers||0));textAt(42,284,8,"Others: "+(member.levelCalls?.others||0));
   textAt(300,350,11,"Calls by course");textAt(300,332,8,"Medical: "+(member.courseCalls?.medical||0));textAt(300,316,8,"Engineering: "+(member.courseCalls?.engineering||0));textAt(300,300,8,"CSIT: "+(member.courseCalls?.csit||0));textAt(300,284,8,"Others: "+(member.courseCalls?.others||0));
   barChart("Daily calls - last 7 days",barsFor(calls,dailyLabels,"day"),42,245,235);barChart("Weekly calls - last 4 weeks",barsFor(calls,weeklyLabels,"week"),310,245,235);
   barChart("Monthly calls",groupCallsBy(calls,(d:Date)=>d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")).slice(-6),42,105,503);
   textAt(42,24,7,"Summary metrics only. No student names, phone numbers, remarks or individual records are included.");
   const stream=commands.join("\n");
   const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Length "+new TextEncoder().encode(stream).length+" >>\nstream\n"+stream+"\nendstream"];
   let pdf="%PDF-1.4\n";const offsets=[0];objects.forEach((object,index)=>{offsets.push(new TextEncoder().encode(pdf).length);pdf+=(index+1)+" 0 obj\n"+object+"\nendobj\n";});
   const xref=new TextEncoder().encode(pdf).length;pdf+="xref\n0 "+(objects.length+1)+"\n0000000000 65535 f \n";offsets.slice(1).forEach(offset=>{pdf+=String(offset).padStart(10,"0")+" 00000 n \n";});
   pdf+="trailer\n<< /Size "+(objects.length+1)+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF";
   const blob=new Blob([pdf],{type:"application/pdf"});const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download="staff-report-"+String(member.username||"staff").replace(/[^a-z0-9_-]/gi,"_")+".pdf";document.body.appendChild(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);
  }
 const filtered=useMemo(()=>students.filter(s=>[s.full_name,s.phone,s.email,s.roll_number,s.college_name].join(" ").toLowerCase().includes(search.toLowerCase())),[students,search]);
 async function saveCall(e:React.FormEvent<HTMLFormElement>){e.preventDefault();if(!selected)return;setSaving(true);setMsg("");const f=new FormData(e.currentTarget);const status=String(f.get("status"));const remarks=String(f.get("remarks")||"");const level=String(f.get("level")||"");const course=String(f.get("course")||"");const callAt=new Date().toISOString();
 const {error}=await supabase.from("students").update({status,remarks,student_level:level||null,intended_course:course||null,updated_at:callAt}).eq("id",selected.id);
 if(!error){const {error:logError}=await supabase.from("call_logs").insert({student_id:selected.id,staff_id:(await supabase.auth.getUser()).data.user?.id,status,remarks,student_level:level||null,intended_course:course||null,created_at:callAt});if(logError)setMsg("Student updated, but call history failed: "+logError.message);else setMsg("Call update saved.");setStudents(prev=>prev.map(s=>s.id===selected.id?{...s,status,remarks,student_level:level,intended_course:course,updated_at:callAt}:s));setSelected(null);}else setMsg(error.message);setSaving(false);
 }
 async function signOut(){await supabase.auth.signOut();location.href="/login";}
 function workbookSheetName(name:string,used:Set<string>){let base=(name||"Workbook").replace(/[\\/?*\\[\\]:]/g," ").trim().slice(0,31)||"Workbook";let candidate=base;let n=2;while(used.has(candidate.toLowerCase())){const suffix=` (${n++})`;candidate=base.slice(0,31-suffix.length)+suffix;}used.add(candidate.toLowerCase());return candidate;}
 async function exportDataset(dataset:any){const XLSX=await import("xlsx");if(!isAdmin){setMsg("Only administrators can export workbook data.");return;}const rows=(dataset.records||[]).map((record:any)=>({...((record.row_data&&typeof record.row_data==="object")?record.row_data:{}),...(record.student_level?{"Student Level":record.student_level}:{}),...(record.intended_course?{"Intended Course":record.intended_course}:{}),...(record.status?{"Zone":record.status}:{}),...(record.remarks?{"Remarks":record.remarks}:{}),assigned_to:record.assigned_to||""}));const headers=[...(dataset.columns||[])];for(const key of ["Student Level","Intended Course","Zone","Remarks","assigned_to"])if(rows.some((row:any)=>Object.prototype.hasOwnProperty.call(row,key))&&!headers.includes(key))headers.push(key);const sheet=XLSX.utils.json_to_sheet(rows,{header:headers.length?headers:undefined});const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,workbookSheetName(dataset.name,new Set()));XLSX.writeFile(book,`${String(dataset.name||"workbook").replace(/[\\/:*?"<>|]/g,"_")}.xlsx`);}
 async function exportAll(){const XLSX=await import("xlsx");if(!isAdmin){setMsg("Only administrators can export workbook data.");return;}if(!liveDatasets.length){setMsg("There are no workbooks to export.");return;}const book=XLSX.utils.book_new();const used=new Set<string>();let exported=0;for(const dataset of liveDatasets){const rows=(dataset.records||[]).map((record:any)=>({...((record.row_data&&typeof record.row_data==="object")?record.row_data:{}),...(record.student_level?{"Student Level":record.student_level}:{}),...(record.intended_course?{"Intended Course":record.intended_course}:{}),...(record.status?{"Zone":record.status}:{}),...(record.remarks?{"Remarks":record.remarks}:{}),assigned_to:record.assigned_to||""}));const headers=[...(dataset.columns||[])];for(const key of ["Student Level","Intended Course","Zone","Remarks","assigned_to"])if(rows.some((row:any)=>Object.prototype.hasOwnProperty.call(row,key))&&!headers.includes(key))headers.push(key);const sheet=XLSX.utils.json_to_sheet(rows,{header:headers.length?headers:undefined});XLSX.utils.book_append_sheet(book,sheet,workbookSheetName(dataset.name,used));exported+=rows.length;}XLSX.writeFile(book,"call-team-all-workbooks.xlsx");setMsg(`Exported ${liveDatasets.length} workbook sheet(s) containing ${exported} visible record(s).`);}
 async function importExcel(file:File){
  const XLSX=await import("xlsx");
  setMsg("Reading all worksheets…");
  try {
   const wb=XLSX.read(await file.arrayBuffer(),{cellDates:true});
   if(!wb.SheetNames.length){setMsg("The workbook has no readable worksheets.");return;}
   const {data:staffRows,error:staffError}=await supabase.from("profiles").select("id,username").eq("role","staff").eq("active",true);
   if(staffError){setMsg("Could not load staff usernames: "+staffError.message);return;}
   const staffLookup=new Map((staffRows||[]).map(x=>[String(x.username).trim().toLowerCase(),x.id]));
   let totalRows=0, totalSheets=0, skippedSheets=0, unassigned=0;
   const currentUser=(await supabase.auth.getUser()).data.user?.id;
   for(const sheetName of wb.SheetNames){
    const sheet=wb.Sheets[sheetName]; if(!sheet){skippedSheets++;continue;}
    const matrix=XLSX.utils.sheet_to_json<any[]>(sheet,{header:1,defval:"",raw:false});
    if(matrix.length<2){skippedSheets++;continue;}
    const rawHeaders=matrix[0].map((v:any,i:number)=>String(v??"").trim()||`Column ${i+1}`);
    const seen=new Map<string,number>();
    const uniqueHeaders=rawHeaders.map((h:string)=>{const n=(seen.get(h)||0)+1;seen.set(h,n);return n===1?h:`${h} (${n})`;});
    let rows=matrix.slice(1).filter((r:any[])=>r.some(v=>String(v??"").trim()!==""));
    if(!rows.length){skippedSheets++;continue;}
    // Drop columns that contain no meaningful non-zero values in this worksheet.
    const keepIndexes=uniqueHeaders.map((_:string,i:number)=>i).filter((i:number)=>rows.some((row:any[])=>{const value=String(row[i]??"").trim();return value!==""&&value!=="0"&&value!=="0.0"&&value!=="0.00";}));
    const headers=keepIndexes.map((i:number)=>uniqueHeaders[i]);
    rows=rows.map((row:any[])=>keepIndexes.map((i:number)=>row[i]??""));
    // De-duplicate within each sheet by normalized phone and/or email. Prefer the
    // row with a status or remark; when both have the same completeness keep the first.
    const findColumn=(names:string[])=>headers.findIndex((h:string)=>names.includes(h.toLowerCase().replace(/[_-]+/g," ").trim()));
    const phoneIndex=findColumn(["phone","phone number","mobile","mobile number","contact","contact number"]);
    const emailIndex=findColumn(["email","email address"]);
    const statusIndex=findColumn(["status","call status"]);
    const remarkIndex=findColumn(["remark","remarks","comment","comments","notes"]);
    const duplicateRows=new Map<string,any[]>();
    const identityToRow=new Map<string,string>();
    const completeness=(row:any[])=>Number(statusIndex>=0&&String(row[statusIndex]??"").trim()!=="")+Number(remarkIndex>=0&&String(row[remarkIndex]??"").trim()!=="");
    for(const row of rows){
      const phone=phoneIndex>=0?String(row[phoneIndex]??"").replace(/\\D/g,""):"";
      const email=emailIndex>=0?String(row[emailIndex]??"").trim().toLowerCase():"";
      const keys=[phone?`p:${phone}`:"",email?`e:${email}`:""].filter(Boolean);
      const matched=keys.map(key=>identityToRow.get(key)).find(Boolean);
      if(!matched){const id=`row:${duplicateRows.size}`;duplicateRows.set(id,row);keys.forEach(key=>identityToRow.set(key,id));continue;}
      const prior=duplicateRows.get(matched)!;
      if(completeness(row)>completeness(prior))duplicateRows.set(matched,row);
      keys.forEach(key=>identityToRow.set(key,matched));
    }
    rows=Array.from(duplicateRows.values());
    if(!rows.length){skippedSheets++;continue;}
    const assignedIndex=headers.findIndex(h=>["assigned","assigned to","assigned_to","username","staff username","assigned username","staff"].includes(h.toLowerCase()));
    const {data:dataset,error:datasetError}=await supabase.from("datasets").insert({name:wb.SheetNames.length>1?`${file.name.replace(/\.(xlsx|xls)$/i,"")} — ${sheetName}`:file.name.replace(/\.(xlsx|xls)$/i,""),source_filename:file.name,columns:headers,created_by:currentUser}).select("id").single();
    if(datasetError||!dataset){setMsg(`Could not create dataset for sheet "${sheetName}": ${datasetError?.message||"Unknown database error"}`);return;}
    const payload=rows.map((row:any[])=>{
     const rowData:Record<string,any>={};headers.forEach((header:string,i:number)=>{rowData[header]=row[i]??"";});
     const username=assignedIndex>=0?String(row[assignedIndex]??"").trim().toLowerCase():"";
     const assignee=username?staffLookup.get(username)||null:null;
     if(!assignee)unassigned++;
     return {dataset_id:dataset.id,row_data:rowData,assigned_to:assignee};
    });
    for(let i=0;i<payload.length;i+=200){
     const {error}=await supabase.from("dataset_records").insert(payload.slice(i,i+200));
     if(error){await supabase.from("datasets").delete().eq("id",dataset.id);setMsg(`Upload failed in sheet "${sheetName}" near data row ${i+1}: ${error.message}. That sheet was rolled back; earlier sheets may already have been saved.`);return;}
    }
    totalRows+=payload.length;totalSheets++;
   }
   if(!totalSheets){setMsg("No worksheets contained both a header row and data rows.");return;}
   setMsg(`Uploaded ${totalSheets} worksheet(s) from "${file.name}" with ${totalRows} rows. ${unassigned} row(s) need manual staff assignment from the dropdown.`);
   const {data:refreshedDatasets}=await supabase.from("datasets").select("id,name,columns").order("created_at",{ascending:false});
   if(refreshedDatasets)setLiveDatasets(refreshedDatasets.map((ds:any)=>({...ds,records:[]})));
   setSelectedWorkbookId(null);
  } catch(error){setMsg("Could not read this Excel file: "+(error instanceof Error?error.message:"Unknown error"));}
 }
 async function deleteDataset(dataset:any){if(!isAdmin||deletingDatasets.includes(dataset.id))return;if(!window.confirm(`Permanently delete workbook "${dataset.name}" and all ${dataset.records?.length||0} records inside it? This cannot be undone.`))return;setDeletingDatasets(prev=>[...prev,dataset.id]);setMsg("");const {error:recordsError}=await supabase.from("dataset_records").delete().eq("dataset_id",dataset.id);if(recordsError){setMsg("Could not delete workbook records: "+recordsError.message);setDeletingDatasets(prev=>prev.filter(id=>id!==dataset.id));return;}const {error:datasetError}=await supabase.from("datasets").delete().eq("id",dataset.id);if(datasetError){setMsg("Workbook rows were deleted, but the workbook itself could not be deleted: "+datasetError.message);setDeletingDatasets(prev=>prev.filter(id=>id!==dataset.id));return;}setLiveDatasets(prev=>prev.filter(ds=>ds.id!==dataset.id));setSelectedWorkbookId(prev=>prev===dataset.id?null:prev);setSelectedRecordIds(prev=>prev.filter(id=>!(dataset.records||[]).some((r:any)=>r.id===id)));setMsg(`Workbook "${dataset.name}" and its records were deleted.`);setDeletingDatasets(prev=>prev.filter(id=>id!==dataset.id));}
 function toggleRecordSelection(recordId:string,checked:boolean){setSelectedRecordIds(prev=>checked?(prev.includes(recordId)?prev:[...prev,recordId]):prev.filter(id=>id!==recordId));}
 function toggleWorkbookSelection(dataset:any,checked:boolean){const ids=(dataset.records||[]).map((r:any)=>r.id);setSelectedRecordIds(prev=>checked?Array.from(new Set([...prev,...ids])):prev.filter(id=>!ids.includes(id)));}
 async function bulkAssignSelected(){if(!isAdmin||!selectedRecordIds.length||bulkAssigning)return;setBulkAssigning(true);setMsg("");const ids=[...selectedRecordIds];let failed=0;for(let i=0;i<ids.length;i+=200){const batch=ids.slice(i,i+200);const {error}=await supabase.from("dataset_records").update({assigned_to:bulkAssignee||null}).in("id",batch);if(error){failed+=batch.length;continue;}setLiveDatasets(prev=>prev.map(ds=>({...ds,records:(ds.records||[]).map((record:any)=>batch.includes(record.id)?{...record,assigned_to:bulkAssignee||null}:record)})));setReportAssignments(prev=>prev.map(row=>batch.includes(row.id)?{...row,assigned_to:bulkAssignee||null}:row));}if(!failed)setSelectedRecordIds([]);setMsg(failed?`Bulk assignment partially failed: ${failed} record(s) could not be updated.`:`Assigned ${ids.length} selected record(s) ${bulkAssignee?"to the selected staff member":"as unassigned"}.`);setBulkAssigning(false);}
 async function addDatasetRow(datasetId:string){
  const {data,error}=await supabase.from("dataset_records").insert({dataset_id:datasetId,row_data:{},assigned_to:null}).select("*").single();
  if(error||!data){setMsg("Could not add row: "+(error?.message||"Unknown error"));return;}
  setLiveDatasets(prev=>prev.map(ds=>ds.id===datasetId?{...ds,records:[...(ds.records||[]),data]}:ds));
  setMsg("Row added.");
 }
 async function removeDatasetRow(datasetId:string,recordId:string){
  if(!window.confirm("Remove this row from the workbook?"))return;
  const {error}=await supabase.from("dataset_records").delete().eq("id",recordId);
  if(error){setMsg("Could not remove row: "+error.message);return;}
  setLiveDatasets(prev=>prev.map(ds=>ds.id===datasetId?{...ds,records:(ds.records||[]).filter((r:any)=>r.id!==recordId)}:ds));
  setMsg("Row removed.");
 }
 async function addDatasetColumn(dataset:any){
  const name=window.prompt("New column name");
  if(!name?.trim())return;
  const column=name.trim();
  if((dataset.columns||[]).some((x:string)=>x.toLowerCase()===column.toLowerCase())){setMsg("That column already exists.");return;}
  const columns=[...(dataset.columns||[]),column];
  const {error:columnError}=await supabase.from("datasets").update({columns}).eq("id",dataset.id);
  if(columnError){setMsg("Could not add column: "+columnError.message);return;}
  const records=dataset.records||[];
  for(const record of records){
   const {error}=await supabase.from("dataset_records").update({row_data:{...(record.row_data||{}),[column]:""}}).eq("id",record.id);
   if(error){setMsg("Column created, but a row could not be updated: "+error.message);return;}
  }
  setLiveDatasets(prev=>prev.map(ds=>ds.id===dataset.id?{...ds,columns,records:records.map((r:any)=>({...r,row_data:{...(r.row_data||{}),[column]:""}}))}:ds));
  setMsg("Column added.");
 }
 async function removeDatasetColumn(dataset:any,column:string){
  if(!window.confirm(`Remove the "${column}" column and its values from this workbook?`))return;
  setMsg("");
  const columns=(dataset.columns||[]).filter((x:string)=>x!==column);
  const {error:columnError}=await supabase.from("datasets").update({columns}).eq("id",dataset.id);
  if(columnError){setMsg("Could not remove column: "+columnError.message);return;}
  // Update the visible workbook as soon as its column definition is saved.
  setLiveDatasets(prev=>prev.map(ds=>ds.id===dataset.id?{
   ...ds,
   columns,
   records:(ds.records||[]).map((record:any)=>{
    const rowData={...(record.row_data||{})};
    delete rowData[column];
    return {...record,row_data:rowData};
   })
  }:ds));
  const records=dataset.records||[];
  const results=await Promise.all(records.map(async(record:any)=>{
   const rowData={...(record.row_data||{})};
   delete rowData[column];
   const {error}=await supabase.from("dataset_records").update({row_data:rowData}).eq("id",record.id);
   return error;
  }));
  const failed=results.filter(Boolean);
  if(failed.length){
   setMsg(`Column removed from the workbook view, but ${failed.length} record value(s) could not be cleaned up in the database: ${failed[0].message}`);
   return;
  }
  setMsg("Column removed.");
 }
 async function updateDatasetRecord(recordId:string,field:"status"|"student_level"|"intended_course"|"remarks",value:string,columnKey?:string){
  const dataset=liveDatasets.find((ds:any)=>(ds.records||[]).some((r:any)=>r.id===recordId));
  const current=dataset?.records?.find((r:any)=>r.id===recordId);
  if(!current)return;
  const nextValue=value||null;
  const rowData=columnKey?{...(current.row_data||{}),[columnKey]:value}:current.row_data;
  const columns=(dataset?.columns||[]) as string[];
  const zoneCol=columns.find((name:string)=>/^(zone|status)$/i.test(name.trim()));
  const remarksCol=columns.find((name:string)=>/^remarks?$/i.test(name.trim()));
  const currentStatus=String((zoneCol?current.row_data?.[zoneCol]:null)||current.status||"");
  const currentRemarks=String((remarksCol?current.row_data?.[remarksCol]:null)??current.remarks??"");
  const statusChanged=field==="status"&&currentStatus.toLowerCase()!==String(value||"").toLowerCase();
  const remarksChanged=field==="remarks"&&currentRemarks!==String(value||"");
  const callAt=new Date().toISOString();
  const patch:any={[field]:nextValue};
  if(field==="status"||field==="remarks")patch.updated_at=callAt;
  if(columnKey)patch.row_data=rowData;
  const {error}=await supabase.from("dataset_records").update(patch).eq("id",recordId);
  if(error){setMsg("Could not save record update: "+error.message);return;}
  setLiveDatasets(prev=>prev.map(ds=>({...ds,records:(ds.records||[]).map((r:any)=>r.id===recordId?{...r,...patch}:r)})));
  if(!isAdmin&&((statusChanged&&!!value)||remarksChanged)){
   const {data:{user}}=await supabase.auth.getUser();
   if(user){
    const gradeCol=columns.find((name:string)=>/^(grade|class|student level)$/i.test(name.trim()));
    const courseCol=columns.find((name:string)=>/^(course|intended course)$/i.test(name.trim()));
    const {error:logError}=await supabase.from("dataset_call_logs").insert({record_id:recordId,staff_id:user.id,status:statusChanged?value:currentStatus,remarks:remarksChanged?value:currentRemarks,student_level:current.student_level||current.row_data?.[gradeCol||""]||null,intended_course:current.intended_course||current.row_data?.[courseCol||""]||null,created_at:callAt});
    if(logError){setMsg("Record updated, but call history could not be saved: "+logError.message);return;}
   }
  }
  setMsg(!isAdmin&&((statusChanged&&!!value)||remarksChanged)?"Record updated and call logged.":"Record updated.");
 }
 async function logAnotherDatasetCall(recordId:string){
  if(isAdmin)return;
  const dataset=liveDatasets.find((ds:any)=>(ds.records||[]).some((r:any)=>r.id===recordId));
  const current=dataset?.records?.find((r:any)=>r.id===recordId);
  if(!current)return;
  const columns=(dataset?.columns||[]) as string[];
  const zoneCol=columns.find((name:string)=>/^(zone|status)$/i.test(name.trim()));
  const status=String(current.status||current.row_data?.[zoneCol||""]||"").toLowerCase();
  if(!status){setMsg("Select a call status before logging this call.");return;}
  const {data:{user}}=await supabase.auth.getUser();
  if(!user){setMsg("Your session expired. Sign in again.");return;}
  const gradeCol=columns.find((name:string)=>/^(grade|class|student level)$/i.test(name.trim()));
  const courseCol=columns.find((name:string)=>/^(course|intended course)$/i.test(name.trim()));
  const {error}=await supabase.from("dataset_call_logs").insert({record_id:recordId,staff_id:user.id,status,remarks:current.remarks||"",student_level:current.student_level||current.row_data?.[gradeCol||""]||null,intended_course:current.intended_course||current.row_data?.[courseCol||""]||null});
  setMsg(error?"Could not log call: "+error.message:"Call logged successfully.");
 }
 async function assignDatasetRecord(recordId:string,staffId:string){
  if(assigningRecords.includes(recordId))return;
  setAssigningRecords(prev=>[...prev,recordId]);
  setMsg("");
  const {error}=await supabase.from("dataset_records").update({assigned_to:staffId||null}).eq("id",recordId);
  if(error){setMsg("Assignment failed: "+error.message);}
  else{
   setLiveDatasets(prev=>prev.map(ds=>({...ds,records:(ds.records||[]).map((record:any)=>record.id===recordId?{...record,assigned_to:staffId||null}:record)})));
   setReportAssignments(prev=>prev.map(row=>row.id===recordId?{...row,assigned_to:staffId||null}:row));
   setMsg(staffId?"Record assigned successfully.":"Record set to unassigned.");
  }
  setAssigningRecords(prev=>prev.filter(id=>id!==recordId));
 }
 async function createStaff(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();const formElement=e.currentTarget;setCreatingUser(true);setUserMsg("");
  const form=new FormData(formElement);
  const response=await fetch("/api/admin/users",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:form.get("email"),username:form.get("username"),full_name:form.get("full_name"),password:form.get("password")})});
  const result=await response.json();
  setUserMsg(response.ok?result.message:(result.error||"Could not create staff user."));
  setCreatingUser(false);if(response.ok)formElement.reset();
 }
 async function deleteStaffMember(member:{id:string;username:string}){
  if(!isAdmin||deletingStaff.includes(member.id))return;
  if(!window.confirm(`Permanently delete staff account "${member.username}"? Their assigned student and workbook records will become unassigned. Historical call and assignment logs will be retained without the deleted staff account reference.`))return;
  setDeletingStaff(prev=>[...prev,member.id]);setUserMsg("");
  try{const response=await fetch("/api/admin/users",{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({user_id:member.id})});const result=await response.json();if(!response.ok){setUserMsg(result.error||"Could not delete staff account.");return;}setStaffMembers(prev=>prev.filter(item=>item.id!==member.id));setReportAssignments(prev=>prev.map(row=>row.assigned_to===member.id?{...row,assigned_to:null}:row));setLiveDatasets(prev=>prev.map(ds=>({...ds,records:(ds.records||[]).map((row:any)=>row.assigned_to===member.id?{...row,assigned_to:null}:row)})));setUserMsg(result.message||"Staff account deleted.");}catch(error){setUserMsg(error instanceof Error?error.message:"Could not delete staff account.");}finally{setDeletingStaff(prev=>prev.filter(id=>id!==member.id));}
 }
 async function reassign(id:string,username:string){const {data}=await supabase.from("profiles").select("id").eq("username",username).single();if(!data){setMsg("Username not found.");return;}const {error}=await supabase.from("students").update({assigned_to:data.id}).eq("id",id);setMsg(error?"Reassignment failed: "+error.message:"Record reassigned.");if(!error){setStudents(prev=>prev.map(s=>s.id===id?{...s,assigned_to:data.id}:s));setMsg("Record reassigned.");}}
 if(!hydrated)return <main className="shell"><div className="card">Loading workspace…</div></main>;
 return <main className="shell"><div aria-hidden="true" className="confidential-watermark">CONFIDENTIAL · {profile.username}</div><header className="top"><div><div className="brand">◈ Call Team CRM</div><div className="muted" style={{fontSize:13}}>{isAdmin?"Administrator workspace":"Staff workspace"} · {profile.full_name||profile.username}</div></div></header>
 <div className="mobile-nav-head"><button className="btn secondary hamburger" onClick={()=>setMobileNavOpen(v=>!v)} aria-expanded={mobileNavOpen}>☰ Menu</button></div><div className="layout"><aside className={"side "+(mobileNavOpen?"side-open":"")}><button type="button" className={"navitem "+(view==="dashboard"?"active":"")} onClick={()=>{setView("dashboard");window.history.pushState({},"","/");setMobileNavOpen(false);}}>Dashboard</button><button type="button" className={"navitem "+(view==="reports"?"active":"")} onClick={()=>{setView("reports");window.history.pushState({},"","/?view=reports");setMobileNavOpen(false);}}>Staff reports</button>{isAdmin&&<button type="button" className={"navitem "+(view==="team"?"active":"")} onClick={()=>{setView("team");window.history.pushState({},"","/?view=team");setMobileNavOpen(false);}}>Team</button>}<button type="button" className={"navitem "+(view==="workbooks"?"active":"")} onClick={()=>{setView("workbooks");window.history.pushState({},"","/?view=workbooks");setMobileNavOpen(false);}}>Workbooks</button><button type="button" className="navitem signout-nav" onClick={signOut}>Sign out</button><div className="side-workbooks"><button type="button" className="navitem workbook-nav-toggle" aria-expanded={workbookNavOpen} onClick={()=>setWorkbookNavOpen(v=>!v)}><span>Workbook list</span><span>{workbookNavOpen?"−":"+"}</span></button>{workbookNavOpen&&liveDatasets.map((ds:any)=><div className={"workbook-nav-row "+(selectedWorkbookId===ds.id?"selected":"")} key={ds.id}><button type="button" className="navitem workbook-link" aria-current={selectedWorkbookId===ds.id?"page":undefined} onClick={async()=>{setSelectedWorkbookId(ds.id);setMinimizedBooks(prev=>prev.filter(x=>x!==ds.id));setView("workbooks");window.history.pushState({},"","/?view=workbooks&dataset="+encodeURIComponent(ds.id));setMobileNavOpen(false);}}>{ds.name}</button>{selectedWorkbookId===ds.id&&<button type="button" className="workbook-nav-remove" aria-label={"Remove "+ds.name+" from workspace"} title="Remove from workspace" onClick={()=>{setSelectedWorkbookId(null);setSelectedRecordIds([]);}}>×</button>}</div>)}</div><div className="notice" style={{marginTop:12}}>Private staff data. Access is limited by your account permissions.</div></aside>
 <section><h1 className="page-title">{view==="reports"?"Staff reports":view==="workbooks"?"Workbooks":view==="team"?"Team":"Dashboard"}</h1>{view==="dashboard"&&isAdmin&&Number(unassignedCount)>0&&<div className="assign-banner"><span><b>{unassignedCount}</b> records are waiting to be assigned</span><button type="button" className="btn" onClick={()=>{setView("workbooks");window.history.pushState({},"","/workbooks");}}>Assign records</button></div>}{view==="dashboard"&&<div className="grid">{[["Assigned records",assignedCount],["Updated records",updatedCount],["Interested",interestedCount],["Unassigned",unassignedCount]].map(([label,value])=><div className="card" key={String(label)}><div className="muted" style={{fontSize:13}}>{label}</div><div className="stat">{value}</div></div>)}</div>}
 {(view==="dashboard"||view==="reports")&&<div className="card call-report-panel" style={{marginTop:18}}> 
  {reportsLoading&&<p className="muted">Loading call reports…</p>}<div className="report-heading"><div><h3 style={{margin:"0 0 4px"}}>{isAdmin?"Team call performance":"My call performance"}</h3><p className="muted" style={{margin:0,fontSize:13}}>Calls are counted from saved call-history entries. Assigned records are counted separately.</p></div><span className="report-total">{isAdmin?reportCalls.length:personalCalls.length} total calls</span></div>
  {isAdmin?<><div className="report-kpis"><div><span>Active staff</span><b>{staffMembers.length}</b></div><div><span>Assigned records</span><b>{reportAssignments.filter(row=>row.assigned_to).length}</b></div><div><span>Unassigned records</span><b>{reportAssignments.filter(row=>!row.assigned_to).length}</b></div><div><span>Calls today</span><b>{reportCalls.filter(row=>dateKey(new Date(row.created_at))===dateKey(new Date())).length}</b></div><div><span>Calls this week</span><b>{reportCalls.filter(row=>new Date(row.created_at)>=mondayStart(new Date())).length}</b></div><div><span>Calls this month</span><b>{reportCalls.filter(row=>new Date(row.created_at)>=new Date(new Date().getFullYear(),new Date().getMonth(),1)).length}</b></div></div>
   <div className="report-statuses">{reportStatusKeys.map(key=><span key={key} className={"report-status "+key}>{key.toUpperCase()} <b>{reportCalls.filter(row=>String(row.status||"").toLowerCase()===key).length}</b></span>)}</div>
   <p className="muted" style={{fontSize:13}}>Currently assigned status totals: {reportStatusKeys.map(key=>key.toUpperCase()+" "+reportAssignments.filter(row=>row.assigned_to&&reportZone(row)===key).length).join(" · ")}</p>
   <p className="muted" style={{fontSize:13}}>Team calls by grade: 11 {reportCalls.filter(row=>reportLevel(row)==="11").length} · 12 {reportCalls.filter(row=>reportLevel(row)==="12").length} · Droppers {reportCalls.filter(row=>reportLevel(row)==="droppers").length}</p>
   <p className="muted" style={{fontSize:13}}>Team calls by course: Medical {reportCalls.filter(row=>reportCourse(row)==="medical").length} · Engineering {reportCalls.filter(row=>reportCourse(row)==="engineering").length} · CSIT {reportCalls.filter(row=>reportCourse(row)==="csit").length} · Others {reportCalls.filter(row=>reportCourse(row)==="others").length}</p>
   <div className="report-graphs">{renderBars("Daily calls · last 7 days",barsFor(reportCalls,dailyLabels,"day"))}{renderBars("Weekly calls · last 4 weeks",barsFor(reportCalls,weeklyLabels,"week"))}</div>
   {view==="reports"&&<><h4>Staff reports</h4>{reportsLoading&&<p className="muted">Loading report data…</p>}<div className="staff-report-grid">{staffReports.map(member=><div className="staff-report-card" key={member.id}>
    <div className="report-heading"><b>{member.full_name||member.username}</b><button className="btn secondary" onClick={()=>downloadStaffReport(member)}>Download PDF</button></div>
    <div className="muted" style={{fontSize:12}}>@{member.username}</div>
    <div className="report-mini-kpis"><span>Assigned <b>{member.totalAssigned}</b></span><span>Today <b>{member.todayCalls}</b></span><span>Week <b>{member.weekCalls}</b></span><span>Month <b>{member.monthCalls}</b></span><span>Total <b>{member.totalCalls}</b></span></div>
    <div className="report-statuses">{reportStatusKeys.map(key=><span key={key} className={"report-status "+key}>{key.toUpperCase()} <b>{member.statusCounts[key]}</b></span>)}</div><p className="muted" style={{fontSize:11}}>Assigned status: {reportStatusKeys.map(key=>key.toUpperCase()+" "+member.assignedRows.filter((row:any)=>reportZone(row)===key).length).join(" · ")}</p>
    <div className="report-breakdowns"><span>Grade calls: 11 <b>{member.levelCalls["11"]}</b> · 12 <b>{member.levelCalls["12"]}</b> · Droppers <b>{member.levelCalls.droppers}</b></span><span>Course calls: Medical <b>{member.courseCalls.medical}</b> · Engineering <b>{member.courseCalls.engineering}</b> · CSIT <b>{member.courseCalls.csit}</b> · Others <b>{member.courseCalls.others}</b></span></div>
    {renderBars("Daily · 7 days",barsFor(member.calls,dailyLabels,"day"))}
    {renderBars("Weekly · 4 weeks",barsFor(member.calls,weeklyLabels,"week"))}
   </div>)}</div></>}
  </>:<><div className="report-kpis"><div><span>Assigned records</span><b>{personalAssigned.length}</b></div><div><span>Calls today</span><b>{personalCalls.filter(row=>dateKey(new Date(row.created_at))===dateKey(new Date())).length}</b></div><div><span>Calls this week</span><b>{personalCalls.filter(row=>new Date(row.created_at)>=mondayStart(new Date())).length}</b></div><div><span>Calls this month</span><b>{personalCalls.filter(row=>new Date(row.created_at)>=new Date(new Date().getFullYear(),new Date().getMonth(),1)).length}</b></div><div><span>Total calls</span><b>{personalCalls.length}</b></div></div>
   <div className="report-graphs">{renderBars("Daily calls · last 7 days",barsFor(personalCalls,dailyLabels,"day"))}{renderBars("Weekly calls · last 4 weeks",barsFor(personalCalls,weeklyLabels,"week"))}</div>
   <div className="report-statuses">{reportStatusKeys.map(key=><span key={key} className={"report-status "+key}>{key.toUpperCase()} <b>{personalCalls.filter(row=>String(row.status||"").toLowerCase()===key).length}</b></span>)}</div>
   <p className="muted" style={{fontSize:13}}>Calls by grade: 11 {personalCalls.filter(row=>reportLevel(row)==="11").length} · 12 {personalCalls.filter(row=>reportLevel(row)==="12").length} · Droppers {personalCalls.filter(row=>reportLevel(row)==="droppers").length}</p>
   <p className="muted" style={{fontSize:13}}>Calls by course: Medical {personalCalls.filter(row=>reportCourse(row)==="medical").length} · Engineering {personalCalls.filter(row=>reportCourse(row)==="engineering").length} · CSIT {personalCalls.filter(row=>reportCourse(row)==="csit").length} · Others {personalCalls.filter(row=>reportCourse(row)==="others").length}</p>
  </>}
 </div>}
 {view==="team"&&isAdmin&&<div id="admin" className="card" style={{marginTop:18}}><h3 style={{marginTop:0}}>Staff accounts and allocation</h3>{msg&&<p className="muted">{msg}</p>}<div className="admin-subpanel"><h4>Staff allocation &amp; live status</h4><p className="muted" style={{fontSize:13}}>Current workbook allocations and latest status counts. This table updates when staff save a record or an admin changes an assignment.</p><div className="tablewrap protected-data" onCopy={e=>e.preventDefault()} onCut={e=>e.preventDefault()} onContextMenu={e=>e.preventDefault()} onDragStart={e=>e.preventDefault()} onSelect={e=>e.preventDefault()}><table><thead><tr><th>Staff</th><th>Allotted</th><th>Red</th><th>Yellow</th><th>Green</th><th>Black</th><th>Not updated</th><th>Action</th></tr></thead><tbody>{staffBreakdown.map(member=><tr key={member.id}><td><b>{member.username}</b></td><td>{member.total}</td><td>{member.red}</td><td>{member.yellow}</td><td>{member.green}</td><td>{member.black}</td><td>{member.untouched}</td><td><button className="btn danger" disabled={deletingStaff.includes(member.id)} onClick={()=>void deleteStaffMember(member)}>{deletingStaff.includes(member.id)?"Deleting…":"Delete staff"}</button></td></tr>)}</tbody></table></div></div><div className="admin-subpanel"><h4>Create staff account</h4><p className="muted" style={{fontSize:13}}>Create the account without sending an email. Share the login email and temporary password with the staff member securely.</p><form className="user-form" onSubmit={createStaff}><input className="field" name="full_name" placeholder="Full name" autoComplete="name" required/><input className="field" name="username" placeholder="Username" autoComplete="username" required/><input className="field" name="email" type="email" placeholder="Login email address" autoComplete="email" required/><input className="field" name="password" type="password" placeholder="Temporary password (minimum 8 characters)" autoComplete="new-password" minLength={8} required/><button className="btn" disabled={creatingUser}>{creatingUser?"Creating account…":"Create staff account"}</button></form>{userMsg&&<p className="form-message">{userMsg}</p>}</div></div>}
 {view==="workbooks"&&<>
 {isAdmin&&<div className="card import-bar"><p className="muted" style={{fontSize:13}}>Upload student data. The Excel “Assigned” column is matched to staff usernames. Records with unknown usernames remain unassigned.</p><div className="actions"><label className="btn" style={{display:"inline-block"}}>Upload XLSX<input type="file" accept=".xlsx,.xls" hidden onChange={e=>{if(e.target.files?.[0])void importExcel(e.target.files[0]);e.currentTarget.value="";}}/></label>{isAdmin&&<button className="btn secondary" onClick={exportAll}>Export all workbooks (.xlsx)</button>}</div></div>}
 {msg&&<p className="muted">{msg}</p>}
 {datasetSetupError&&<div className="card" role="alert" style={{marginTop:18,border:"1px solid #e3b66b"}}><h3 style={{marginTop:0}}>Workbook database setup needs attention</h3><p className="muted">{datasetSetupError.migrationRequired?"The file-wise dataset tables are missing. Run supabase/file_datasets.sql in your Supabase SQL Editor after supabase/schema.sql, then refresh the dashboard.":datasetSetupError.permissionIssue?"Supabase denied access to one or more dataset tables. Check the authenticated role's GRANT privileges and row-level security policies in supabase/file_datasets.sql.":"The dataset tables could not be loaded. Review the database details below."}</p><ul>{datasetSetupError.errors.map(error=><li key={error.table}><b>{error.table}</b> · {error.code}: {error.message}{error.hint? " — "+error.hint:""}</li>)}</ul></div>}
  {isAdmin&&<div className="toolbar dataset-filters" aria-label="Filter workbook records">
   <select className="field" aria-label="Filter by grade" value={datasetFilter.grade} onChange={e=>setDatasetFilter(v=>({...v,grade:e.target.value}))}><option value="">All grades</option>{["11","12","dropper","others"].map(x=><option key={x} value={x}>{x==="dropper"?"Droppers":x==="others"?"Other":x}</option>)}</select>
   <select className="field" aria-label="Filter by course" value={datasetFilter.course} onChange={e=>setDatasetFilter(v=>({...v,course:e.target.value}))}><option value="">All courses</option>{["medical","engineering","csit","others"].map(x=><option key={x} value={x}>{x}</option>)}</select>
   <select className="field" aria-label="Filter by zone" value={datasetFilter.zone} onChange={e=>setDatasetFilter(v=>({...v,zone:e.target.value}))}><option value="">All zones</option>{["red","yellow","green","black","cnr","unmarked"].map(x=><option key={x} value={x}>{x==="unmarked"?"Unmarked":x.toUpperCase()}</option>)}</select>
   <input className="field" style={{maxWidth:260}} placeholder="Search remarks…" aria-label="Search remarks" value={datasetFilter.remarks} onChange={e=>setDatasetFilter(v=>({...v,remarks:e.target.value}))}/>
   <button className="btn secondary" onClick={()=>setDatasetFilter({grade:"",course:"",zone:"",remarks:""})}>Clear filters</button>
  </div>}
<div className="toolbar" style={{marginTop:28}}>
  <div style={{fontWeight:700,marginRight:"auto"}}>Uploaded workbooks <span className="muted">({liveDatasets.length})</span></div>
  {isAdmin&&selectedRecordIds.length>0&&<><span className="muted">{selectedRecordIds.length} selected</span><select className="field" aria-label="Bulk assign selected records" value={bulkAssignee} onChange={e=>setBulkAssignee(e.target.value)}><option value="">Set unassigned</option>{staffMembers.map(member=><option key={member.id} value={member.id}>{member.username}</option>)}</select><button className="btn" disabled={bulkAssigning} onClick={()=>void bulkAssignSelected()}>{bulkAssigning?"Assigning…":"Assign selected"}</button><button className="btn secondary" onClick={()=>setSelectedRecordIds([])}>Clear selection</button></>}
 </div>
 {liveDatasets.filter((dataset:any)=>dataset.id===selectedWorkbookId).length===0?(
  <p className="muted">{liveDatasets.length===0?"No uploaded workbooks yet.":"Select one workbook from the sidebar to add it to your workspace."}</p>
 ):(
  liveDatasets.filter((dataset:any)=>dataset.id===selectedWorkbookId).map((dataset:any)=>(
   <div className="card workbook-card" id={"workbook-"+dataset.id} key={dataset.id} style={{marginBottom:14}}>
    <div className="workbook-head">
     <div>
      <div style={{fontWeight:700}}>{dataset.name}</div>
      <div className="muted" style={{fontSize:12,marginTop:4}}>{dataset.records?.length||0} visible records · {dataset.columns?.length||0} columns</div>
     </div>
     <div className="actions">
      <button className="btn secondary" onClick={()=>setMinimizedBooks(prev=>prev.includes(dataset.id)?prev.filter(x=>x!==dataset.id):[...prev,dataset.id])}>{minimizedBooks.includes(dataset.id)?"Expand":"Minimize"}</button>
      {isAdmin&&<><button className="btn secondary" onClick={()=>exportDataset(dataset)}>Export XLSX</button><button className="btn danger" disabled={deletingDatasets.includes(dataset.id)} onClick={()=>void deleteDataset(dataset)}>{deletingDatasets.includes(dataset.id)?"Deleting…":"Delete workbook"}</button></>}
     </div>
    </div>
    {!minimizedBooks.includes(dataset.id)&&(
     <>
      <div className="actions workbook-tools">
       {isAdmin&&<label className="muted" style={{display:"inline-flex",alignItems:"center",gap:6}}><input type="checkbox" checked={(dataset.records||[]).length>0&&(dataset.records||[]).every((r:any)=>selectedRecordIds.includes(r.id))} onChange={e=>toggleWorkbookSelection(dataset,e.target.checked)}/> Select all {dataset.records?.length||0} rows</label>}
       {isAdmin&&<>
        <button className="btn secondary" onClick={()=>void addDatasetColumn(dataset)}>Add column</button>
        <button className="btn secondary" onClick={()=>void addDatasetRow(dataset.id)}>Add row</button>
       </>}
      </div>
      <div className="tablewrap protected-data" onCopy={e=>e.preventDefault()} onCut={e=>e.preventDefault()} onContextMenu={e=>e.preventDefault()} onDragStart={e=>e.preventDefault()} onSelect={e=>e.preventDefault()}>
       <table className="dataset-table">
        <thead><tr>
         {isAdmin&&<th>Select</th>}
         {(dataset.columns||[]).map((col:string)=>(
          <th key={col} title={col}>{col}{isAdmin&&<button className="tiny-remove" title={"Remove "+col} onClick={()=>void removeDatasetColumn(dataset,col)}>×</button>}</th>
         ))}
         {!(dataset.columns||[]).some((c:string)=>/^(grade|class|student level)$/i.test(c.trim()))&&<th>Grade</th>}
         {!(dataset.columns||[]).some((c:string)=>/^(course|intended course)$/i.test(c.trim()))&&<th>Course</th>}
         {!(dataset.columns||[]).some((c:string)=>/^(zone|status)$/i.test(c.trim()))&&<th>Zone</th>}
         {!(dataset.columns||[]).some((c:string)=>/^remarks?$/i.test(c.trim()))&&<th>Remarks</th>}
         {isAdmin&&<><th>Assign staff</th><th>Row action</th></>}
        </tr></thead>
        <tbody>
         {(dataset.records||[]).filter((record:any)=>{
          const gradeCol=(dataset.columns||[]).find((c:string)=>/^(grade|class|student level)$/i.test(c.trim()));
          const courseCol=(dataset.columns||[]).find((c:string)=>/^(course|intended course)$/i.test(c.trim()));
          const remarksCol=(dataset.columns||[]).find((c:string)=>/^remarks?$/i.test(c.trim()));
          const grade=String(record.student_level||record.row_data?.[gradeCol||""]||"").toLowerCase().replace(/^class\\s+/,"").trim();
          const course=String(record.intended_course||record.row_data?.[courseCol||""]||"").toLowerCase().trim();
          const zone=reportZone(record)||"unmarked";
          const remarks=String(record.remarks||record.row_data?.[remarksCol||""]||"").toLowerCase();
          const normalizeGrade=(v:string)=>v==="droppers"?"dropper":v==="other"?"others":["11","12","dropper"].includes(v)?v:"others";
          return (!datasetFilter.grade||normalizeGrade(grade)===datasetFilter.grade)&&(!datasetFilter.course||course===datasetFilter.course||(!["medical","engineering","csit"].includes(course)&&datasetFilter.course==="others"))&&(!datasetFilter.zone||zone===datasetFilter.zone)&&(!datasetFilter.remarks||remarks.includes(datasetFilter.remarks.toLowerCase()));
         }).map((record:any)=>{
          const columns=(dataset.columns||[]) as string[];
          const gradeCol=columns.find((c:string)=>/^(grade|class|student level)$/i.test(c.trim()));
          const courseCol=columns.find((c:string)=>/^(course|intended course)$/i.test(c.trim()));
          const zoneCol=columns.find((c:string)=>/^(zone|status)$/i.test(c.trim()));
          const remarksCol=columns.find((c:string)=>/^remarks?$/i.test(c.trim()));
          const zone=reportZone(record);
          const zoneBackground:Record<string,string>={red:"#fee2e2",yellow:"#fef3c7",green:"#dcfce7",black:"#e5e7eb",cnr:"#e0e7ff"};
          return <tr key={record.id} style={{backgroundColor:zoneBackground[zone]||undefined}}>
           {isAdmin&&<td><input type="checkbox" aria-label={`Select record ${record.id}`} checked={selectedRecordIds.includes(record.id)} onChange={e=>toggleRecordSelection(record.id,e.target.checked)}/></td>}
           {columns.map((col:string)=>{
            const normalized=col.trim().toLowerCase();
            if(gradeCol===col)return <td key={col}><select className="field" aria-label="Grade" value={String(record.row_data?.[col]||record.student_level||"").toLowerCase().replace(/^class\s+/,"")} onChange={e=>void updateDatasetRecord(record.id,"student_level",e.target.value,col)}><option value="">Select grade</option>{["11","12","dropper"].map(x=><option key={x} value={x}>{x}</option>)}</select></td>;
            if(courseCol===col)return <td key={col}><select className="field" aria-label="Course" value={String(record.row_data?.[col]||record.intended_course||"").toLowerCase().replace(/^other$/,"others")} onChange={e=>void updateDatasetRecord(record.id,"intended_course",e.target.value,col)}><option value="">Select course</option>{["engineering","medical","csit","others"].map(x=><option key={x} value={x}>{x}</option>)}</select></td>;
            if(zoneCol===col)return <td key={col}><div className="dataset-zone-control"><select className="field" aria-label="Zone" value={zone} onChange={e=>void updateDatasetRecord(record.id,"status",e.target.value,col)}><option value="">Select zone</option>{["black","red","yellow","green","cnr"].map(x=><option key={x} value={x}>{x.toUpperCase()}</option>)}</select>{!isAdmin&&<button type="button" className="btn secondary" onClick={()=>void logAnotherDatasetCall(record.id)}>Log call</button>}</div></td>;
            if(remarksCol===col)return <td key={col}><input className="field" aria-label="Remarks" defaultValue={String(record.row_data?.[col]??record.remarks??"")} key={record.id+":"+String(record.row_data?.[col]??record.remarks??"")} placeholder="Add remarks" onBlur={e=>{if(e.target.value!==String(record.row_data?.[col]??record.remarks??""))void updateDatasetRecord(record.id,"remarks",e.target.value,col);}}/></td>;
            if(/^(phone|phone number|mobile|mobile number|contact|contact number)$/i.test(normalized)){const phone=String(record.row_data?.[col]??"").trim();const dial=phone.replace(/[^0-9+*#,;]/g,"");return <td key={col} title={phone}>{phone?<a className="phone-link" href={"tel:"+dial} aria-label={"Call "+phone}>{phone}</a>:"—"}</td>;}
            return <td key={col} title={String(record.row_data?.[col]??"")}>{String(record.row_data?.[col]??"—")}</td>;
           })}
           {!gradeCol&&<td><select className="field" aria-label="Grade" value={record.student_level||""} onChange={e=>void updateDatasetRecord(record.id,"student_level",e.target.value)}><option value="">Select grade</option>{["11","12","dropper"].map(x=><option key={x} value={x}>{x}</option>)}</select></td>}
           {!courseCol&&<td><select className="field" aria-label="Course" value={record.intended_course||""} onChange={e=>void updateDatasetRecord(record.id,"intended_course",e.target.value)}><option value="">Select course</option>{["engineering","medical","csit","others"].map(x=><option key={x} value={x}>{x}</option>)}</select></td>}
           {!zoneCol&&<td><div className="dataset-zone-control"><select className="field" aria-label="Zone" value={zone} onChange={e=>void updateDatasetRecord(record.id,"status",e.target.value)}><option value="">Select zone</option>{["black","red","yellow","green","cnr"].map(x=><option key={x} value={x}>{x.toUpperCase()}</option>)}</select>{!isAdmin&&<button type="button" className="btn secondary" onClick={()=>void logAnotherDatasetCall(record.id)}>Log call</button>}</div></td>}
           {!remarksCol&&<td><input className="field" aria-label="Remarks" defaultValue={record.remarks||""} key={record.id+":"+(record.remarks||"")} placeholder="Add remarks" onBlur={e=>{if(e.target.value!==(record.remarks||""))void updateDatasetRecord(record.id,"remarks",e.target.value);}}/></td>}
           {isAdmin&&<td><div className="dataset-assignment"><select className="field" aria-label="Assign record to staff" value={record.assigned_to||""} disabled={assigningRecords.includes(record.id)} onChange={e=>void assignDatasetRecord(record.id,e.target.value)}><option value="">Unassigned</option>{staffMembers.map(member=><option key={member.id} value={member.id}>{member.username}{member.full_name?" — "+member.full_name:""}</option>)}</select></div></td>}
           {isAdmin&&<td><button className="btn danger" onClick={()=>void removeDatasetRow(dataset.id,record.id)}>Remove</button></td>}
          </tr>
         })}
        </tbody>
       </table>
       {!dataset.records?.length&&<p className="muted" style={{padding:14}}>{isAdmin?"No records in this workbook.":"No records are assigned to your account in this workbook."}</p>}
      </div>
     </>
    )}
   </div>
  ))
 )}
 <div id="records" className="toolbar"><div style={{fontWeight:700,marginRight:"auto"}}>Student call records <span className="muted">({filtered.length})</span></div><input className="field" style={{maxWidth:280}} placeholder="Search name, phone, college…" value={search} onChange={e=>setSearch(e.target.value)}/></div>
 <div className="tablewrap protected-data" onCopy={e=>e.preventDefault()} onCut={e=>e.preventDefault()} onContextMenu={e=>e.preventDefault()} onDragStart={e=>e.preventDefault()} onSelect={e=>e.preventDefault()}><table><thead><tr><th>Student</th><th>Phone</th><th>College</th><th>Status</th><th>Student type</th><th>Last update</th><th>Action</th></tr></thead><tbody>{filtered.map(s=><tr key={s.id}><td><b>{s.full_name||"—"}</b><div className="muted">{s.roll_number}</div></td><td>{s.phone?<a className="phone-link" href={"tel:"+String(s.phone).trim().replace(/[^0-9+*#,;]/g,"")} aria-label={"Call "+s.phone}>{s.phone}</a>:"—"}</td><td>{s.college_name||"—"}</td><td>{s.status?<span className={"pill "+s.status}>{statuses.find(x=>x[0]===s.status)?.[1]||s.status}</span>:"—"}</td><td>{[s.student_level,s.intended_course].filter(Boolean).join(" · ")||"—"}</td><td>{s.updated_at?new Date(s.updated_at).toLocaleDateString():"—"}</td><td><button className="btn secondary" onClick={()=>setSelected(s)}>Update call</button></td></tr>)}</tbody></table>{filtered.length===0&&<p className="muted" style={{padding:20}}>No assigned records found.</p>}</div>
 {selected&&<div className="card" style={{marginTop:18}}><div style={{display:"flex",justifyContent:"space-between"}}><h3 style={{marginTop:0}}>Update call · {selected.full_name}</h3><button className="btn secondary" onClick={()=>setSelected(null)}>Close</button></div><form onSubmit={saveCall}><label>Call status</label><select className="field" name="status" defaultValue={selected.status||"cnr"} style={{margin:"6px 0 14px"}}>{statuses.map(([v,l])=><option value={v} key={v}>{l}</option>)}</select><label>Student level</label><select className="field" name="level" defaultValue={selected.student_level||""} style={{margin:"6px 0 14px"}}><option value="">Select</option>{["Class 11","Class 12","Dropper"].map(x=><option key={x}>{x}</option>)}</select><label>Intended course</label><select className="field" name="course" defaultValue={selected.intended_course||""} style={{margin:"6px 0 14px"}}><option value="">Select</option>{["Medical","Engineering","CSIT","Other"].map(x=><option key={x}>{x}</option>)}</select><label>Remarks</label><textarea className="field" name="remarks" rows={3} defaultValue={selected.remarks||""} style={{margin:"6px 0 14px"}}/><button className="btn" disabled={saving}>{saving?"Saving…":"Save call update"}</button></form></div>}
 <div className="card protected-data" style={{marginTop:18}} onCopy={e=>e.preventDefault()} onCut={e=>e.preventDefault()} onContextMenu={e=>e.preventDefault()} onDragStart={e=>e.preventDefault()} onSelect={e=>e.preventDefault()}><h3 style={{marginTop:0}}>Recent call activity</h3>{recentActivity.length?recentActivity.map((l:any)=><div key={l.id} style={{padding:"9px 0",borderBottom:"1px solid #edf0f4",fontSize:13}}><b>{l.student?.full_name||"Student"}</b> · {l.status} <span className="muted">· {new Date(l.created_at).toLocaleString()}</span><div className="muted">{l.remarks}</div></div>):<p className="muted">No call activity yet.</p>}</div>
 </>}
 </section></div><p className="muted" style={{fontSize:11,marginTop:22}}>This workspace uses a visible account watermark. Web browsers cannot reliably detect or block operating-system screenshots; protect records with Supabase access policies.</p></main>;
}