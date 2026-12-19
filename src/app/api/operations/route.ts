import { db } from "@/db";
import { audit, clients, commissionAgreements, dealTasks, developers, integrations, leads, members, partnerProfiles, properties, propertyPhotos, quotationItems, quotations, reraProjects, tasks, worksheetDeliveries, worksheets } from "@/db/schema";
import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { NextRequest } from "next/server";
import { capture } from "@/lib/automation";
import { clean, financeContext, financeFailure, guardOrigin, numberInput, requireCondition } from "@/lib/finance-service";
import { documentColumns } from "@/lib/finance-store";
import { buildQuotation } from "@/lib/quotation";
import { fetchConfiguredFeed, sampleProjects, upsertProjects } from "@/lib/rera";
import { buildWorksheet } from "@/lib/worksheet";
import { nextDealCode, nextTaskCode } from "@/lib/task-code";
import { allocateInvoiceNumber, getInvoiceSettings, validateSettings } from "@/lib/invoice-numbering";
import { sendWorksheetToMember } from "@/lib/member-whatsapp";
import { loadWorkspace } from "@/lib/workspace";
import { AGREEMENT_BASES, MAHARASHTRA_LOCATIONS, PAYOUT_TRIGGERS, QUOTATION_STATUSES, TASK_CATEGORIES, TASK_STATUSES, VERTICALS } from "@/lib/operations-model";
import { loanProfiles, lenders, visits, loanApplications } from "@/db/schema";

