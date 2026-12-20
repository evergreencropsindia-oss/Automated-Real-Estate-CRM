import { allocateNextDealCode, allocateNextTaskCode } from "./sheets-store";

export async function nextTaskCode(at = new Date()): Promise<string> {
  return allocateNextTaskCode(at);
}

export async function nextDealCode(at = new Date()): Promise<string> {
  return allocateNextDealCode(at);
}
