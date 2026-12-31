"use client";
import { roleLabel } from "@/lib/permissions";
import { SOURCES } from "@/lib/model";
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Check,
  FileSpreadsheet,
  CheckCheck,
  Clock3,
  Link2,
  MessageCircle,
  Play,
  Save,
  Search,
  Settings2,
  ShieldCheck,
  Store,
  Trash2,
  UserRoundPlus,
  UsersRound,
  Workflow,
  Zap,
} from "lucide-react";
import { useState } from "react";
import { useCRM } from "./context";
import { Avatar, Empty, PanelHead, SourceIcon, downloadExcel } from "./ui";
import { Heading } from "./WorkPages";

export function Automations() {
  const { data, act, open, busy, openLead } = useCRM();
  const admin = data.permissions.manageSettings;
  const [lead, setLead] = useState(
    String(data.leads.find((l) => l.demo)?.id || ""),
  );
  const [reply, setReply] = useState(
    "I’m looking for a 3 BHK in Whitefield, up to ₹2 crore, with at least 2,000 sqft.",
  );
  const [tested, setTested] = useState(false);
  const rules = [
    {
      key: "qualify" as const,
      title: "WhatsApp qualification",
      description:
        "Collect budget, preferred location, bedrooms, and area from incoming replies.",
      trigger: "New WhatsApp reply",
      Icon: MessageCircle,
      tint: "mint",
    },
    {
      key: "matching" as const,
      title: "Inventory matching",
      description:
        "Find available homes that meet a buyer’s requirements and share a personalized shortlist.",
      trigger: "Requirements collected",
      Icon: Building2,
      tint: "lilac",
    },
    {
      key: "followup" as const,
      title: "No-reply follow-up",
      description: `Prepare a friendly reminder when an opted-in lead hasn’t replied for ${data.settings.followupDays} days.`,
      trigger: `${data.settings.followupDays} days without a reply`,
      Icon: Clock3,
      tint: "apricot",
    },
  ];
  return (
    <div className="page-enter">
      <Heading
        title="Automations"
        description="Let your workspace handle the routine, so you can focus on relationships."
      />
      <div className="automation-hero">
        <div className="hero-eyebrow">
          <i />
          WORKFLOW ENGINE
        </div>
        <h2>Your always-on assistant</h2>
        <p>
          {rules.filter((r) => data.settings[r.key]).length} active workflows
          keeping your lead journey moving.
        </p>
        <div className="workflow-art">
          <span>
            <UsersRound size={22} />
          </span>
          <i />
          <span>
            <Workflow size={25} />
          </span>
          <i />
          <span>
            <CheckCheck size={22} />
          </span>
        </div>
      </div>
      <div className="section-label">
        <h2>Workspace workflows</h2>
        <span>3 workflows</span>
      </div>
      <div className="automation-grid">
        {rules.map((r) => (
          <section className="panel rule-card" key={r.key}>
            <div className="rule-top">
              <span className={`large-icon ${r.tint}`}>
                <r.Icon size={22} />
              </span>
              <button
                className={`toggle ${data.settings[r.key] ? "on" : ""}`}
                role="switch"
                aria-checked={data.settings[r.key]}
                aria-label={`Enable ${r.title}`}
                disabled={!admin || busy}
                onClick={() =>
                  act("settings.save", { [r.key]: !data.settings[r.key] })
                }
              >
                <i />
              </button>
            </div>
            <h3>{r.title}</h3>
            <p>{r.description}</p>
            <div className="rule-trigger">
              <Zap size={13} />
              {r.trigger}
            </div>
            {r.key === "followup" ? (
              <button
                className="text-action"
                onClick={() => open({ kind: "followupSettings" })}
              >
                Configure reminder <ArrowRight size={13} />
              </button>
            ) : (
              <button
                className="text-action"
                onClick={() => open({ kind: "workflow", source: r.key })}
              >
                View workflow <ArrowRight size={13} />
              </button>
            )}
          </section>
        ))}
      </div>
      <section className="panel tester">
        <PanelHead
          title="Workflow tester"
          subtitle="Try a sample reply to see qualification and property matching in action."
        />
        <div className="tester-body">
          <div className="form-grid">
            <label className="field">
              Sample lead
              <select
                value={lead}
                onChange={(e) => {
                  setLead(e.target.value);
                  setTested(false);
                }}
              >
                {data.leads
                  .filter((l) => l.demo)
                  .slice(0, 25)
                  .map((l) => (
                    <option value={l.id} key={l.id}>
                      {l.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="field">
              Incoming WhatsApp reply
              <textarea
                value={reply}
                onChange={(e) => {
                  setReply(e.target.value);
                  setTested(false);
                }}
                rows={3}
              />
            </label>
          </div>
          <div className="tester-footer">
            <span className="inline-icon">
              <ShieldCheck size={14} />
              Sample mode · no external messages
            </span>
            <button
              className="btn primary"
              disabled={busy || !lead || !reply.trim()}
              onClick={async () => {
                const result = await act("lead.reply", {
                  id: Number(lead),
                  body: reply,
                });
                setTested(result.ok);
              }}
            >
              <Play size={14} />
              Run test
            </button>
          </div>
          {tested && (
            <div className="inline-success">
              <Check size={15} />
              Reply processed. The profile and conversation are updated.
              <button onClick={() => openLead(Number(lead))}>
                View result <ArrowUpRight size={13} />
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
export function Integrations() {
  const { data, open, go } = useCRM();
  const sources = [...SOURCES, "WhatsApp"];
  const desc: Record<string, string> = {
    "Meta Ads": "Capture enquiries from Facebook and Instagram lead forms.",
    "Google Ads":
      "Bring Google lead form submissions directly into your inbox.",
    Website: "Connect your website forms with a secure lead capture webhook.",
    "Property portal": "Receive enquiries from your property listing partners.",
    "RERA Maharashtra": "Recently registered Maharashtra projects from a configured registry feed.",
    WhatsApp: "Qualify leads, share matching homes, and automate reminders.",
  };
  const rows = sources.map(
    (source) =>
      data.integrations.find((i) => i.source === source) || {
        source,
        status: "Not connected",
        detail: "",
        verifyToken: "",
        updatedAt: "",
      },
  );
  return (
    <div className="page-enter">
      <Heading
        title="Integrations"
        description="Connect your lead sources and communication channels in one place."
      >
        <button
          className="btn secondary"
          onClick={() => go("Business profile")}
        >
          <Store size={15} />
          Business autopilot
        </button>
      </Heading>
      <div className="integration-intro">
        <span className="large-icon mint">
          <Link2 size={22} />
        </span>
        <div>
          <h3>One profile. Every conversation.</h3>
          <p>
            {data.business.whatsappStatus === "Not configured"
              ? "Save your business details to auto-configure WhatsApp qualification, matching, routing and reminders."
              : `${data.business.name}’s WhatsApp desk is ${data.business.whatsappStatus.toLowerCase()}. The profile applied its routing and message templates automatically.`}
          </p>
        </div>
        <button
          className="btn secondary"
          onClick={() => go("Business profile")}
        >
          {data.business.whatsappStatus === "Not configured"
            ? "Auto-configure"
            : "Review setup"}
          <ArrowRight size={14} />
        </button>
      </div>
      <div className="section-label">
        <h2>Available connections</h2>
        <span>
          {rows.filter((r) => r.status === "Connected").length} live ·{" "}
          {rows.filter((r) => r.status !== "Not connected").length} configured
        </span>
      </div>
      <div className="integration-grid">
        {rows.map((row) => {
          const source = row.source;
          const label =
            row.status === "Connected"
              ? "Connected"
              : row.status === "Auto-configured"
                ? "Auto-configured"
                : row.status === "Ready for credentials"
                  ? "Ready"
                  : "Not connected";
          return (
            <section className="panel integration-card" key={source}>
              <div className="rule-top">
                <span className="integration-symbol">
                  <SourceIcon source={source} size={26} />
                </span>
                <span
                  className={`status-pill ${row.status === "Connected" ? "enabled" : row.status !== "Not connected" ? "ready" : ""}`}
                >
                  {label}
                </span>
              </div>
              <h3>
                {source === "Website"
                  ? "Website forms"
                  : source === "Property portal"
                    ? "Property portals"
                    : source === "WhatsApp"
                      ? "WhatsApp Business"
                      : source}
              </h3>
              <p>{row.detail || desc[source]}</p>
              <button
                className="btn secondary full"
                onClick={() => open({ kind: "connect", source })}
              >
                <Settings2 size={14} />
                {row.status === "Connected"
                  ? "Connection details"
                  : "Set up connection"}
              </button>
            </section>
          );
        })}
      </div>
    </div>
  );
}
export function Team() {
  const { data, go, act, busy } = useCRM();
  const isAdmin = data.currentMember.role === "Admin";
  const manage = isAdmin && data.permissions.manageTeam;
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<(typeof data.members)[number] | null>(null);
  const [q, setQ] = useState("");
  const [role, setRole] = useState("All roles");
  if (!isAdmin) {
    return (
      <div className="page-enter">
        <Heading title="Users & team" description="Manage workspace user accounts, usernames, passwords, and roles." />
        <section className="panel">
          <Empty icon={ShieldCheck} title="Administrator access required">
            Only workspace administrators can view or manage user accounts.
          </Empty>
        </section>
      </div>
    );
  }
  const activeAdmins = data.members.filter((x) => x.role === "Admin" && x.active).length;
  const rows = data.members.filter((m) => (role === "All roles" || m.role === role) && `${m.name} ${m.username} ${m.email} ${m.title}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="page-enter">
      <Heading title="Users & team" description="Add users, assign roles, manage sign-in and see the book each person owns.">
        {data.permissions.manageAccess && <button className="btn secondary" onClick={() => go("Access control")}><ShieldCheck size={15} />Role permissions</button>}
        {data.permissions.exportData && <button className="btn secondary" onClick={() => downloadExcel("estateflow-users", "users").then(() => undefined, () => undefined)}><FileSpreadsheet size={15} />Export Excel</button>}
        {manage && <button className="btn primary" onClick={() => setEditing("new")}><UserRoundPlus size={16} />Add user</button>}
      </Heading>
      <div className="team-summary users-summary">
        {[["Admin", "Masters", "mint"], ["Staff", "Admins", "lilac"], ["Channel Partner", "Channel partners", "apricot"]].map(([r, label, tint]) => (
          <div className="panel team-summary-card" key={r}><span className={`large-icon ${tint}`}><UsersRound size={20} /></span><span><b>{data.members.filter((m) => m.role === r && m.active).length}</b><small>{label}</small></span></div>
        ))}
        <div className="panel team-summary-card"><span className="large-icon sky"><ShieldCheck size={20} /></span><span><b>{data.members.filter((m) => m.passwordHash === "set").length}</b><small>With sign-in password</small></span></div>
      </div>
      <section className="panel">
        <div className="table-toolbar"><label className="search-box"><Search size={15} /><input aria-label="Search users" placeholder="Search users..." value={q} onChange={(e) => setQ(e.target.value)} /></label><label className="select-wrap"><select aria-label="Filter role" value={role} onChange={(e) => setRole(e.target.value)}>{["All roles", "Admin", "Staff", "Channel Partner"].map((r) => <option key={r} value={r}>{r === "All roles" ? r : roleLabel(r)}</option>)}</select></label></div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>User</th><th>Username</th><th>Role & title</th><th>Phone</th><th>Clients</th><th>Open leads</th><th>Monthly target</th><th>Sign-in</th><th>Status</th>{manage && <th />}</tr></thead><tbody>
          {rows.map((m) => {
            const cannotDelete = m.id === data.currentMember.id || (m.role === "Admin" && m.active && activeAdmins < 2);
            return (
              <tr key={m.id} className={m.active ? "" : "inactive-row"}>
                <td><div className="person-cell"><Avatar name={m.name} color={m.color} photo={m.name === "Alex Morgan"} /><span><b>{m.name}{m.id === data.currentMember.id && <span className="soft-badge tiny">You</span>}</b><small>{m.email || m.username}</small></span></div></td>
                <td className="muted"><code>{m.username || m.email}</code></td>
                <td><span className="role-label">{roleLabel(m.role)}</span><small className="cell-sub">{m.title}</small></td>
                <td className="muted">{m.phone || "—"}</td>
                <td>{data.clients.filter((c) => c.ownerId === m.id).length}</td>
                <td>{data.leads.filter((l) => l.memberId === m.id && l.stage !== "Deal Closed").length}</td>
                <td className="muted">{m.monthlyTarget ? `₹${(m.monthlyTarget / 100000).toLocaleString("en-IN")} L` : "Not set"}</td>
                <td><span className={`finance-status ${m.passwordHash === "set" ? "positive" : "neutral-status"}`}><i />{m.passwordHash === "set" ? "Password set" : "No password"}</span></td>
                <td><span className={`status-pill ${m.active ? "enabled" : ""}`}>{m.active ? "Active" : "Inactive"}</span></td>
                {manage && <td><div className="row-actions"><button className="btn secondary mini-btn" onClick={() => setEditing(m.id)}>Edit</button><button className="icon-btn outlined danger-text" aria-label={`Delete ${m.name}`} title={cannotDelete ? "Cannot delete your own account or the last active Admin" : `Delete ${m.name}`} disabled={cannotDelete || busy} onClick={() => setConfirmDelete(m)}><Trash2 size={14} /></button></div></td>}
              </tr>
            );
          })}
        </tbody></table></div>
      </section>
      <p className="users-note"><ShieldCheck size={13} />In a private deployment, users sign in with their username (or email) and the password set here (or a CRM_AUTH_ACCOUNTS record). Passwords are stored only as salted scrypt hashes and are never shown again.</p>
      {editing !== null && <UserEditor id={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
      {confirmDelete && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setConfirmDelete(null)}>
          <div className="modal confirm-modal" role="dialog" aria-modal="true" aria-label="Delete user">
            <div className="modal-body">
              <h3>Delete user {confirmDelete.name}?</h3>
              <p>This permanently removes {confirmDelete.username || confirmDelete.email} from the workspace and unassigns their clients. This action is recorded in the audit log.</p>
            </div>
            <div className="modal-footer">
              <button className="btn secondary" onClick={() => setConfirmDelete(null)}>Keep user</button>
              <button className="btn danger" disabled={busy} onClick={async () => { const r = await act("member.delete", { id: confirmDelete.id }); if (r.ok) setConfirmDelete(null); }}><Trash2 size={14} />Delete user</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
function UserEditor({ id, onClose }: { id?: number; onClose: () => void }) {
  const { data, act, busy } = useCRM();
  const m = data.members.find((x) => x.id === id);
  const [error, setError] = useState("");
  const self = m?.id === data.currentMember.id;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" role="dialog" aria-modal="true" aria-label={m ? `Edit ${m.name}` : "Add user"}>
        <div className="modal-heading"><div><h2>{m ? `Edit ${m.name}` : "Add a user"}</h2><p>{m ? "Update profile, role, target or reset the sign-in password." : "Create a workspace user with a role and an optional sign-in password."}</p></div><button className="icon-btn" aria-label="Close dialog" onClick={onClose}>×</button></div>
        <form onSubmit={async (e) => { e.preventDefault(); setError(""); const v = Object.fromEntries(new FormData(e.currentTarget)); const r = await act(m ? "member.edit" : "member.add", { ...v, id: m?.id, active: self && m ? m.active : v.active === "on", role: self && m ? m.role : String(v.role || "Staff"), monthlyTarget: Math.round(Number(v.monthlyTarget || 0) * 100000) }); if (r.ok) onClose(); else setError(r.message || "Could not save the user."); }}>
          <div className="modal-body form-body"><fieldset disabled={busy}>
            <div className="form-grid">
              <label className="field">Full name<input name="name" required maxLength={120} defaultValue={m?.name} /></label>
              <label className="field">Username <em>*</em>{m && m.passwordHash === "set" && <small>Used to sign in.</small>}<input name="username" required minLength={3} maxLength={50} pattern="[a-zA-Z0-9._\-]+" title="3–50 characters: letters, numbers, dots, underscores, or hyphens" defaultValue={m?.username || ""} placeholder="e.g. rahul.sharma" /></label>
              <label className="field">Email <small>Optional</small><input name="email" type="email" maxLength={250} defaultValue={m?.email} placeholder="user@company.com" /></label>
              <label className="field">Role<select name="role" defaultValue={m?.role || "Staff"} disabled={self}>{["Staff", "Channel Partner", ...(data.permissions.manageAccess || m?.role === "Admin" ? ["Admin"] : [])].map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}</select></label>
              <label className="field">Job title<input name="title" maxLength={80} defaultValue={m?.title || "Property advisor"} /></label>
              <label className="field">Phone<input name="phone" type="tel" maxLength={30} defaultValue={m?.phone} placeholder="+91 98765 43210" pattern="^(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}$" title="Enter a 10-digit mobile number, e.g. +91 98765 43210" /></label>
              <label className="field">Monthly booking target (₹ lakh)<input name="monthlyTarget" type="number" min="0" step="0.01" defaultValue={m?.monthlyTarget ? m.monthlyTarget / 100000 : ""} /></label>
            </div>
            <label className="field">Service areas<input name="serviceAreas" maxLength={400} defaultValue={m?.serviceAreas} placeholder="Baner, Wakad, Hinjawadi" /><small>Used for location-based lead routing.</small></label>
            <label className="field">{m ? "Reset password" : "Sign-in password"} <small>Optional · min 8 characters with letters and numbers</small><input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} placeholder={m?.passwordHash === "set" ? "Leave blank to keep the current password" : "Leave blank to add without sign-in"} /></label>
            <label className="checkbox-label"><input type="checkbox" name="active" defaultChecked={m?.active ?? true} disabled={self} />Active — inactive users cannot sign in and are excluded from routing</label>
          </fieldset>{error && <p className="form-error" role="alert">{error}</p>}</div>
          <div className="modal-footer"><button type="button" className="btn secondary" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}><UserRoundPlus size={14} />{m ? "Save user" : "Add user"}</button></div>
        </form>
      </div>
    </div>
  );
}
export function Settings() {
  const { data, act, busy } = useCRM();
  const [name, setName] = useState(data.settings.name),
    [days, setDays] = useState(String(data.settings.followupDays)),
    [message, setMessage] = useState(data.settings.followupText);
  const admin = data.permissions.manageSettings;
  return (
    <div className="page-enter">
      <Heading
        title="Workspace settings"
        description="Manage your workspace identity and communication preferences."
      />
      <section className="panel database-panel">
        <div className="panel-head">
          <div><h2>Database & storage</h2><p>Every record is stored in Google Sheets primary database — nothing is kept only in the browser.</p></div>
          <span className="db-badge"><i />Connected</span>
        </div>
        <div className="db-stats">
          {[
            ["Clients", data.clients.length, "users-round"], ["Leads", data.leads.length, "inbox"],
            ["Properties", data.properties.length, "building"], ["Visits", data.visits.length, "calendar"],
            ["Quotations", data.operations.quotations.length, "receipt"], ["Invoices", data.operations.invoices.length, "file-text"],
            ["Receipts", data.operations.receipts.length, "wallet"], ["Loan cases", data.finance.profiles.length, "landmark"],
            ["Vault documents", data.finance.documents.length, "folder"], ["Tasks", data.operations.tasks.length, "list"],
            ["Developer partners", data.operations.developers.length, "handshake"], ["RERA projects", data.operations.reraProjects.length, "map"],
            ["Stage changes logged", data.stageChanges.length, "columns"], ["Users", data.members.length, "shield"],
          ].map(([label, count]) => (
            <div className="db-stat" key={String(label)}><small>{label}</small><b>{Number(count).toLocaleString()}</b></div>
          ))}
        </div>
        <p className="db-note">Records persist across restarts in Google Sheets and are scoped by role. Keep your Google Sheets credentials (and <code>CRM_VAULT_KEY</code>) safe to preserve encrypted documents.</p>
      </section>
      <form
        className="settings-form"
        onSubmit={async (e) => {
          e.preventDefault();
          await act("settings.save", {
            name,
            followupDays: Number(days),
            followupText: message,
          });
        }}
      >
        <section className="panel">
          <PanelHead
            title="Workspace details"
            subtitle="The details shared across your real estate workspace."
          />
          <div className="settings-fields">
            <div className="settings-brand">
              <span className="large-icon mint">
                <Building2 size={24} />
              </span>
              <span>
                <b>{data.settings.name}</b>
                <small>Real estate workspace</small>
              </span>
            </div>
            <label className="field">
              Workspace name
              <input
                value={name}
                disabled={!admin}
                required
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <div className="form-grid">
              <label className="field">
                Currency
                <input readOnly value="Indian rupee (INR · ₹)" />
              </label>
              <label className="field">
                Current role
                <input readOnly value={roleLabel(data.currentMember.role)} />
              </label>
            </div>
          </div>
        </section>
        <section className="panel">
          <PanelHead
            title="Follow-up preferences"
            subtitle="Choose when and how your no-reply reminder is prepared."
          />
          <div className="settings-fields">
            <label className="field">
              Days without a reply
              <input
                type="number"
                min={1}
                max={30}
                required
                disabled={!admin}
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            </label>
            <label className="field">
              Reminder message
              <textarea
                required
                rows={3}
                maxLength={1000}
                disabled={!admin}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
              <small>
                Use {"{name}"} to personalize the message. Outside WhatsApp’s
                24-hour window, the configured approved template is used.
              </small>
            </label>
          </div>
        </section>
        <div className="settings-save">
          <span>
            {admin
              ? "Changes apply to the entire workspace."
              : "Workspace settings can be changed in the Admin view."}
          </span>
          <button
            className="btn primary"
            disabled={busy || !admin}
            type="submit"
          >
            <Save size={15} />
            Save changes
          </button>
        </div>
      </form>
    </div>
  );
}
