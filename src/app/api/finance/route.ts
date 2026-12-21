import {
  clean,
  financeContext,
  financeEvent,
  financeFailure,
  guardOrigin,
  normalizeLoan,
  numberInput,
  requireCondition,
  saveLoanProfile,
} from "@/lib/finance-service";
import { evaluateLender } from "@/lib/loan-eligibility";
import {
  APPLICATION_STAGES,
  DOCUMENT_STATUSES,
  DOCUMENT_TYPES,
  EMPLOYMENTS,
  PROPERTY_TYPES,
  PURPOSES,
  csvList,
  docReadiness,
} from "@/lib/loan-model";
import {
  addAudit,
  createLender,
  createLoanApplication,
  deleteLender,
  deleteLoanApplication,
  deleteLoanApplicationsByClientId,
  deleteLoanProfilesByClientId,
  deleteVaultDocument,
  findLenderById,
  findLoanApplicationByClientAndLender,
  findLoanApplicationById,
  findLoanProfileByClientId,
  findVaultDocumentById,
  listLoanApplications,
  listVaultDocuments,
  updateClient,
  updateLender,
  updateLoanApplication,
  updateVaultDocument,
} from "@/lib/sheets-store";
import {
  isSheetQuotaError,
  SHEET_QUOTA_ERROR_MESSAGE,
  withSheetRequestCache,
} from "@/lib/sheets-db";
import { loadWorkspace } from "@/lib/workspace";
import { NextRequest } from "next/server";

