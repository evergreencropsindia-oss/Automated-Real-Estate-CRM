"use client";
import { ArrowLeft, Building2 } from "lucide-react";
import { useCRM } from "../context";
import { Heading } from "../WorkPages";

export default function BuilderAnalytics() {
  const { data, go } = useCRM();
  const developers = data.operations.developers;
  const agreements = data.operations.commissionAgreements;
  const properties = data.properties;

  const rows = developers.map((d) => {
    const projects = properties.filter((p) => p.developerId === d.id);
    const activeProjects = projects.filter((p) => p.available).length;
    const unitCounts = projects.reduce(
      (n, p) =>
        n + data.operations.units.filter((u) => u.propertyId === p.id).length,
      0,
    );
    const devAgreements = agreements.filter((a) => a.developerId === d.id);
    const activeAgreements = devAgreements.filter(
      (a) => a.status === "Active",
    ).length;
    return {
      developer: d,
      projectCount: projects.length,
      activeProjects,
      unitCounts,
      agreementCount: devAgreements.length,
      activeAgreements,
    };
  });

  return (
    <div className="page-enter">
      <Heading title="Builder Analytics" description="Builder contacts, active mandates, project unit counts and commission agreements.">
        <button className="btn secondary" onClick={() => go("Dashboard")}>
          <ArrowLeft size={15} />
          Back to dashboard
        </button>
      </Heading>

      <div className="client-kpis buyer-kpis">
        {[
          { label: "Builder / developer partners", value: developers.length },
          {
            label: "Active projects",
            value: properties.filter((p) => p.available).length,
          },
          {
            label: "Active mandates / agreements",
            value: agreements.filter((a) => a.status === "Active").length,
          },
        ].map((k) => (
          <div className="panel client-kpi" key={k.label}>
            <span>
              <small>{k.label}</small>
              <b>{k.value}</b>
            </span>
          </div>
        ))}
      </div>

      <section className="panel">
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Builder</th>
                <th>Contact</th>
                <th>Projects</th>
                <th>Active projects</th>
                <th>Units</th>
                <th>Agreements</th>
                <th>Active agreements</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.developer.id}>
                  <td>
                    <div className="person-cell">
                      <span className="large-icon mint">
                        <Building2 size={15} />
                      </span>
                      <span>
                        <b>{r.developer.name}</b>
                        <small>{r.developer.city}</small>
                      </span>
                    </div>
                  </td>
                  <td>
                    {r.developer.contactName}
                    <br />
                    <small>{r.developer.phone}</small>
                  </td>
                  <td>{r.projectCount}</td>
                  <td>{r.activeProjects}</td>
                  <td>{r.unitCounts}</td>
                  <td>{r.agreementCount}</td>
                  <td>{r.activeAgreements}</td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={7}>No builder / developer partners yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
