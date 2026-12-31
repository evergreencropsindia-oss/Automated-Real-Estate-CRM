"use client";
import type { Workspace } from "@/lib/model";
import { createContext, useContext } from "react";
export const PAGES = [
  "Dashboard",
  "Unit Analytics",
  "Client Analytics",
  "Builder Analytics",
  "Clients",
  "Property inventory",
  "Unit inventory",
  "Site visits",
  "Sales pipeline",
  "Follow-ups",
  "Lead inbox",
  "RERA leads",
  "Quotations",
  "Invoices",
  "Receipts",
  "Finance records",
  "Home loans",
  "Lenders & norms",
  "Document vault",
  "Pending tasks",
  "Daily worksheet",
  "Developer partners",
  "Reports",
  "Business profile",
  "Automations",
  "Integrations",
  "Users & team",
  "Access control",
  "Settings",
] as const;
export const WORKSPACE_PAGES: Page[] = ["Dashboard", "Clients", "Property inventory", "Unit inventory", "Site visits", "Sales pipeline", "Follow-ups"];
export const LEADGEN_PAGES: Page[] = ["Lead inbox", "RERA leads"];
export const BOOKS_PAGES: Page[] = ["Quotations", "Invoices", "Receipts", "Finance records"];
export const FINANCE_PAGES: Page[] = ["Home loans", "Lenders & norms", "Document vault"];
export const OPERATIONS_PAGES: Page[] = ["Pending tasks", "Daily worksheet"];
export const GROWTH_PAGES: Page[] = ["Developer partners"];
export const REPORT_PAGES: Page[] = ["Reports"];
export const MANAGEMENT_PAGES: Page[] = ["Business profile", "Automations", "Integrations", "Users & team", "Access control"];
export type Page = (typeof PAGES)[number];
export type ModalState = {
  kind: string;
  id?: number;
  leadId?: number;
  propertyId?: number;
  clientId?: number;
  lenderId?: number;
  tab?: string;
  category?: string;
  source?: string;
} | null;
export type ActionResult = { ok: boolean; message?: string; id?: number };
export type Crm = {
  data: Workspace;
  page: Page;
  go: (p: Page) => void;
  openLead: (id: number) => void;
  closeLead: () => void;
  modal: ModalState;
  open: (s: NonNullable<ModalState>) => void;
  close: () => void;
  act: (
    action: string,
    payload: Record<string, unknown>,
    quiet?: boolean,
  ) => Promise<ActionResult>;
  refresh: () => Promise<void>;
  busy: boolean;
  notify: (s: string) => void;
};
export const CRMContext = createContext<Crm | null>(null);
export function useCRM() {
  const ctx = useContext(CRMContext);
  if (!ctx) throw new Error("Workspace is not ready");
  return ctx;
}
