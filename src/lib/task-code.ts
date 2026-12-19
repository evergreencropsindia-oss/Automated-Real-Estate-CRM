import { db } from "@/db";
import { dealTasks, tasks } from "@/db/schema";
import { sql } from "drizzle-orm";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

async function allocate(tx: Tx, kind: "task" | "deal", at = new Date()) {
  const year = at.getFullYear();
  const lock = kind === "task" ? 851970 : 851971;
  await tx.execute(sql`select pg_advisory_xact_lock(${lock})`);
  const table = kind === "task" ? tasks : dealTasks;
  const prefix = kind === "task" ? "TASK" : "DEAL";
  const [row] = await tx.select({ n: sql<number>`count(*)::int` }).from(table);
  let seq = Number(row?.n || 0) + 1;
  let code = `${prefix}-${year}-${String(seq).padStart(4, "0")}`;
  for (let i = 0; i < 100; i++) {
    const [exists] = await tx.select({ id: table.id }).from(table).where(sql`${table.code} = ${code}`).limit(1);
    if (!exists) break;
    seq++;
    code = `${prefix}-${year}-${String(seq).padStart(4, "0")}`;
  }
  return code;
}
export const nextTaskCode = (tx: Tx, at?: Date) => allocate(tx, "task", at);
export const nextDealCode = (tx: Tx, at?: Date) => allocate(tx, "deal", at);