export async function POST(req: NextRequest) {
  return withSheetRequestCache(async () => {
    try {
    guardOrigin(req);
    const ctx = await financeContext(req);
    const { action, payload: p = {} } = await req.json();
    let id: number | undefined;
    let message = "Changes saved";

    if (action === "loan.save") {
      ctx.loanAccess();
      ctx.allow("manageLoans");
      const c = await ctx.client(numberInput(p.clientId, "Client", 1));
      const saved = await saveLoanProfile(c.id, normalizeLoan(p), ctx.user);
      id = saved.id;
      message = "Loan profile saved — lender matches recalculated";
    } else if (action === "loan.delete") {
      ctx.loanAccess();
      ctx.allow("manageLoans");
      const c = await ctx.client(numberInput(p.clientId, "Client", 1));
      await deleteLoanApplicationsByClientId(c.id);
      await deleteLoanProfilesByClientId(c.id);
      await updateClient(c.id, {
        homeLoan: false,
        updatedAt: new Date().toISOString(),
      });
      await financeEvent(
        c.id,
        ctx.user,
        "profile",
        "Loan profile and linked applications deleted.",
      );
      id = c.id;
      message = "Loan profile deleted";
    } else if (action === "lender.save") {
      ctx.allow("manageLenders");
      const name = clean(p.name, 100);
      requireCondition(name.length > 1, "Enter the lender’s name.");
      const employments = csvList(clean(p.employments, 200)),
        propertyTypes = csvList(clean(p.propertyTypes, 200)),
        docs = csvList(clean(p.requiredDocuments, 500));
      const purposes = csvList(clean(p.purposes, 200));
      requireCondition(
        purposes.length && purposes.every((v) => PURPOSES.includes(v as never)),
        "Select supported loan purposes.",
      );
      requireCondition(
        employments.length &&
          employments.every((v) => EMPLOYMENTS.includes(v as never)),
        "Select supported employment types.",
      );
      requireCondition(
        propertyTypes.length &&
          propertyTypes.every((v) => PROPERTY_TYPES.includes(v as never)),
        "Select supported property types.",
      );
      requireCondition(
        docs.length && docs.every((v) => DOCUMENT_TYPES.includes(v as never)),
        "Select valid required document categories.",
      );
      const now = new Date().toISOString();
      const values = {
        name,
        purposes: purposes.join(", "),
        kind: ["Bank", "Housing finance", "NBFC", "Financer"].includes(p.kind)
          ? (p.kind as string)
          : "Bank",
        product: clean(p.product, 120) || "Home loan",
        rateBps: numberInput(
          Number(p.rate) * 100,
          "Interest rate (basis points)",
          100,
          3000,
        ),
        feeBps: numberInput(
          Number(p.fee) * 100,
          "Processing fee (basis points)",
          0,
          500,
        ),
        minCreditScore: numberInput(
          p.minCreditScore,
          "Minimum credit score",
          300,
          900,
        ),
        minMonthlyIncome: numberInput(
          p.minMonthlyIncome,
          "Minimum income",
          1000,
          20000000,
        ),
        maxFoir: numberInput(p.maxFoir, "Maximum FOIR", 10, 80),
        maxLtv: numberInput(p.maxLtv, "Maximum LTV", 10, 95),
        minAge: numberInput(p.minAge, "Minimum age", 18, 60),
        maxAgeAtMaturity: numberInput(
          p.maxAgeAtMaturity,
          "Maturity age",
          21,
          85,
        ),
        minEmploymentMonths: numberInput(
          p.minEmploymentMonths,
          "Work history",
          0,
          120,
        ),
        maxTenureYears: numberInput(p.maxTenureYears, "Maximum tenure", 1, 35),
        minAmount: numberInput(
          p.minAmount,
          "Minimum amount",
          50000,
          1000000000,
        ),
        maxAmount: numberInput(
          p.maxAmount,
          "Maximum amount",
          50000,
          2000000000,
        ),
        employments: employments.join(", "),
        propertyTypes: propertyTypes.join(", "),
        requiredDocuments: docs.join(", "),
        cities: clean(p.cities, 400) || "All cities",
        contactName: clean(p.contactName, 100),
        contactEmail: clean(p.contactEmail, 200),
        turnaroundDays: numberInput(p.turnaroundDays, "Turnaround", 1, 90),
        notes: clean(p.notes, 2000),
        active: p.active !== false,
        reviewedAt: now,
        updatedAt: now,
      };
      requireCondition(
        values.maxAmount >= values.minAmount,
        "Maximum loan must be at least the minimum.",
      );
      requireCondition(
        values.maxAgeAtMaturity > values.minAge,
        "Maturity age must exceed minimum applicant age.",
      );
      requireCondition(
        !values.contactEmail ||
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.contactEmail),
        "Enter a valid lender contact email.",
      );
      if (p.id) {
        const existing = await findLenderById(numberInput(p.id, "Lender", 1));
        requireCondition(existing, "Lender not found.", 404);
        await updateLender(existing.id, values);
        id = existing.id;
      } else {
        const created = await createLender({
          ...values,
          verticals: "Real estate",
          minAnnualTurnover: 0,
          minBusinessMonths: 0,
          commodities: "All commodities",
          collateralTypes: "All collateral",
          color: clean(p.color, 20) || "sage",
          demo: false,
        });
        id = created.id;
      }
      await addAudit(
        ctx.user.id,
        ctx.user.name,
        "Lender norms updated",
        `${values.name}: eligibility norms updated. Client matches recalculate from the current policy.`,
      );
      message = "Lender policy saved — matches now use these norms";
    } else if (action === "lender.toggle") {
      ctx.allow("manageLenders");
      const lenderId = numberInput(p.id, "Lender", 1);
      const existing = await findLenderById(lenderId);
      requireCondition(existing, "Lender not found.", 404);
      await updateLender(lenderId, {
        active: p.active === true,
        updatedAt: new Date().toISOString(),
      });
      message = p.active
        ? "Lender activated for matching"
        : "Lender paused — excluded from new matches";
    } else if (action === "lender.delete") {
      ctx.allow("manageLenders");
      const lenderId = numberInput(p.id, "Lender", 1);
      const existing = await findLenderById(lenderId);
      requireCondition(existing, "Lender not found.", 404);
      const linkedApps = (await listLoanApplications()).filter(
        (a) => a.lenderId === lenderId,
      );
      requireCondition(
        linkedApps.length === 0,
        "Cannot delete this lender because loan applications reference it. Pause the lender instead.",
        400,
      );
      await deleteLender(lenderId);
      await addAudit(
        ctx.user.id,
        ctx.user.name,
        "Lender deleted",
        `${existing.name} (${existing.product}) removed.`,
      );
      id = lenderId;
      message = "Lender deleted";
    } else if (action === "loan.application.create") {
      ctx.loanAccess();
      ctx.allow("manageLoans");
      const c = await ctx.client(numberInput(p.clientId, "Client", 1));
      const profile = await findLoanProfileByClientId(c.id);
      const lender = await findLenderById(numberInput(p.lenderId, "Lender", 1));
      requireCondition(
        c.homeLoan && profile,
        "Complete the client’s loan intake first.",
      );
      requireCondition(
        profile.consent,
        "Record the client’s consent before creating an application.",
      );
      requireCondition(lender?.active, "This lender is not currently active.");
      const match = evaluateLender(profile, lender);
      requireCondition(
        match.status === "Strong match",
        "Complete the intake and resolve any failed policy checks before creating a lender application.",
      );
      const duplicate = await findLoanApplicationByClientAndLender(
        c.id,
        lender.id,
      );
      requireCondition(
        !duplicate,
        "This client already has an application with this lender. Open Applications to update it.",
        409,
      );
      const app = await createLoanApplication({
        clientId: c.id,
        lenderId: lender.id,
        status: "Draft",
        reference: "",
        requestedAmount: profile.requestedAmount,
        sanctionedAmount: 0,
        rateBps: lender.rateBps,
        tenureYears: profile.tenureYears,
        notes: "",
        createdById: ctx.user.id,
      });
      id = app.id;
      await financeEvent(
        c.id,
        ctx.user,
        "application",
        `A local application draft was opened for ${lender.name}. Nothing has been sent to the lender.`,
      );
      message = "Application draft created — no lender submission made";
    } else if (action === "loan.application.update") {
      ctx.loanAccess();
      ctx.allow("manageLoans");
      const app = await findLoanApplicationById(
        numberInput(p.id, "Application", 1),
      );
      requireCondition(app, "Application not found.", 404);
      const c = await ctx.client(app.clientId);
      requireCondition(
        APPLICATION_STAGES.includes(p.status),
        "Choose a valid application stage.",
      );
      const transitions: Record<string, string[]> = {
        Draft: ["Documents pending", "Ready for submission", "Withdrawn"],
        "Documents pending": ["Draft", "Ready for submission", "Withdrawn"],
        "Ready for submission": ["Documents pending", "Submitted", "Withdrawn"],
        Submitted: ["Under review", "Declined", "Withdrawn"],
        "Under review": [
          "Documents pending",
          "Sanctioned",
          "Declined",
          "Withdrawn",
        ],
        Sanctioned: ["Disbursed", "Withdrawn"],
        Disbursed: [],
        Declined: ["Draft"],
        Withdrawn: ["Draft"],
      };
      requireCondition(
        p.status === app.status || transitions[app.status]?.includes(p.status),
        "That stage change is not available. Follow the application workflow.",
      );
      const profile = await findLoanProfileByClientId(c.id);
      const lender = await findLenderById(app.lenderId);
      requireCondition(
        profile && lender,
        "Loan intake or lender policy missing.",
      );
      if (["Ready for submission", "Submitted"].includes(p.status)) {
        requireCondition(
          lender.active,
          "Reactivate this lender before preparing a submission.",
        );
        requireCondition(
          evaluateLender(profile, lender).status === "Strong match",
          "Resolve missing information or failed lender checks before submission.",
        );
        const docs = (await listVaultDocuments()).filter(
          (d) => d.clientId === c.id,
        );
        requireCondition(
          docReadiness(
            profile,
            docs.filter((d) => c.demo || !d.demo),
            lender,
          ).complete,
          "Every required document must be verified and unexpired before marking this application ready or submitted.",
        );
        requireCondition(
          profile.requestedAmount === app.requestedAmount &&
            profile.tenureYears === app.tenureYears &&
            lender.rateBps === app.rateBps,
          "This draft’s financing snapshot has changed. Save it as Draft first to refresh its amount, rate and tenure.",
        );
      }
      const reference = clean(p.reference, 120);
      if (
        ["Submitted", "Under review", "Sanctioned", "Disbursed"].includes(
          p.status,
        )
      )
        requireCondition(
          reference,
          "Add the actual lender’s reference number for this stage.",
        );
      const sanctioned = numberInput(
        p.sanctionedAmount,
        "Sanctioned amount",
        0,
        app.requestedAmount,
      );
      if (["Sanctioned", "Disbursed"].includes(p.status))
        requireCondition(
          sanctioned > 0,
          "Record a sanctioned amount before this stage.",
        );
      const snapshot =
        p.status === "Draft"
          ? {
              requestedAmount: profile.requestedAmount,
              rateBps: lender.rateBps,
              tenureYears: profile.tenureYears,
            }
          : {};
      await updateLoanApplication(app.id, {
        ...snapshot,
        status: p.status,
        reference,
        notes: clean(p.notes, 3000),
        sanctionedAmount: sanctioned,
        updatedAt: new Date().toISOString(),
      });
      await financeEvent(
        c.id,
        ctx.user,
        "application",
        `${lender.name} application updated from ${app.status} to ${p.status}. Advisor-tracked status; no automatic bank submission.`,
      );
      message = "Application tracking updated";
    } else if (action === "loan.application.delete") {
      ctx.loanAccess();
      ctx.allow("manageLoans");
      const app = await findLoanApplicationById(
        numberInput(p.id, "Application", 1),
      );
      requireCondition(app, "Application not found.", 404);
      await ctx.client(app.clientId);
      await deleteLoanApplication(app.id);
      await financeEvent(
        app.clientId,
        ctx.user,
        "application",
        `Loan application #${app.id} deleted.`,
      );
      id = app.id;
      message = "Loan application deleted";
    } else if (action === "document.review" || action === "document.delete") {
      ctx.allow("viewVault");
      ctx.allow("reviewDocuments");
      const doc = await findVaultDocumentById(
        numberInput(p.id, "Document", 1),
      );
      requireCondition(doc, "Document not found.", 404);
      await ctx.client(doc.clientId);
      if (action === "document.delete") {
        await deleteVaultDocument(doc.id);
        await financeEvent(
          doc.clientId,
          ctx.user,
          "document",
          `${doc.category} file removed from the vault.`,
        );
        message = "Document permanently deleted";
      } else {
        requireCondition(
          DOCUMENT_STATUSES.includes(p.status),
          "Choose a valid review outcome.",
        );
        const note = clean(p.note, 1500);
        requireCondition(
          p.status !== "Needs correction" || note,
          "Add a note explaining the correction needed.",
        );
        requireCondition(
          p.status !== "Verified" ||
            !doc.expiresAt ||
            Date.parse(doc.expiresAt) > Date.now(),
          "An expired document cannot be verified. Upload an updated copy.",
        );
        await updateVaultDocument(doc.id, {
          status: p.status,
          note,
          reviewedById: ctx.user.id,
          updatedAt: new Date().toISOString(),
        });
        await financeEvent(
          doc.clientId,
          ctx.user,
          "document",
          `${doc.category} marked ${p.status.toLowerCase()}.`,
        );
        message = "Document review saved";
      }
    } else {
      throw new Error("Unknown finance action");
    }

    return Response.json({
      ok: true,
      id,
      message,
      data: await loadWorkspace(ctx.user.id),
    });
  } catch (error) {
    if (isSheetQuotaError(error)) {
      return Response.json(
        { error: SHEET_QUOTA_ERROR_MESSAGE },
        { status: 429 },
      );
    }
    return financeFailure(error);
  }
  });
}