export async function POST(req:NextRequest) {
  try {
    guardOrigin(req);const ctx=await financeContext(req);const {action,payload:p={}}=await req.json();
    let id:number|undefined,message="Changes saved";
    const log=async(actionName:string,detail:string)=>{await db.insert(audit).values({actorId:ctx.user.id,actorName:ctx.user.name,action:actionName,detail});};
    if(action==="developer.save") {
      requireCondition(ctx.p.managePartnerProfile||ctx.p.manageCommission||ctx.p.manageInventory,"Your role cannot manage developer partners.",403);
      const name=clean(p.name,120);requireCondition(name.length>1,"Enter the developer’s name.");
      const email=clean(p.email,200).toLowerCase();requireCondition(!email||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),"Enter a valid contact email.");
      const billingEmail=clean(p.billingEmail,200).toLowerCase();requireCondition(!billingEmail||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(billingEmail),"Enter a valid billing email.");
      const gstin=clean(p.gstin,15).toUpperCase();requireCondition(!gstin||/^[0-9A-Z]{15}$/.test(gstin),"GSTIN must be 15 characters.");
      const pan=clean(p.pan,10).toUpperCase();requireCondition(!pan||/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan),"Enter a valid 10-character PAN.");
      const values={name,legalName:clean(p.legalName,150),reraNumbers:clean(p.reraNumbers,300),contactName:clean(p.contactName,100),phone:clean(p.phone,30),email,billingEmail,gstin,pan,address:clean(p.address,400),website:clean(p.website,200),city:clean(p.city,100),notes:clean(p.notes,1500),active:p.active!==false};
      if(p.id){const [dev]=await db.select().from(developers).where(eq(developers.id,numberInput(p.id,"Developer",1)));requireCondition(dev,"Developer not found.",404);await db.update(developers).set(values).where(eq(developers.id,dev.id));id=dev.id;}else{const [dev]=await db.insert(developers).values({...values,partnerSince:new Date().toISOString()}).returning();id=dev.id;}
      await log("Developer partner saved",`${name} partner profile saved.`);message=p.id?"Developer partner updated":"Developer partner added";
    } else if(action==="agreement.save") {
      ctx.allow("manageCommission");
      const developerId=numberInput(p.developerId,"Developer",1);
      const [developer]=await db.select().from(developers).where(eq(developers.id,developerId));requireCondition(developer,"Choose a developer partner.");
      const rateBps=numberInput(p.rateBps,"Commission rate",1,2000);
      const gstBps=numberInput(p.gstBps??1800,"GST rate",0,2800);
      requireCondition(AGREEMENT_BASES.includes(p.basis),"Choose the commission basis.");
      requireCondition(PAYOUT_TRIGGERS.includes(p.payoutTrigger),"Choose when commission becomes payable.");
      const paymentTermsDays=numberInput(p.paymentTermsDays??30,"Payment terms",0,180);
      const effectiveFrom=new Date(`${clean(p.effectiveFrom,10)||new Date().toISOString().slice(0,10)}T00:00:00Z`);requireCondition(Number.isFinite(+effectiveFrom),"Enter a valid start date.");
      const validTo=clean(p.validTo,10)?new Date(`${clean(p.validTo,10)}T23:59:59Z`):null;requireCondition(!validTo||(Number.isFinite(+validTo)&&+validTo>+effectiveFrom),"The end date must be after the start date.");
      const developerProject=clean(p.developerProject,160);
      const status=p.status==="Paused"?"Paused":"Active";
      const supersede = p.supersede === true;
      let clash: { id: number } | undefined;
      if(status==="Active"){
        const peers=await db.select().from(commissionAgreements).where(and(eq(commissionAgreements.developerId,developerId),eq(commissionAgreements.status,"Active"),eq(commissionAgreements.developerProject,developerProject)));
        clash=peers.find(a=>a.id!==Number(p.id||0)&&Date.parse(a.effectiveFrom)<=(validTo?+validTo:Infinity)&&(!a.validTo||Date.parse(a.validTo)>=+effectiveFrom));
        requireCondition(!clash||supersede,`An active agreement already covers ${developerProject||"all projects"} for these dates. Tick “replace the existing agreement”, pause it, or choose different validity dates.`);
      }
      const values={developerId,memberId:null,developerProject,rateBps,feeBps:0,gstBps,basis:p.basis as string,payoutTrigger:p.payoutTrigger as string,paymentTermsDays,effectiveFrom:effectiveFrom.toISOString(),validTo:validTo?validTo.toISOString():null,terms:clean(p.terms,3000),notes:clean(p.notes,1000),status,updatedAt:new Date().toISOString()};
      if(p.id){const [agreement]=await db.select().from(commissionAgreements).where(eq(commissionAgreements.id,numberInput(p.id,"Agreement",1)));requireCondition(agreement,"Agreement not found.",404);await db.update(commissionAgreements).set(values).where(eq(commissionAgreements.id,agreement.id));id=agreement.id;}
      else {const [agreement]=await db.insert(commissionAgreements).values(values).returning();id=agreement.id;}
      if(clash&&supersede)await db.update(commissionAgreements).set({status:"Paused",notes:"Superseded by a newer agreement.",updatedAt:new Date().toISOString()}).where(eq(commissionAgreements.id,clash.id));
      await log("Developer agreement saved",`${developer.name} · ${developerProject||"all projects"} · ${(rateBps/100).toFixed(2)}% of ${values.basis.toLowerCase()} · ${values.payoutTrigger}.`);message="Agreement terms saved";
    } else if(action==="agreement.status") {
      ctx.allow("manageCommission");const [agreement]=await db.select().from(commissionAgreements).where(eq(commissionAgreements.id,numberInput(p.id,"Agreement",1)));
      requireCondition(agreement,"Agreement not found.",404);const status=p.status==="Active"?"Active":"Paused";
      if(status==="Active"){const peers=await db.select().from(commissionAgreements).where(and(eq(commissionAgreements.developerId,agreement.developerId),eq(commissionAgreements.status,"Active"),eq(commissionAgreements.developerProject,agreement.developerProject)));requireCondition(!peers.some(a=>a.id!==agreement.id&&(!a.validTo||!agreement.validTo||Date.parse(a.validTo)>=Date.parse(agreement.effectiveFrom))),"Another active agreement covers the same scope. Pause it first.");}
      await db.update(commissionAgreements).set({status,updatedAt:new Date().toISOString()}).where(eq(commissionAgreements.id,agreement.id));
      await log("Developer agreement status",`Agreement #${agreement.id} is now ${status}.`);message=`Agreement ${status.toLowerCase()}`;
    } else if(action==="property.link") {
      requireCondition(ctx.p.managePartnerProfile||ctx.p.manageInventory,"Your role cannot change project inventory.",403);
      const [property]=await db.select().from(properties).where(eq(properties.id,numberInput(p.propertyId,"Property",1)));requireCondition(property,"Property not found.",404);
      const developerId=p.developerId?numberInput(p.developerId,"Developer",1):null;
      if(developerId){const [dev]=await db.select().from(developers).where(eq(developers.id,developerId));requireCondition(dev,"Developer not found.",404);}
      await db.update(properties).set({developerId,projectName:clean(p.projectName,160)||property.projectName||property.name,phase:clean(p.phase,60),reraNumber:clean(p.reraNumber,60)}).where(eq(properties.id,property.id));
      await log("Inventory linked",`${property.name} ${developerId?"linked to developer partner":"unlinked from developer"}.`);message=developerId?"Inventory linked to developer":"Inventory unlinked";
    } else if(action==="partner.save") {
      ctx.allow("managePartnerProfile");
      const memberId=p.id&&ctx.p.viewAllClients?numberInput(p.id,"Partner",1):ctx.user.id;
      const [partner]=await db.select().from(members).where(eq(members.id,memberId));
      requireCondition(partner,"Partner account not found.",404);
      const firmName=clean(p.firmName,120);requireCondition(firmName.length>1,"Enter your firm or partner name.");
      const gstin=clean(p.gstin,30).toUpperCase();requireCondition(!gstin||/^[0-9A-Z]{15}$/.test(gstin),"Enter a valid 15-character GSTIN or leave it blank.");
      const values={firmName,partnerType:clean(p.partnerType,80)||"Channel Partner",gstin,region:clean(p.region,100),districts:clean(p.districts,300),verticals:clean(p.verticals,200)||"Real estate",commissionBps:numberInput(p.commissionBps,"Commission basis points",0,5000),about:clean(p.about,1200),status:"Active",updatedAt:new Date().toISOString()};
      const [saved]=await db.insert(partnerProfiles).values({...values,memberId}).onConflictDoUpdate({target:partnerProfiles.memberId,set:values}).returning();id=saved.id;
      await log("Partner profile updated",`${firmName} profile saved; ${values.commissionBps/100}% indicative commission.`);message="Partner profile saved";
    } else if(action==="member.whatsapp") {
      const memberId=p.id&&ctx.p.manageTeam?numberInput(p.id,"Team member",1):ctx.user.id;
      const phone=clean(p.personalWhatsapp,30).replace(/[^+\d]/g,"");const optIn=p.worksheetOptIn===true;
      requireCondition(optIn?/^\+?\d{8,16}$/.test(phone):!phone||/^\+?\d{8,16}$/.test(phone),"Enter a valid WhatsApp number with country code.");
      await db.update(members).set({personalWhatsapp:phone,worksheetOptIn:optIn}).where(eq(members.id,memberId));
      await log("Worksheet delivery preference saved",`${ctx.user.name} updated their daily worksheet WhatsApp preferences.`);message="Worksheet delivery preferences saved";
    } else if(action==="quotation.create") {
      ctx.allow("manageBilling");ctx.allow("viewFinancials");
      const client=await ctx.client(numberInput(p.clientId,"Client",1));
      const vertical=VERTICALS.includes(p.vertical)?p.vertical:"Real estate";
      const [property]=p.propertyId?await db.select().from(properties).where(eq(properties.id,numberInput(p.propertyId,"Property",1))):[];
      const [lender]=p.lenderId?await db.select().from(lenders).where(eq(lenders.id,numberInput(p.lenderId,"Lender",1))):[];
      const [profile]=await db.select().from(loanProfiles).where(eq(loanProfiles.clientId,client.id));
      requireCondition(property||profile?.propertyValue,"Select a property or save a financing intake with a property value.");
      const calc=buildQuotation({vertical,property,lender,profile,state:clean(p.state,60)||"Maharashtra",loanAmount:Math.round(Number(p.loanAmount||0)*100000)||profile?.requestedAmount,advisoryFeeBps:numberInput(p.advisoryFeeBps,"Advisory fee basis points",0,500),legalFee:numberInput(p.legalFee,"Legal fee",0,1000000),valuationFee:numberInput(p.valuationFee,"Valuation fee",0,1000000),includeBrokerage:p.includeBrokerage!==false});
      const reference=`EST-Q-${Date.now().toString(36).toUpperCase().slice(-7)}`;
      const [quote]=await db.insert(quotations).values({reference,clientId:client.id,propertyId:property?.id??null,lenderId:lender?.id??null,vertical,status:"Draft",propertyValue:calc.propertyValue,loanAmount:calc.loanAmount,subtotal:calc.subtotal,taxTotal:calc.taxTotal,grandTotal:calc.grandTotal,cashRequirement:calc.cashRequirement,note:clean(p.note,2000),validUntil:new Date(Date.now()+14*86400000).toISOString(),createdById:ctx.user.id}).returning();
      await db.insert(quotationItems).values(calc.lines.map(l=>({...l,quotationId:quote.id})));id=quote.id;
      await log("Quotation created",`${reference} for ${client.name} · ${calc.lines.length} estimated expense lines.`);message=`Quotation created with ${calc.lines.length} cost lines`;
    } else if(action==="quotation.status") {
      ctx.allow("manageBilling");const [quote]=await db.select().from(quotations).where(eq(quotations.id,numberInput(p.id,"Quotation",1)));
      requireCondition(quote,"Quotation not found.",404);await ctx.client(quote.clientId);requireCondition(QUOTATION_STATUSES.includes(p.status),"Choose a valid quotation stage.");
      const allowed:Record<string,string[]>={Draft:["Shared","Accepted","Expired","Cancelled"],Shared:["Accepted","Expired","Cancelled"],Accepted:["Cancelled"],Invoiced:[],Expired:["Draft"],Cancelled:["Draft"]};
      requireCondition(p.status!=="Invoiced","Use “Convert to invoice” to invoice a quotation.");
      requireCondition(p.status===quote.status||allowed[quote.status]?.includes(p.status),"That quotation stage change is not available.");
      const invoiceNumber=quote.invoiceNumber;
      await db.update(quotations).set({status:p.status,invoiceNumber,updatedAt:new Date().toISOString()}).where(eq(quotations.id,quote.id));
      await log("Quotation status updated",`${quote.reference} changed from ${quote.status} to ${p.status}.`);message=`Quotation ${p.status.toLowerCase()}`;
    } else if(action==="deal.status") {
      ctx.allow("manageTasks");
      const [deal]=await db.select().from(dealTasks).where(eq(dealTasks.id,numberInput(p.id,"Deal task",1)));
      requireCondition(deal,"Deal task not found.",404);
      if(deal.clientId)await ctx.client(deal.clientId);else requireCondition(ctx.p.viewAllClients||deal.assigneeId===ctx.user.id,"This deal is outside your scope.",403);
      requireCondition(["Open","In progress","Closed"].includes(p.status),"Choose a valid deal status.");
      await db.update(dealTasks).set({status:p.status as string,stage:p.stage?clean(p.stage,40):deal.stage,updatedAt:new Date().toISOString()}).where(eq(dealTasks.id,deal.id));
      await log("Deal task updated",`${deal.code} → ${p.status}.`);message=`${deal.code} updated`;
    } else if(action==="photo.remove") {
      requireCondition(ctx.p.manageInventory||ctx.p.managePartnerProfile,"Your role cannot remove property photos.",403);
      const [photo]=await db.select().from(propertyPhotos).where(eq(propertyPhotos.id,numberInput(p.id,"Photo",1)));
      requireCondition(photo,"Photo not found.",404);
      await db.delete(propertyPhotos).where(eq(propertyPhotos.id,photo.id));
      if(photo.isCover){const [next]=await db.select().from(propertyPhotos).where(eq(propertyPhotos.propertyId,photo.propertyId)).orderBy(propertyPhotos.sortOrder).limit(1);if(next)await db.update(propertyPhotos).set({isCover:true}).where(eq(propertyPhotos.id,next.id));}
      await log("Property photo removed",`${photo.name} removed from property #${photo.propertyId}.`);
      message="Photo removed";
    } else if(action==="photo.cover") {
      requireCondition(ctx.p.manageInventory||ctx.p.managePartnerProfile,"Your role cannot change property photos.",403);
      const [photo]=await db.select().from(propertyPhotos).where(eq(propertyPhotos.id,numberInput(p.id,"Photo",1)));
      requireCondition(photo,"Photo not found.",404);
      await db.update(propertyPhotos).set({isCover:false}).where(eq(propertyPhotos.propertyId,photo.propertyId));
      await db.update(propertyPhotos).set({isCover:true}).where(eq(propertyPhotos.id,photo.id));
      await db.update(properties).set({image:`/api/photos?id=${photo.id}`}).where(eq(properties.id,photo.propertyId));
      await log("Cover photo changed",`Photo #${photo.id} set as cover for property #${photo.propertyId}.`);
      message="Cover photo updated";
    } else if(action==="task.create") {
      ctx.allow("manageTasks");const title=clean(p.title,180);requireCondition(title.length>2,"Enter a task title.");
      requireCondition(TASK_CATEGORIES.includes(p.category),"Choose a task category.");
      const assigneeId=p.assigneeId?numberInput(p.assigneeId,"Assignee",1):ctx.user.id;
      const [assignee]=await db.select().from(members).where(and(eq(members.id,assigneeId),eq(members.active,true)));requireCondition(assignee,"Choose an active assignee.");
      const clientId=p.clientId?numberInput(p.clientId,"Client",1):null;if(clientId)await ctx.client(clientId);
      const dueAt=clean(p.dueAt,40)?new Date(clean(p.dueAt,40)).toISOString():null;
      const code=await nextTaskCode(db);
      const [task]=await db.insert(tasks).values({code,title,category:p.category,priority:["High","Normal","Low"].includes(p.priority)?p.priority:"Normal",assigneeId,clientId,relatedType:"Manual",dueAt,note:clean(p.note,2000),createdById:ctx.user.id}).returning();id=task.id;
      await log("Task created",`${title} assigned to ${assignee.name}.`);message="Pending task added";
    } else if(action==="task.status") {
      ctx.allow("manageTasks");const [task]=await db.select().from(tasks).where(eq(tasks.id,numberInput(p.id,"Task",1)));
      requireCondition(task,"Task not found.",404);if(task.clientId)await ctx.client(task.clientId);else requireCondition(ctx.p.viewAllClients||task.assigneeId===ctx.user.id,"This task is outside your scope.",403);
      requireCondition(TASK_STATUSES.includes(p.status),"Choose a valid task status.");
      await db.update(tasks).set({status:p.status,completedAt:p.status==="Completed"?new Date().toISOString():null}).where(eq(tasks.id,task.id));
      message=`Task ${p.status.toLowerCase()}`;
    } else if(action==="task.snooze") {
      ctx.allow("manageTasks");const [task]=await db.select().from(tasks).where(eq(tasks.id,numberInput(p.id,"Task",1)));requireCondition(task,"Task not found.",404);
      const date=new Date(clean(p.dueAt,40));requireCondition(Number.isFinite(+date)&&+date>Date.now(),"Choose a future date.");
      await db.update(tasks).set({dueAt:date.toISOString()}).where(eq(tasks.id,task.id));message="Task due date updated";
    } else if(action==="worksheet.generate"||action==="worksheet.dispatch") {
      ctx.allow(action==="worksheet.dispatch"?"sendWorksheet":"manageTasks");
      const date=new Date().toISOString().slice(0,10);
      const [taskRows,visitRows,leadRows,appRows,quoteRows,team]=await Promise.all([
        db.select().from(tasks),db.select().from(visits),db.select({id:leads.id,name:leads.name,memberId:leads.memberId,unread:leads.unread}).from(leads),
        db.select({status:loanApplications.status,clientId:loanApplications.clientId}).from(loanApplications),
        db.select({status:quotations.status,clientId:quotations.clientId}).from(quotations),
        db.select().from(members).where(eq(members.active,true)).orderBy(members.id),
      ]);
      const input={date,tasks:taskRows,visits:visitRows,leads:leadRows,applications:appRows,quotations:quoteRows};
      const summaries=team.map(m=>buildWorksheet(m,input));
      const [sheet]=await db.insert(worksheets).values({workDate:date,summary:`${summaries.length} member work sheets · ${summaries.reduce((n,s)=>n+s.stats.tasks,0)} pending tasks.`,createdById:ctx.user.id}).onConflictDoUpdate({target:worksheets.workDate,set:{summary:`${summaries.length} member work sheets · ${summaries.reduce((n,s)=>n+s.stats.tasks,0)} pending tasks.`,createdById:ctx.user.id}}).returning();id=sheet.id;
      let sent=0,drafts=0,failed=0;
      for(const summary of summaries) {
        const member=team.find(m=>m.id===summary.memberId)!;
        const status=action==="worksheet.dispatch"?await sendWorksheetToMember(member,summary):"Draft";
        if(status==="Sent")sent++;else if(status==="Failed")failed++;else drafts++;
        await db.insert(worksheetDeliveries).values({worksheetId:sheet.id,memberId:member.id,status,body:summary.text}).onConflictDoUpdate({target:[worksheetDeliveries.worksheetId,worksheetDeliveries.memberId],set:{status,body:summary.text}});
      }
      await log("Daily worksheet generated",`${date}: ${team.length} personal work sheets · ${sent} sent, ${drafts} drafts, ${failed} failed.`);
      message=action==="worksheet.dispatch"?`Daily worksheet dispatched: ${sent} sent, ${drafts} saved as drafts${failed?`, ${failed} failed`:""}`:`${team.length} personalized worksheets generated as drafts`;
    } else if(action==="rera.refresh") {
      ctx.allow("manageRera");const location=clean(p.location,80)||"All Maharashtra";requireCondition(MAHARASHTRA_LOCATIONS.includes(location as never),"Choose a Maharashtra location.");
      requireCondition(process.env.RERA_FEED_URL,"No RERA_FEED_URL is configured. Add a normalized registry feed in server environment, or use the illustrative sample feed.",400);
      let records;try{records=await fetchConfiguredFeed(location);}catch(e){requireCondition(false,e instanceof Error?e.message:"Could not refresh the registry feed.",400);}
      const result=await upsertProjects(records);
      await log("RERA feed refreshed",`${location}: ${result.received} normalized project rows received.`);message=`${result.received} registered projects received for ${location}`;
    } else if(action==="rera.sample") {
      ctx.allow("manageRera");const result=await upsertProjects(sampleProjects().map(r=>({...r,dataSource:"Sample feed"})));
      await db.insert(integrations).values({source:"RERA Maharashtra",status:"Sample feed",detail:"Illustrative Maharashtra project records. Configure RERA_FEED_URL for a real normalized registry feed.",updatedAt:new Date().toISOString()}).onConflictDoUpdate({target:integrations.source,set:{status:"Sample feed",detail:"Illustrative Maharashtra project records. Configure RERA_FEED_URL for a real normalized registry feed.",updatedAt:new Date().toISOString()}});
      message=`${result.received} illustrative Maharashtra project records loaded`;
    } else if(action==="rera.generateLeads") {
      ctx.allow("manageRera");const location=clean(p.location,80)||"All Maharashtra";requireCondition(MAHARASHTRA_LOCATIONS.includes(location as never),"Choose a Maharashtra location.");
      const limit=Math.min(20,Math.max(1,numberInput(p.limit||10,"Lead count",1,20)));
      const locationCondition=or(eq(reraProjects.district,location),eq(reraProjects.taluka,location));
      const condition=location==="All Maharashtra"?isNull(reraProjects.leadId):and(isNull(reraProjects.leadId),locationCondition);
      const projects=await db.select().from(reraProjects).where(condition).orderBy(desc(reraProjects.registrationDate)).limit(limit);
      requireCondition(projects.length,"No unclaimed recently registered projects match this location.");
      let created=0;
      for(const project of projects) {
        const lead=await capture({name:project.promoter||project.projectName,source:"RERA Maharashtra",externalId:`rera:${project.registrationNumber}`,location:project.taluka||project.district,demo:project.dataSource==="Sample feed"});
        if(lead){await db.update(reraProjects).set({leadId:lead.id}).where(eq(reraProjects.id,project.id));if(lead.clientId)await db.update(clients).set({company:project.promoter,vertical:"Real estate"}).where(eq(clients.id,lead.clientId));created++;}
      }
      await log("RERA leads generated",`${location}: ${created} recently registered projects converted into advisor leads.`);message=`${created} ${location} projects added to the lead inbox`;id=created;
    } else throw new Error("Unknown operations action");
    return Response.json({ok:true,id,message,data:await loadWorkspace(ctx.user.id)});
  }catch(error){return financeFailure(error);}
}
