"use client";
import { ArrowLeft } from "lucide-react";
import { ACTIVE_BUYER_STAGES, normalizeStage, stageLabel } from "@/lib/model";
import { useCRM } from "../context";
import { Heading } from "../WorkPages";

export default function ClientAnalytics() {
  const { data, go } = useCRM();
  const leads = data.leads;
  const total = leads.length;

  const byStage = ACTIVE_BUYER_STAGES.map((s) => ({
    stage: s,
    count: leads.filter((l) => normalizeStage(l.stage) === s).length,
  }));

  const bySource = Object.entries(
    leads.reduce<Record<string, number>>((acc, l) => {
      acc[l.source] = (acc[l.source] || 0) + 1;
      return acc;
    }, {}),
  ).sort((a, b) => b[1] - a[1]);

  const closed = leads.filter(
    (l) => normalizeStage(l.stage) === "Deal Closed",
  ).length;
  const qualified = leads.filter(
    (l) => normalizeStage(l.stage) !== "New Leads",
  ).length;
  const ongoing = leads.filter(
    (l) => !["Deal Closed", "Deal Cancel"].includes(normalizeStage(l.stage)),
  ).length;
  const conversion = total ? Math.round((closed / total) * 100) : 0;
  const openFollowUps = data.followUps.filter(
    (f) => f.status === "Scheduled" || f.status === "Snoozed",
  ).length;

  return (
    <div className="page-enter">
      <Heading title="Client Analytics" description="Leads by stage, source, conversion rate and follow-ups.">
        <button className="btn secondary" onClick={() => go("Dashboard")}>
          <ArrowLeft size={15} />
          Back to dashboard
        </button>
      </Heading>

      <div className="client-kpis buyer-kpis">
        {[
          { label: "Total leads", value: total },
          { label: "Qualified leads", value: qualified },
          { label: "Ongoing", value: ongoing },
          { label: "Closed deals", value: closed },
          { label: "Conversion rate", value: `${conversion}%` },
          { label: "Open follow-ups", value: openFollowUps },
        ].map((k) => (
          <div className="panel client-kpi" key={k.label}>
            <span>
              <small>{k.label}</small>
              <b>{k.value}</b>
            </span>
          </div>
        ))}
      </div>

      <div className="dash-sales-row">
        <section className="panel dash-sales-card">
          <div className="panel-head">
            <div>
              <h2>Leads by stage</h2>
            </div>
          </div>
          <div className="dash-funnel">
            {byStage.map(({ stage, count }) => (
              <div className="dash-funnel-row" key={stage}>
                <span>{stageLabel(stage)}</span>
                <div>
                  <i
                    style={{
                      width: `${total ? (count / total) * 100 : 0}%`,
                    }}
                  />
                </div>
                <b>{count}</b>
              </div>
            ))}
          </div>
        </section>

        <section className="panel dash-sales-card">
          <div className="panel-head">
            <div>
              <h2>Leads by source</h2>
            </div>
          </div>
          <div className="dash-funnel">
            {bySource.map(([source, count]) => (
              <div className="dash-funnel-row" key={source}>
                <span>{source}</span>
                <div>
                  <i
                    style={{
                      width: `${total ? (count / total) * 100 : 0}%`,
                    }}
                  />
                </div>
                <b>{count}</b>
              </div>
            ))}
            {!bySource.length && <p>No leads yet.</p>}
          </div>
        </section>
      </div>
    </div>
  );
}
