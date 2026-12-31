"use client";
import { ArrowLeft, Building2 } from "lucide-react";
import { commissionLines } from "@/lib/finance-model";
import { money } from "@/lib/model";
import { useCRM } from "../context";
import { Heading } from "../WorkPages";

export default function UnitAnalytics() {
  const { data, go } = useCRM();
  const units = data.operations.units;
  const canMoney = data.permissions.viewFinancials;
  const m = (n: number) => (canMoney ? money(n) : "—");

  const lines = commissionLines({
    quotations: data.operations.quotations,
    properties: data.properties,
    agreements: data.operations.commissionAgreements,
    invoices: data.operations.invoices,
    units,
    leads: data.leads,
  });

  const byProperty = data.properties.map((p) => {
    const pUnits = units.filter((u) => u.propertyId === p.id);
    const sold = pUnits.filter((u) => u.status === "Sold").length;
    const booked = pUnits.filter((u) => u.status === "Booked").length;
    const remaining = pUnits.filter(
      (u) => u.status === "Available" || u.status === "On hold",
    ).length;
    const revenue = pUnits
      .filter((u) => u.status === "Sold" || u.status === "Booked")
      .reduce((n, u) => n + (u.agreementValue || u.listPrice || 0), 0);
    const propLines = lines.filter((l) => l.property.id === p.id);
    const commission = propLines.reduce((n, l) => n + l.total, 0);
    const dealsClosed = sold;
    const avgTicket =
      sold + booked > 0 ? Math.round(revenue / (sold + booked)) : 0;
    return { property: p, pUnits, sold, booked, remaining, revenue, commission, dealsClosed, avgTicket };
  });

  return (
    <div className="page-enter">
      <Heading title="Unit Analytics" description="Property-wise breakdown of inventory, revenue and commission.">
        <button className="btn secondary" onClick={() => go("Dashboard")}>
          <ArrowLeft size={15} />
          Back to dashboard
        </button>
      </Heading>
      <section className="panel">
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Property</th>
                <th>Sold</th>
                <th>Booked</th>
                <th>Remaining</th>
                <th>Revenue generated</th>
                <th>Our commission</th>
                <th>Deals closed</th>
                <th>Avg. ticket size</th>
              </tr>
            </thead>
            <tbody>
              {byProperty.map((r) => (
                <tr key={r.property.id}>
                  <td>
                    <div className="person-cell">
                      <span className="large-icon mint">
                        <Building2 size={15} />
                      </span>
                      <span>
                        <b>{r.property.name}</b>
                        <small>{r.property.location}</small>
                      </span>
                    </div>
                  </td>
                  <td>{r.sold}</td>
                  <td>{r.booked}</td>
                  <td>{r.remaining}</td>
                  <td>{m(r.revenue)}</td>
                  <td>{m(r.commission)}</td>
                  <td>{r.dealsClosed}</td>
                  <td>{m(r.avgTicket)}</td>
                </tr>
              ))}
              {!byProperty.length && (
                <tr>
                  <td colSpan={8}>No properties yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
