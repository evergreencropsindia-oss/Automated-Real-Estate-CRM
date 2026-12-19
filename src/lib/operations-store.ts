import { db } from "@/db";
import { clients, commissionAgreements, dealTasks, developers, financeEvents, integrations, invoiceItems, invoiceSettings, invoices, leads, activities, propertyPhotos, visits, lenders, loanApplications, loanProfiles, members, partnerProfiles, permissions, properties, quotationItems, quotations, receipts, reraProjects, settings, tasks, worksheetDeliveries, worksheets } from "@/db/schema";
import { and, ne, notLike, isNotNull } from "drizzle-orm";
import { commissionLines } from "./finance-model";
import { nextNumber, recalcInvoice, writeItems } from "./finance-ledger";
import { openDealTask } from "./deal-task";
import { desc, eq, inArray, or, sql } from "drizzle-orm";
import { privateAccessEnabled } from "./access";
import { adminPermission, defaultPermission, type Permission } from "./permissions";
import { sampleProjects, upsertProjects } from "./rera";
export type OperationsData = Awaited<ReturnType<typeof loadOperations>>;
export async function ensureOperations() {
  await db.transaction(async tx=>{
    await tx.execute(sql`select pg_advisory_xact_lock(851948)`);
    const [prefs]=await tx.select().from(settings).limit(1);
    const [partnerCount]=await tx.select({total:sql<number>`count(*)::int`}).from(partnerProfiles);
    if(!partnerCount?.total) {
      const partners=await tx.select().from(members).where(eq(members.role,"Channel Partner"));
      for(const p of partners)await tx.insert(partnerProfiles).values({memberId:p.id,firmName:`${p.name.split(" ")[0]} & Associates`,partnerType:"Channel Partner",region:"Maharashtra",districts:"Pune, Mumbai Suburban, Thane",verticals:"Real estate, MSME",commissionBps:75,about:"Illustrative partner profile for the sample workspace."});
    }
    const [quoteCount]=await tx.select({total:sql<number>`count(*)::int`}).from(quotations);
    if(!quoteCount?.total && !privateAccessEnabled()) {
      const {buildQuotation}=await import("./quotation");
      const book=await tx.select().from(clients).orderBy(clients.id).limit(8);
      const catalog=await tx.select().from(properties).orderBy(properties.id);
      const lenderRows=await tx.select().from(lenders).orderBy(lenders.id);
      const [admin]=await tx.select().from(members).where(eq(members.role,"Admin")).limit(1);
      for(let i=0;i<book.length;i++) {
        const property=catalog[i%catalog.length],lender=lenderRows[i%lenderRows.length];
        const calc=buildQuotation({vertical:"Real estate",property,lender,state:"Maharashtra",loanAmount:Math.round(property.price*.75)});
        const [quote]=await tx.insert(quotations).values({reference:`EST-Q-${String(2401+i).padStart(5,"0")}`,clientId:book[i].id,propertyId:property.id,lenderId:lender.id,vertical:"Real estate",status:["Draft","Shared","Accepted","Invoiced","Shared","Draft","Accepted","Shared"][i],propertyValue:calc.propertyValue,loanAmount:calc.loanAmount,subtotal:calc.subtotal,taxTotal:calc.taxTotal,grandTotal:calc.grandTotal,cashRequirement:calc.cashRequirement,invoiceNumber:i===3?`EST-INV-${2401+i}`:"",note:"Sample property cost estimate. Verify statutory rates before issuing a client quotation.",createdById:admin?.id,validUntil:new Date(Date.now()+14*86400000).toISOString()}).returning();
        await tx.insert(quotationItems).values(calc.lines.map(l=>({...l,quotationId:quote.id})));
      }
      const now=Date.now(),day=86400000;
      const taskRows=[
        ["Verify property papers and RERA registration","Documentation","High","Pending",-1],
        ["Share cost sheet with the client","Quotation","Normal","Pending",0],
        ["Confirm bank statement for loan file","Documentation","High","In progress",0],
        ["Schedule a second site visit","Site visit","Normal","Pending",1],
        ["Follow up on processing fee approval","Application","High","Pending",2],
        ["Collect GST and business registration","Documentation","Normal","Completed",-2],
        ["Review quotation for stamp duty change","Quotation","High","Pending",1],
        ["Send sanction letter to client","Application","Normal","Pending",3],
      ] as const;
      await tx.insert(tasks).values(taskRows.map(([title,category,priority,status,offset],i)=>({code:`TASK-${new Date(now).getFullYear()}-${String(i+1).padStart(4,"0")}`,title,category,priority,status,assigneeId:admin?.id??null,clientId:book[i%book.length].id,relatedType:"Client",dueAt:new Date(now+offset*day+36000000).toISOString(),note:"Sample operational task for the demo workspace.",completedAt:status==="Completed"?new Date(now-day).toISOString():null,createdById:admin?.id})));
      await tx.insert(reraProjects).values(sampleProjects().map(p=>({...p,createdAt:new Date(now).toISOString()}))).onConflictDoNothing();
      await tx.insert(integrations).values({source:"RERA Maharashtra",status:"Sample feed",detail:"Illustrative Maharashtra project records. Configure RERA_FEED_URL for a real normalized registry feed.",updatedAt:new Date().toISOString()}).onConflictDoNothing();
    }
    if(!prefs?.realEstateOnly) {
      if(!privateAccessEnabled()) await retireOtherVerticals(tx);
      await tx.update(settings).set({realEstateOnly:true,verticalsInitialized:true}).where(eq(settings.id,1));
    }
  });
}
type Tx=Parameters<Parameters<typeof db.transaction>[0]>[0];
async function retireOtherVerticals(tx:Tx){
  const legacy=await tx.select({id:clients.id}).from(clients).where(and(ne(clients.vertical,"Real estate"),eq(clients.demo,true)));
  const ids=legacy.map(c=>c.id);
  if(ids.length){
    const linked=await tx.select({id:leads.id}).from(leads).where(inArray(leads.clientId,ids));
    const leadIds=linked.map(l=>l.id);
    if(leadIds.length){await tx.update(reraProjects).set({leadId:null}).where(inArray(reraProjects.leadId,leadIds));await tx.delete(activities).where(inArray(activities.leadId,leadIds));await tx.delete(visits).where(inArray(visits.leadId,leadIds));await tx.delete(leads).where(inArray(leads.id,leadIds));}
    await tx.delete(clients).where(inArray(clients.id,ids));
  }
  const oldLenders=await tx.select({id:lenders.id}).from(lenders).where(and(notLike(lenders.verticals,"%Real estate%"),eq(lenders.demo,true)));
  const lenderIds=oldLenders.map(l=>l.id);
  if(lenderIds.length){await tx.delete(loanApplications).where(inArray(loanApplications.lenderId,lenderIds));await tx.delete(lenders).where(inArray(lenders.id,lenderIds));}
  await tx.update(loanProfiles).set({vertical:"Real estate"}).where(ne(loanProfiles.vertical,"Real estate"));
}
export async function ensurePartnersV2(){
  await db.transaction(async tx=>{
    await tx.execute(sql`select pg_advisory_xact_lock(851962)`);
    const [prefs]=await tx.select().from(settings).limit(1);
    if(prefs?.partnersV2)return;
    for(const role of ["Admin","Staff","Channel Partner"]) {
      const p=role==="Admin"?adminPermission():defaultPermission(role);
      await tx.update(permissions).set({manageBilling:p.manageBilling,manageTasks:p.manageTasks,sendWorksheet:p.sendWorksheet,manageRera:p.manageRera,managePartnerProfile:p.managePartnerProfile,viewReports:p.viewReports,manageCommission:p.manageCommission,deleteFinance:p.deleteFinance}).where(eq(permissions.role,role));
    }
    if(!privateAccessEnabled()) {
      await seedPartnerFinance(tx);
      const [accepted]=await tx.select({total:sql<number>`count(*)::int`}).from(quotations).where(sql`${quotations.status} in ('Accepted','Invoiced')`);
      if(!accepted?.total) await seedAcceptedBookings(tx);
    }
    await tx.update(settings).set({partnersV2:true}).where(eq(settings.id,1));
  });
}
async function seedPartnerFinance(tx:Tx){
  const devs=await tx.select().from(developers).orderBy(developers.id);
  if(!devs.length)return;
  const details=[
    {gstin:"27AAHFP1234K1Z5",pan:"AAHFP1234K",address:"Palm Grove House, Baner Road, Pune 411045",billingEmail:"accounts@palmgrove.example",notes:"Strategic partner for villa inventory. Commission released after agreement registration."},
    {gstin:"27AACCS5678L1Z2",pan:"AACCS5678L",address:"Skyline Tower, Bandra Kurla Complex, Mumbai 400051",billingEmail:"finance@skyline.example",notes:"Pays on 10% customer collection. Invoices must quote the booking reference."},
    {gstin:"27AADCC9012M1Z8",pan:"AADCC9012M",address:"Cedar Court, Hiranandani Estate, Thane 400607",billingEmail:"payables@cedar.example",notes:"Project-wise rates negotiated quarterly."},
    {gstin:"27AAJFB3456N1Z1",pan:"AAJFB3456N",address:"Brookfield Plaza, Wakad, Pune 411057",billingEmail:"ap@brookfield.example",notes:"New partner — standard terms on booking."},
  ];
  for(let i=0;i<devs.length&&i<details.length;i++) await tx.update(developers).set({...details[i],partnerSince:new Date(Date.now()-(400-i*90)*86400000).toISOString()}).where(eq(developers.id,devs[i].id));
  await tx.delete(commissionAgreements);
  const yearAgo=new Date(Date.now()-365*86400000).toISOString(),nextYear=new Date(Date.now()+365*86400000).toISOString();
  const terms=[
    {developerId:devs[0].id,developerProject:"",rateBps:200,basis:"Agreement value",payoutTrigger:"On agreement registration",paymentTermsDays:30,terms:"2.00% of agreement value on every unit sold through EstateFlow. Payable within 30 days of registration. GST extra; TDS as applicable."},
    {developerId:devs[0].id,developerProject:"Olive Garden Estate",rateBps:250,basis:"Agreement value",payoutTrigger:"On agreement registration",paymentTermsDays:30,terms:"Premium project incentive: 2.50% for Olive Garden Estate villas."},
    {developerId:devs[1]?.id,developerProject:"",rateBps:175,basis:"Basic sale price",payoutTrigger:"On 10% collection",paymentTermsDays:45,terms:"1.75% of basic sale price, released once the customer pays 10% of consideration."},
    {developerId:devs[2]?.id,developerProject:"",rateBps:150,basis:"Agreement value",payoutTrigger:"On agreement registration",paymentTermsDays:30,terms:"1.50% across Cedar Estates projects."},
    {developerId:devs[3]?.id,developerProject:"",rateBps:125,basis:"Agreement value",payoutTrigger:"On booking",paymentTermsDays:15,terms:"Introductory 1.25% on booking for the first year."},
  ].filter(t=>t.developerId);
  await tx.insert(commissionAgreements).values(terms.map(t=>({...t,developerId:t.developerId!,memberId:null,feeBps:0,gstBps:1800,status:"Active",effectiveFrom:yearAgo,validTo:nextYear,notes:"Illustrative developer agreement."})));
const [admin]=await tx.select().from(members).where(eq(members.role,"Admin")).limit(1);
  const allClients=await tx.select().from(clients);
  const quotes=await tx.select().from(quotations);
  // Client invoices for quotations already marked Invoiced.
  for(const q of quotes.filter(q=>q.status==="Invoiced"&&!q.invoiceId)) {
    const items=(await tx.select().from(quotationItems).where(eq(quotationItems.quotationId,q.id))).filter(i=>["Advisory","Professional"].includes(i.category));
    const client=allClients.find(c=>c.id===q.clientId);
    const number=await nextNumber(tx,"invoice",new Date(q.createdAt));
    const [inv]=await tx.insert(invoices).values({number,kind:"Client",clientId:q.clientId,quotationId:q.id,billToName:client?.name||"Client",billToEmail:client?.email||"",issueDate:q.updatedAt,dueDate:new Date(Date.parse(q.updatedAt)+15*86400000).toISOString(),status:"Issued",demo:true,createdById:admin?.id,notes:`Professional services for quotation ${q.reference}.`}).returning();
    const calc=await writeItems(tx,inv.id,items.map(i=>({description:i.label,quantity:1,rate:i.amount,gstBps:i.gstBps,quotationId:q.id})));
    await tx.update(invoices).set({subtotal:calc.subtotal,taxTotal:calc.taxTotal,total:calc.total}).where(eq(invoices.id,inv.id));
    await tx.update(quotations).set({invoiceId:inv.id,invoiceNumber:number}).where(eq(quotations.id,q.id));
    const rn=await nextNumber(tx,"receipt");
    await tx.insert(receipts).values({number:rn,invoiceId:inv.id,amount:calc.total,receivedAt:new Date(Date.parse(q.updatedAt)+4*86400000).toISOString(),mode:"Bank transfer",reference:"NEFT-SAMPLE-1042",demo:true,createdById:admin?.id,notes:"Sample receipt."});
    await recalcInvoice(tx,inv.id);
  }
  // One commission invoice for the first developer with eligible bookings, partially received.
  const props=await tx.select().from(properties);
  const agreements=await tx.select().from(commissionAgreements);
  const freshQuotes=await tx.select().from(quotations);
  const lines=commissionLines({quotations:freshQuotes,properties:props,agreements,invoices:[]}).filter(l=>l.agreement);
  const firstDev=lines[0]?.developerId;
  if(firstDev){
    const devLines=lines.filter(l=>l.developerId===firstDev);
    const dev=devs.find(d=>d.id===firstDev)!;
    const number=await nextNumber(tx,"invoice");
    const [inv]=await tx.insert(invoices).values({number,kind:"Developer commission",developerId:dev.id,agreementId:devLines[0].agreement!.id,billToName:dev.legalName||dev.name,billToAddress:details[devs.indexOf(dev)]?.address||"",billToGstin:details[devs.indexOf(dev)]?.gstin||"",billToEmail:details[devs.indexOf(dev)]?.billingEmail||"",issueDate:new Date(Date.now()-40*86400000).toISOString(),dueDate:new Date(Date.now()-10*86400000).toISOString(),status:"Issued",demo:true,createdById:admin?.id,notes:"Commission for units sold as per the developer partner agreement."}).returning();
    const calc=await writeItems(tx,inv.id,devLines.map(l=>({description:`Commission ${(l.rateBps/100).toFixed(2)}% on ${l.property.projectName||l.property.name} — booking ${l.quote.reference}`,quantity:1,rate:l.commission,gstBps:l.agreement!.gstBps,quotationId:l.quote.id})));
    await tx.update(invoices).set({subtotal:calc.subtotal,taxTotal:calc.taxTotal,total:calc.total}).where(eq(invoices.id,inv.id));
    await tx.update(quotations).set({commissionInvoiceId:inv.id}).where(inArray(quotations.id,devLines.map(l=>l.quote.id)));
    const rn=await nextNumber(tx,"receipt");
    const part=Math.round(calc.total*0.6);
    await tx.insert(receipts).values({number:rn,invoiceId:inv.id,amount:part-Math.round(calc.subtotal*0.05*0.6),tdsAmount:Math.round(calc.subtotal*0.05*0.6),receivedAt:new Date(Date.now()-5*86400000).toISOString(),mode:"Bank transfer",reference:"RTGS-SAMPLE-7781",demo:true,createdById:admin?.id,notes:"Part payment; 5% TDS deducted by developer."});
    await recalcInvoice(tx,inv.id);
  }
}
export async function loadOperations(clientIds:number[],memberId:number,p:Permission,leadIds:number[]=[]) {
  const scoped=(column:typeof quotations.clientId)=>inArray(column,clientIds);
  const finance=p.manageBilling||p.viewFinancials;
  const [quotes,items,taskList,sheets,deliveries,projects,partners,team,developerRows,agreements,invoiceRows,dealRows]=await Promise.all([
    (p.manageBilling||p.viewFinancials||p.viewReports)?db.select().from(quotations).where(scoped(quotations.clientId)).orderBy(desc(quotations.createdAt)):Promise.resolve([]),
    (p.manageBilling||p.viewFinancials||p.viewReports)?db.select().from(quotationItems).where(inArray(quotationItems.quotationId,db.select({id:quotations.id}).from(quotations).where(scoped(quotations.clientId)))).orderBy(quotationItems.sortOrder):Promise.resolve([]),
    p.manageTasks?db.select().from(tasks).where(p.viewAllClients?or(inArray(tasks.clientId,clientIds),eq(tasks.assigneeId,memberId),eq(tasks.assigneeId,memberId)):or(eq(tasks.assigneeId,memberId),inArray(tasks.clientId,clientIds))).orderBy(tasks.dueAt):Promise.resolve([]),
    p.sendWorksheet||p.manageTasks?db.select().from(worksheets).orderBy(desc(worksheets.createdAt)).limit(30):Promise.resolve([]),
    p.sendWorksheet||p.manageTasks?db.select().from(worksheetDeliveries).orderBy(desc(worksheetDeliveries.createdAt)).limit(120):Promise.resolve([]),
    p.manageRera?db.select().from(reraProjects).orderBy(desc(reraProjects.registrationDate)).limit(200):Promise.resolve([]),
    p.managePartnerProfile||p.manageAccess?db.select().from(partnerProfiles):Promise.resolve([]),
    p.sendWorksheet||p.manageTasks?db.select().from(members).orderBy(members.id):Promise.resolve([]),
    p.viewReports||p.manageInventory||p.managePartnerProfile||p.manageCommission||finance?db.select().from(developers).orderBy(developers.id):Promise.resolve([]),
    p.manageCommission||p.managePartnerProfile||p.viewReports||finance?db.select().from(commissionAgreements).orderBy(commissionAgreements.developerId,commissionAgreements.id):Promise.resolve([]),
    finance||p.viewReports?db.select().from(invoices).where(p.viewAllClients?undefined:or(inArray(invoices.clientId,clientIds),eq(invoices.createdById,memberId))).orderBy(desc(invoices.issueDate),desc(invoices.id)):Promise.resolve([] as (typeof invoices.$inferSelect)[]),
    db.select().from(dealTasks).where(p.viewAllClients ? (leadIds.length ? inArray(dealTasks.leadId,leadIds.slice(0,3000)) : undefined) : eq(dealTasks.assigneeId,memberId)).orderBy(desc(dealTasks.createdAt))
  ]);
  const invoiceIds=invoiceRows.map(i=>i.id);
  const [lineRows,receiptRows]=invoiceIds.length?await Promise.all([
    db.select().from(invoiceItems).where(inArray(invoiceItems.invoiceId,invoiceIds)).orderBy(invoiceItems.sortOrder),
    db.select().from(receipts).where(inArray(receipts.invoiceId,invoiceIds)).orderBy(desc(receipts.receivedAt),desc(receipts.id)),
  ]):[[],[]];
  const [photoRows,cfgRows]=await Promise.all([db.select({id:propertyPhotos.id,propertyId:propertyPhotos.propertyId,name:propertyPhotos.name,mimeType:propertyPhotos.mimeType,size:propertyPhotos.size,caption:propertyPhotos.caption,sortOrder:propertyPhotos.sortOrder,isCover:propertyPhotos.isCover,createdAt:propertyPhotos.createdAt}).from(propertyPhotos),db.select().from(invoiceSettings).limit(1)]);
  return {quotations:quotes,quotationItems:items,tasks:taskList,dealTasks:dealRows,propertyPhotos:photoRows,invoiceSettings:cfgRows[0]??null,worksheets:sheets,worksheetDeliveries:deliveries,reraProjects:projects,partnerProfiles:partners,team:team.map(m=>({...m,passwordHash:m.passwordHash?"set":""})),developers:developerRows,commissionAgreements:agreements,invoices:invoiceRows,invoiceItems:lineRows,receipts:receiptRows,reraFeedConfigured:!!process.env.RERA_FEED_URL,worksheetTemplate:!!process.env.WHATSAPP_WORKSHEET_TEMPLATE};
}
export async function ensureCategorySamples() {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(851963)`);
    const [existing] = await tx.select({ total: sql<number>`count(*)::int` }).from(properties).where(ne(properties.category, "Residential"));
    if ((existing?.total || 0) > 1) return;
    if (privateAccessEnabled()) return;
    const devs = await tx.select().from(developers).orderBy(developers.id);
    const rows = [
      { name: "Baner Prime Office Floor", category: "Commercial", type: "Office space", location: "Baner", city: "Pune", price: 21500000, beds: 0, baths: 4, area: 6200, carpetArea: 5100, possession: "Ready to move", image: "/images/skyline.jpg", description: "Grade-A office floor with 42 dedicated parking bays and dual power backup.", developerId: devs[0]?.id ?? null, projectName: "Palm Grove Business Park", phase: "Tower B", reraNumber: "P52100048101" },
      { name: "Wakad Retail Arcade Unit", category: "Retail", type: "High-street retail", location: "Wakad", city: "Pune", price: 9800000, beds: 0, baths: 1, area: 1150, carpetArea: 980, possession: "Dec 2026", image: "/images/brookfield.jpg", description: "Corner high-street unit with 22 ft frontage, suitable for QSR or boutique retail.", developerId: devs[1]?.id ?? null, projectName: "Skyline Retail Arcade", phase: "Block A", reraNumber: "P52100048102" },
      { name: "Hinjawali Warehouse Block", category: "Industrial", type: "Warehouse", location: "Hinjawadi", city: "Pune", price: 32000000, beds: 0, baths: 2, area: 18500, carpetArea: 17200, possession: "Ready to move", image: "/images/olive.jpg", description: "Clear-height 32 ft warehouse with dock levellers and FM2 flooring.", developerId: devs[2]?.id ?? null, projectName: "Cedar Logistics Park", phase: "Phase 2", reraNumber: "P52100048103" },
      { name: "Kharadi Residential Plot", category: "Plot / Land", type: "Residential plot", location: "Kharadi", city: "Pune", price: 7400000, beds: 0, baths: 0, area: 2400, carpetArea: 0, possession: "Immediate", image: "/images/cedar.jpg", description: "NA-sanctioned bungalow plot in a gated layout with internal roads.", developerId: devs[3]?.id ?? null, projectName: "Brookfield Meadows", phase: "Plot 14", reraNumber: "P52100048104" },
    ];
    await tx.insert(properties).values(rows.map((r) => ({ ...r, available: true })));
  });
}
/** Ensure every developer with stock has at least one accepted booking to demonstrate commission. */
export async function ensureDeveloperBookings() {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(851964)`);
    if (privateAccessEnabled()) return;
    const devs = await tx.select().from(developers).orderBy(developers.id);
    if (!devs.length) return;
    const props = await tx.select().from(properties);
    const quotes = await tx.select().from(quotations);
    const booked = new Set(quotes.filter((q) => ["Accepted", "Invoiced"].includes(q.status) && q.propertyId).map((q) => q.propertyId));
    const clientRows = await tx.select().from(clients).orderBy(clients.id);
    const [admin] = await tx.select().from(members).where(eq(members.role, "Admin")).limit(1);
    const existingRefs = new Set(quotes.map((q) => q.reference));
    let n = 0;
    for (const dev of devs) {
      const own = props.filter((p) => p.developerId === dev.id);
      if (!own.length) continue;
      if (own.some((p) => booked.has(p.id))) continue;
      const prop = own[0];
      let ref = `EST-Q-${String(2700 + ++n).padStart(5, "0")}`;
      while (existingRefs.has(ref)) ref = `EST-Q-${String(2700 + ++n).padStart(5, "0")}`;
      existingRefs.add(ref);
      const client = clientRows[(dev.id * 7) % Math.max(1, clientRows.length)];
      if (!client) continue;
      const [q] = await tx.insert(quotations).values({
        reference: ref, clientId: client.id, propertyId: prop.id, vertical: "Real estate", status: "Accepted",
        propertyValue: prop.price, loanAmount: Math.round(prop.price * 0.75), subtotal: prop.price, taxTotal: 0,
        grandTotal: prop.price, cashRequirement: Math.round(prop.price * 0.25),
        note: "Sample accepted booking used for developer commission accrual.", createdById: admin?.id,
        validUntil: new Date(Date.now() + 14 * 86400000).toISOString(),
        updatedAt: new Date(Date.now() - (dev.id * 2 + 1) * 86400000).toISOString(),
        createdAt: new Date(Date.now() - (dev.id * 2 + 2) * 86400000).toISOString(),
      }).returning();
      await tx.insert(quotationItems).values([
        { quotationId: q.id, category: "Property", label: "Property consideration", detail: prop.projectName || prop.name, amount: prop.price, gstBps: 0, sortOrder: 0 },
        { quotationId: q.id, category: "Advisory", label: "Transaction advisory fee", detail: "0.50% of consideration", amount: Math.round(prop.price * 0.005), gstBps: 1800, sortOrder: 1 },
      ]);
    }
  });
}
/** Backfill a deal task ID for legacy leads created before this feature existed. */
export async function ensureDealTasks() {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(851972)`);
    if (privateAccessEnabled()) return;
    const all = await tx.select().from(leads).orderBy(leads.id);
    const existing = await tx.select({ leadId: dealTasks.leadId }).from(dealTasks);
    const have = new Set(existing.map((x) => x.leadId));
    const missing = all.filter((l) => !have.has(l.id));
    for (const l of missing) await openDealTask(tx, { id: l.id, name: l.name, clientId: l.clientId, memberId: l.memberId, stage: l.stage }, null);
  });
}
export async function ensureReportSeed() {
  await db.transaction(async tx=>{
    await tx.execute(sql`select pg_advisory_xact_lock(851949)`);
    const [count]=await tx.select({total:sql<number>`count(*)::int`}).from(developers);
    if(count?.total)return;
    if(privateAccessEnabled())return;
    const rows=await tx.insert(developers).values([
      {name:"Palm Grove Developments",legalName:"Palm Grove Constructions LLP",reraNumbers:"P52100047101",contactName:"Sales desk",phone:"+91 80 4100 1001",email:"sales@palmgrove.example",city:"Bengaluru",color:"sage"},
      {name:"Skyline Group",legalName:"Skyline Heights Developers Pvt Ltd",reraNumbers:"P52100047102",contactName:"Channel sales",phone:"+91 80 4100 1002",email:"channel@skyline.example",city:"Bengaluru",color:"violet"},
      {name:"Cedar Estates",legalName:"Cedar Living Projects Pvt Ltd",reraNumbers:"P52100047103",contactName:"Partner team",phone:"+91 80 4100 1003",email:"partners@cedar.example",city:"Bengaluru",color:"peach"},
      {name:"Brookfield Living",legalName:"Brookfield Urban Homes LLP",reraNumbers:"P52100047104",contactName:"Sales office",phone:"+91 80 4100 1004",email:"sales@brookfield.example",city:"Bengaluru",color:"blue"},
    ]).returning();
    const catalog=await tx.select().from(properties).orderBy(properties.id);
    const projects=["Palm Grove Villas","Skyline Residences","The Cedar House","Parkside Heights","Olive Garden Estate","Brookfield Avenue"];
    for(let i=0;i<catalog.length;i++) {
      const dev=rows[i===0||i===4?0:i===1?1:i===2||i===3?2:3];
      await tx.update(properties).set({developerId:dev.id,projectName:projects[i],phase:i%3===0?"Phase 1":i%3===1?"Phase 2":"Phase 3",reraNumber:`P52100047${110+i}`}).where(eq(properties.id,catalog[i].id));
    }
    if(!privateAccessEnabled()) {
      const team=await tx.select().from(members).orderBy(members.id);
      const admin=team.find(m=>m.role==="Admin"),partner=team.find(m=>m.role==="Channel Partner"),staff=team.find(m=>m.role==="Staff");
      const agreements=[
        {memberId:partner?.id,developerId:rows[0].id,developerProject:"",rateBps:150,feeBps:20,gstBps:1800,status:"Active",notes:"Illustrative partner commission: 1.5% of accepted booking value."},
        {memberId:partner?.id,developerId:rows[1].id,developerProject:"Skyline Residences",rateBps:125,feeBps:15,gstBps:1800,status:"Active",notes:"Illustrative project-specific partner commission."},
        {memberId:staff?.id,developerId:rows[0].id,developerProject:"",rateBps:75,feeBps:20,gstBps:1800,status:"Active",notes:"Illustrative advisor referral commission."},
        {memberId:admin?.id,developerId:rows[2].id,developerProject:"The Cedar House",rateBps:100,feeBps:25,gstBps:1800,status:"Active",notes:"Illustrative project-specific developer agreement."},
        {memberId:null,developerId:rows[3].id,developerProject:"",rateBps:175,feeBps:20,gstBps:1800,status:"Paused",notes:"Illustrative paused agreement."},
      ];
      await tx.insert(commissionAgreements).values(agreements.map(a=>({...a,memberId:a.memberId??null,developerProject:a.developerProject})));
    }
  });
}
export async function refreshRera(location:string) {
  const {fetchConfiguredFeed}=await import("./rera");
  return upsertProjects(await fetchConfiguredFeed(location));
}

async function seedAcceptedBookings(tx:Tx){
  const [admin]=await tx.select().from(members).where(eq(members.role,"Admin")).limit(1);
// Accepted bookings spread across every developer so commission accrues for each partner.
  const catalog2=await tx.select().from(properties).orderBy(properties.id);
  const book2=await tx.select().from(clients).orderBy(clients.id).limit(24);
  const existingRefs=new Set((await tx.select({reference:quotations.reference}).from(quotations)).map(x=>x.reference));
  for(let i=0;i<catalog2.length;i++){
    const prop=catalog2[i],devId=prop.developerId;if(!devId)continue;
    const client=book2[(i*5+2)%book2.length];if(!client)continue;
    const ref=`EST-Q-${String(2600+i).padStart(5,"0")}`;if(existingRefs.has(ref))continue;
    const saleValue=prop.price;
    const [q]=await tx.insert(quotations).values({reference:ref,clientId:client.id,propertyId:prop.id,vertical:"Real estate",status:i%3===2?"Invoiced":"Accepted",propertyValue:saleValue,loanAmount:Math.round(saleValue*.75),subtotal:saleValue,taxTotal:0,grandTotal:saleValue,cashRequirement:Math.round(saleValue*.25),note:"Sample accepted booking used for developer commission accrual.",createdById:admin?.id,validUntil:new Date(Date.now()+14*86400000).toISOString(),updatedAt:new Date(Date.now()-(i*3+2)*86400000).toISOString(),createdAt:new Date(Date.now()-(i*3+3)*86400000).toISOString()}).returning();
    await tx.insert(quotationItems).values([
      {quotationId:q.id,category:"Property",label:"Property consideration",detail:prop.projectName||prop.name,amount:saleValue,gstBps:0,sortOrder:0},
      {quotationId:q.id,category:"Advisory",label:"Transaction advisory fee",detail:"0.50% of consideration",amount:Math.round(saleValue*.005),gstBps:1800,sortOrder:1},
    ]);
  }
}
