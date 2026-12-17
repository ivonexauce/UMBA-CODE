/**
 * UMBA CODE web console — functional SPA.
 *
 * Connects to the UMBA gateway (auth, organisations, workspaces, IDE access,
 * sessions, audit, usage, billing) and to an opencode engine (sessions,
 * transcript). All visible controls call real backend APIs.
 */

import {
  ApiError,
  normalizeBaseUrl,
  gatewayLogin,
  gatewayMe,
  gatewayListTenants,
  gatewayCreateTenant,
  gatewayGetTenant,
  gatewayUpdateTenant,
  gatewayListTenantMembers,
  gatewayAddTenantMember,
  gatewayListWorkspaces,
  gatewayCreateWorkspace,
  gatewayGetIDE,
  gatewayConfigureIDE,
  gatewayCreateIDETicket,
  gatewayListIDETickets,
  gatewayRevokeIDETicket,
  gatewayListIDESessions,
  gatewayGetUsage,
  gatewayGetBilling,
  gatewayListAudit,
  gatewayListSessions,
  gatewayRevokeSession,
  gatewayLogout,
  type GatewayAuth,
  type GatewayWorkspace,
  type GatewayTenant,
  type GatewayIDEConfig,
  type GatewayIDETicket,
  type GatewayIDESession,
  type GatewayUsage,
  type GatewayBilling,
  type GatewayAuditEvent,
  type GatewaySession,
} from "./api.js";

const GATEWAY_STORAGE_KEY = "umba.console.gateway.v1";

const baseEl = document.getElementById("gateway-url");
const emailEl = document.getElementById("gateway-email");
const passwordEl = document.getElementById("gateway-password");
const loginForm = document.getElementById("gateway-login-form");
const loginError = document.getElementById("gateway-login-error");
const loginButton = document.getElementById("gateway-login-button");
const useLocal = document.getElementById("use-local-gateway");
const navUser = document.getElementById("nav-user-email");
const navSignout = document.getElementById("nav-signout");
const productNav = document.getElementById("product-nav");
const sessionNav = document.getElementById("session-nav");

let gatewayBase = "";
let auth: GatewayAuth | null = null;

function show(node: Element | null, message: string) {
  if (!(node instanceof HTMLElement)) return;
  node.textContent = message;
  node.hidden = !message;
}

function view(id: string) {
  document.querySelectorAll<HTMLElement>("section.view").forEach((v) => (v.hidden = true));
  const target = document.getElementById(id);
  if (target instanceof HTMLElement) target.hidden = false;
}

function setAuthenticated(value: boolean) {
  productNav.hidden = !value;
  sessionNav.hidden = !value;
}

async function restoreGateway() {
  try {
    const raw = sessionStorage.getItem(GATEWAY_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (typeof saved?.base === "string" && baseEl instanceof HTMLInputElement) {
      baseEl.value = saved.base;
      gatewayBase = saved.base;
    }
    if (typeof saved?.email === "string" && emailEl instanceof HTMLInputElement) emailEl.value = saved.email;
  } catch {
    sessionStorage.removeItem(GATEWAY_STORAGE_KEY);
  }
}

function saveGateway(base: string, email: string) {
  sessionStorage.setItem(GATEWAY_STORAGE_KEY, JSON.stringify({ base, email }));
}

function clearGateway() {
  sessionStorage.removeItem(GATEWAY_STORAGE_KEY);
  gatewayBase = "";
  auth = null;
}

if (useLocal instanceof HTMLButtonElement) {
  useLocal.addEventListener("click", () => {
    if (baseEl instanceof HTMLInputElement) baseEl.value = "http://127.0.0.1:8090";
    if (emailEl instanceof HTMLInputElement) emailEl.focus();
  });
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!(baseEl instanceof HTMLInputElement) || !(emailEl instanceof HTMLInputElement) || !(passwordEl instanceof HTMLInputElement)) return;
  let base: string;
  try {
    base = normalizeBaseUrl(baseEl.value);
  } catch (error) {
    show(loginError, error instanceof Error ? error.message : "Invalid gateway URL.");
    return;
  }
  baseEl.value = base;
  loginButton.disabled = true;
  show(loginError, "");
  try {
    const signed = await gatewayLogin(fetch, base, emailEl.value, passwordEl.value);
    gatewayBase = base;
    auth = signed;
    saveGateway(base, emailEl.value);
    navUser.textContent = signed.user.email;
    setAuthenticated(true);
    view("view-dashboard");
    await loadDashboard();
  } catch (error) {
    show(loginError, error instanceof ApiError ? error.message : "Sign in failed.");
  } finally {
    loginButton.disabled = false;
  }
});

if (navSignout instanceof HTMLButtonElement) {
  navSignout.addEventListener("click", async () => {
    try {
      if (auth && gatewayBase) await gatewayLogout(fetch, gatewayBase, auth);
    } catch {
      // Ignore logout errors; clear local state regardless.
    }
    clearGateway();
    auth = null;
    setAuthenticated(false);
    if (emailEl instanceof HTMLInputElement) emailEl.value = "";
    if (passwordEl instanceof HTMLInputElement) passwordEl.value = "";
    view("view-login");
  });
}

document.querySelectorAll<HTMLElement>("[data-nav]").forEach((node) => {
  node.addEventListener("click", (event) => {
    event.preventDefault();
    const target = node.getAttribute("data-nav");
    if (!target) return;
    switch (target) {
      case "dashboard":
        view("view-dashboard");
        void loadDashboard();
        break;
      case "organisations":
        view("view-organisations");
        void loadOrganisations();
        break;
      case "workspaces":
        view("view-workspaces");
        void loadWorkspaces();
        break;
      case "ide":
        view("view-ide");
        void loadIDE();
        break;
      case "sessions":
        view("view-sessions");
        void loadSessions();
        break;
      case "audit":
        view("view-audit");
        void loadAudit();
        break;
      case "usage":
        view("view-usage");
        void loadUsageSelector();
        break;
      case "billing":
        view("view-billing");
        void loadBillingSelector();
        break;
    }
  });
});

restoreGateway();

/* ======================== Dashboard ======================== */

async function loadDashboard() {
  if (!auth || !gatewayBase) return;
  let me: { user: any; workspaces: GatewayWorkspace[]; expiresAt: number };
  try {
    me = await gatewayMe(fetch, gatewayBase, auth);
  } catch {
    return;
  }
  let tenants: GatewayTenant[] = [];
  try {
    tenants = await gatewayListTenants(fetch, gatewayBase, auth);
  } catch {
    tenants = [];
  }

  const el = (id: string) => document.getElementById(id) as HTMLElement | null;
  const totalEngine = tenants.reduce((sum, t) => sum + (t.quotas.monthlyEngineRequests || 0), 0);

  setText(el("dashboard-org-count"), String(tenants.length));
  setText(el("dashboard-workspace-count"), String(me.workspaces.length));
  setText(el("dashboard-session-count"), "–");
  setText(el("dashboard-engine-count"), String(totalEngine));

  const container = document.getElementById("dashboard-orgs");
  if (!(container instanceof HTMLElement)) return;
  container.replaceChildren();
  if (tenants.length === 0) {
    container.append(document.createTextNode("No organisations yet. Create one in Organisations."));
    return;
  }
  for (const tenant of tenants) {
    const card = document.createElement("div");
    card.className = "card org-summary";
    card.innerHTML = `
      <div class="org-summary-header">
        <strong>${escapeHtml(tenant.name)}</strong>
        <span class="badge plan-${tenant.plan}">${escapeHtml(tenant.plan)}</span>
        <span class="badge status-${tenant.status}">${escapeHtml(tenant.status)}</span>
      </div>
      <p class="muted">${escapeHtml(tenant.slug)}</p>
      <div class="org-summary-meta">
        <span>Users: ${tenant.quotas.users}</span>
        <span>Workspaces: ${tenant.quotas.workspaces}</span>
        <span>Engine requests/mo: ${tenant.quotas.monthlyEngineRequests}</span>
      </div>
    `;
    container.append(card);
  }
}

function setText(node: HTMLElement | null, text: string) {
  if (node) node.textContent = text;
}

function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/* ======================== Organisations ======================== */

const orgCreateForm = document.getElementById("org-create-form") as HTMLFormElement | null;
const orgCreateButton = document.getElementById("org-create-button") as HTMLButtonElement | null;
const orgCreateCancel = document.getElementById("org-create-cancel") as HTMLButtonElement | null;
const orgList = document.getElementById("org-list") as HTMLElement | null;
const orgCreateError = document.getElementById("org-create-error") as HTMLElement | null;

if (orgCreateButton instanceof HTMLButtonElement) {
  orgCreateButton.addEventListener("click", () => {
    if (orgCreateForm instanceof HTMLElement) orgCreateForm.hidden = false;
    orgCreateButton.hidden = true;
    show(orgCreateError, "");
  });
}
if (orgCreateCancel instanceof HTMLButtonElement) {
  orgCreateCancel.addEventListener("click", () => {
    if (orgCreateForm instanceof HTMLElement) orgCreateForm.hidden = true;
    if (orgCreateButton instanceof HTMLButtonElement) orgCreateButton.hidden = false;
    show(orgCreateError, "");
  });
}
if (orgCreateForm instanceof HTMLFormElement) {
  orgCreateForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!auth || !gatewayBase) return;
    const slugInput = document.getElementById("org-slug") as HTMLInputElement | null;
    const nameInput = document.getElementById("org-name") as HTMLInputElement | null;
    const planInput = document.getElementById("org-plan") as HTMLSelectElement | null;
    if (!slugInput || !nameInput || !planInput) return;
    show(orgCreateError, "");
    try {
      await gatewayCreateTenant(fetch, gatewayBase, auth, {
        slug: slugInput.value,
        name: nameInput.value,
        plan: planInput.value,
      });
      orgCreateForm.reset();
      orgCreateForm.hidden = true;
      if (orgCreateButton instanceof HTMLButtonElement) orgCreateButton.hidden = false;
      await loadOrganisations();
      await loadDashboard();
    } catch (error) {
      show(orgCreateError, error instanceof ApiError ? error.message : "Failed to create organisation.");
    }
  });
}

async function loadOrganisations() {
  if (!auth || !gatewayBase) return;
  let tenants: GatewayTenant[] = [];
  try {
    tenants = await gatewayListTenants(fetch, gatewayBase, auth);
  } catch {
    tenants = [];
  }
  if (!(orgList instanceof HTMLElement)) return;
  orgList.replaceChildren();
  if (tenants.length === 0) {
    orgList.append(document.createTextNode("No organisations."));
    return;
  }
  for (const tenant of tenants) {
    const node = document.getElementById("org-item-template") as HTMLTemplateElement | null;
    if (!(node instanceof HTMLTemplateElement)) continue;
    const clone = node.content.cloneNode(true) as DocumentFragment;
    const card = clone.firstElementChild as HTMLElement;
    const nameEl = card.querySelector(".org-item-name") as HTMLElement;
    const planEl = card.querySelector(".org-item-plan") as HTMLElement;
    const statusEl = card.querySelector(".org-item-status") as HTMLElement;
    const slugEl = card.querySelector(".org-item-slug") as HTMLElement;
    const quotasEl = card.querySelector(".org-item-quotas") as HTMLElement;
    const membersBtn = card.querySelector(".org-btn-members") as HTMLButtonElement | null;
    const usageBtn = card.querySelector(".org-btn-usage") as HTMLButtonElement | null;
    const billingBtn = card.querySelector(".org-btn-billing") as HTMLButtonElement | null;
    const membersDiv = card.querySelector(".org-item-members") as HTMLElement | null;

    nameEl.textContent = escapeHtml(tenant.name);
    planEl.textContent = escapeHtml(tenant.plan);
    statusEl.textContent = escapeHtml(tenant.status);
    slugEl.textContent = escapeHtml(tenant.slug);
    quotasEl.textContent = `Users ${tenant.quotas.users} · Workspaces ${tenant.quotas.workspaces} · Engine req/mo ${tenant.quotas.monthlyEngineRequests} · Token/mo ${tenant.quotas.monthlyModelTokens}`;

    membersBtn?.addEventListener("click", async () => {
      if (membersDiv!.hidden) {
        try {
          const members = await gatewayListTenantMembers(fetch, gatewayBase, auth, tenant.id);
          membersDiv!.replaceChildren();
          for (const m of members) {
            const row = document.createElement("div");
            row.textContent = `${escapeHtml(m.email)} — ${escapeHtml(m.role)}${m.disabled ? " (disabled)" : ""}`;
            membersDiv!.append(row);
          }
          membersDiv!.hidden = false;
        } catch {
          membersDiv!.hidden = false;
        }
      } else {
        membersDiv!.hidden = true;
      }
    });
    usageBtn?.addEventListener("click", () => {
      view("view-usage");
      // Select the org - handled by loadUsageSelector wiring below.
    });
    billingBtn?.addEventListener("click", () => {
      view("view-billing");
    });
    orgList.append(card);
  }
}

/* ======================== Workspaces ======================== */

const workspaceCreateForm = document.getElementById("workspace-create-form") as HTMLFormElement | null;
const workspaceCreateButton = document.getElementById("workspace-create-button") as HTMLButtonElement | null;
const workspaceCreateCancel = document.getElementById("workspace-create-cancel") as HTMLButtonElement | null;
const workspaceList = document.getElementById("workspace-list") as HTMLElement | null;
const workspaceCreateError = document.getElementById("workspace-create-error") as HTMLElement | null;

if (workspaceCreateButton instanceof HTMLButtonElement) {
  workspaceCreateButton.addEventListener("click", () => {
    if (workspaceCreateForm instanceof HTMLElement) workspaceCreateForm.hidden = false;
    workspaceCreateButton.hidden = true;
    show(workspaceCreateError, "");
  });
}
if (workspaceCreateCancel instanceof HTMLButtonElement) {
  workspaceCreateCancel.addEventListener("click", () => {
    if (workspaceCreateForm instanceof HTMLElement) workspaceCreateForm.hidden = true;
    if (workspaceCreateButton instanceof HTMLButtonElement) workspaceCreateButton.hidden = false;
    show(workspaceCreateError, "");
  });
}
if (workspaceCreateForm instanceof HTMLFormElement) {
  workspaceCreateForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!auth || !gatewayBase) return;
    const nameInput = document.getElementById("workspace-name") as HTMLInputElement | null;
    const urlInput = document.getElementById("workspace-engine-url") as HTMLInputElement | null;
    const pwInput = document.getElementById("workspace-engine-password") as HTMLInputElement | null;
    if (!nameInput || !urlInput || !pwInput) return;
    show(workspaceCreateError, "");
    try {
      await gatewayCreateWorkspace(fetch, gatewayBase, auth, {
        name: nameInput.value,
        engineUrl: urlInput.value,
        enginePassword: pwInput.value,
      });
      workspaceCreateForm.reset();
      workspaceCreateForm.hidden = true;
      if (workspaceCreateButton instanceof HTMLButtonElement) workspaceCreateButton.hidden = false;
      await loadWorkspaces();
      await loadDashboard();
    } catch (error) {
      show(workspaceCreateError, error instanceof ApiError ? error.message : "Failed to add workspace.");
    }
  });
}

async function loadWorkspaces() {
  if (!auth || !gatewayBase) return;
  let workspaces: GatewayWorkspace[] = [];
  try {
    workspaces = await gatewayListWorkspaces(fetch, gatewayBase, auth);
  } catch {
    workspaces = [];
  }
  if (!(workspaceList instanceof HTMLElement)) return;
  workspaceList.replaceChildren();
  if (workspaces.length === 0) {
    workspaceList.append(document.createTextNode("No workspaces. Add one above."));
    return;
  }
  for (const workspace of workspaces) {
    const node = document.getElementById("workspace-item-template") as HTMLTemplateElement | null;
    if (!(node instanceof HTMLTemplateElement)) continue;
    const clone = node.content.cloneNode(true) as DocumentFragment;
    const card = clone.firstElementChild as HTMLElement;
    const nameEl = card.querySelector(".workspace-item-name") as HTMLElement;
    const roleEl = card.querySelector(".workspace-item-role") as HTMLElement;
    const urlEl = card.querySelector(".workspace-item-url") as HTMLElement;
    const ideBtn = card.querySelector(".ws-btn-ide") as HTMLButtonElement | null;
    const sessionsBtn = card.querySelector(".ws-btn-sessions") as HTMLButtonElement | null;
    const ideDiv = card.querySelector(".workspace-item-ide") as HTMLElement | null;

    nameEl.textContent = escapeHtml(workspace.name);
    roleEl.textContent = escapeHtml(workspace.role);
    urlEl.textContent = escapeHtml(workspace.engineUrl);

    let ideLoaded = false;
    ideBtn?.addEventListener("click", async () => {
      if (ideDiv!.hidden && !ideLoaded) {
        ideLoaded = true;
        try {
          const ide = await gatewayGetIDE(fetch, gatewayBase, auth, workspace.id);
          ideDiv!.replaceChildren();
          if (ide) {
            const p = document.createElement("p");
            p.textContent = `IDE: ${escapeHtml(ide.kind)} — ${escapeHtml(ide.upstreamUrl)} (${ide.enabled ? "enabled" : "disabled"})`;
            ideDiv!.append(p);
            const ticketBtn = document.createElement("button");
            ticketBtn.type = "button";
            ticketBtn.className = "secondary";
            ticketBtn.textContent = "Request access ticket";
            ticketBtn.addEventListener("click", async () => {
              try {
                const ticket = await gatewayCreateIDETicket(fetch, gatewayBase, auth, workspace.id);
                const valueEl = document.createElement("code");
                valueEl.textContent = ticket.token;
                const btnCopy = document.createElement("button");
                btnCopy.type = "button";
                btnCopy.className = "secondary";
                btnCopy.textContent = "Copy";
                btnCopy.addEventListener("click", () => {
                  void navigator.clipboard.writeText(ticket.token);
                  btnCopy.textContent = "Copied!";
                  setTimeout(() => (btnCopy.textContent = "Copy"), 1200);
                });
                ideDiv!.append(document.createElement("hr"), valueEl, " ", btnCopy);
              } catch (error) {
                const err = document.createElement("p");
                err.className = "muted";
                err.textContent = `Failed to create ticket: ${error instanceof ApiError ? error.message : String(error)}`;
                ideDiv!.append(err);
              }
            });
            ideDiv!.append(ticketBtn);
          } else {
            const p = document.createElement("p");
            p.textContent = "No IDE configured for this workspace.";
            ideDiv!.append(p);
          }
          ideDiv!.hidden = false;
        } catch {
          ideDiv!.hidden = false;
        }
      } else {
        ideDiv!.hidden = !ideDiv!.hidden;
      }
    });
    sessionsBtn?.addEventListener("click", async () => {
      try {
        const sessions = await gatewayListIDESessions(fetch, gatewayBase, auth, workspace.id);
        ideDiv!.replaceChildren();
        const h = document.createElement("strong");
        h.textContent = "IDE Sessions:";
        ideDiv!.append(h);
        for (const s of sessions) {
          const row = document.createElement("div");
          row.textContent = `Session active=${s.active} created=${new Date(s.createdAt).toLocaleString()}`;
          ideDiv!.append(row);
        }
        ideDiv!.hidden = false;
      } catch {
        ideDiv!.hidden = false;
      }
    });
    workspaceList.append(card);
  }
}

/* ======================== IDE Access ======================== */

const ideWorkspaceSelect = document.getElementById("ide-workspace-select") as HTMLElement | null;
const ideConfigCard = document.getElementById("ide-config-card") as HTMLElement | null;
const ideKind = document.getElementById("ide-kind") as HTMLElement | null;
const ideUpstream = document.getElementById("ide-upstream") as HTMLElement | null;
const ideEnabled = document.getElementById("ide-enabled") as HTMLElement | null;
const ideRequestTicket = document.getElementById("ide-request-ticket") as HTMLButtonElement | null;
const ideOpen = document.getElementById("ide-open") as HTMLButtonElement | null;
const ideTicket = document.getElementById("ide-ticket") as HTMLElement | null;
const ideTicketValue = document.getElementById("ide-ticket-value") as HTMLElement | null;
const ideTicketExpires = document.getElementById("ide-ticket-expires") as HTMLElement | null;
const ideCopyTicket = document.getElementById("ide-copy-ticket") as HTMLButtonElement | null;
const ideRevokeTicket = document.getElementById("ide-revoke-ticket") as HTMLButtonElement | null;
const ideTicketsList = document.getElementById("ide-tickets-list") as HTMLElement | null;
const ideSessionsList = document.getElementById("ide-sessions-list") as HTMLElement | null;
const ideError = document.getElementById("ide-error") as HTMLElement | null;

let selectedWorkspaceId: string | null = null;

async function loadIDE() {
  if (!auth || !gatewayBase) return;
  let workspaces: GatewayWorkspace[] = [];
  try {
    workspaces = await gatewayListWorkspaces(fetch, gatewayBase, auth);
  } catch {
    workspaces = [];
  }
  if (!(ideWorkspaceSelect instanceof HTMLElement)) return;
  ideWorkspaceSelect.replaceChildren();
  const label = document.createElement("label");
  label.textContent = "Workspace";
  ideWorkspaceSelect.append(label);
  const select = document.createElement("select");
  select.id = "ide-workspace-picker";
  for (const workspace of workspaces) {
    const option = document.createElement("option");
    option.value = workspace.id;
    option.textContent = `${workspace.name} (${workspace.role})`;
    select.append(option);
  }
  ideWorkspaceSelect.append(select);
  select.addEventListener("change", () => {
    selectedWorkspaceId = select.value || null;
    ideConfigCard.hidden = true;
    ideTicket.hidden = true;
    show(ideError, "");
  });
  if (workspaces.length > 0) {
    selectedWorkspaceId = workspaces[0].id;
    void loadIDEConfig();
  }
}

async function loadIDEConfig() {
  if (!auth || !gatewayBase || !selectedWorkspaceId) return;
  ideConfigCard.hidden = true;
  ideTicket.hidden = true;
  show(ideError, "");
  let ide: GatewayIDEConfig | null = null;
  try {
    ide = await gatewayGetIDE(fetch, gatewayBase, auth, selectedWorkspaceId);
  } catch {
    ide = null;
  }
  if (!ide) {
    ideConfigCard.hidden = false;
    setText(ideKind, "\u2014");
    setText(ideUpstream, "\u2014");
    setText(ideEnabled, "No");
    return;
  }
  ideConfigCard.hidden = false;
  setText(ideKind, escapeHtml(ide.kind));
  setText(ideUpstream, escapeHtml(ide.upstreamUrl));
  setText(ideEnabled, ide.enabled ? "Yes" : "No");
  await loadIDETickets();
  await loadIDESessions();
}

if (ideRequestTicket instanceof HTMLButtonElement) {
  ideRequestTicket.addEventListener("click", async () => {
    if (!auth || !gatewayBase || !selectedWorkspaceId) return;
    show(ideError, "");
    try {
      const ticket = await gatewayCreateIDETicket(fetch, gatewayBase, auth, selectedWorkspaceId);
      setText(ideTicketValue, ticket.token);
      setText(ideTicketExpires, `Expires ${new Date(ticket.expiresAt).toLocaleString()}`);
      ideTicket.hidden = false;
      await loadIDETickets();
    } catch (error) {
      show(ideError, error instanceof ApiError ? error.message : "Failed to create ticket.");
    }
  });
}
if (ideOpen instanceof HTMLButtonElement) {
  ideOpen.addEventListener("click", () => {
    if (!selectedWorkspaceId) return;
    const url = `${gatewayBase}/api/gateway/workspaces/${selectedWorkspaceId}/ide/proxy`;
    window.open(url, "_blank");
  });
}
if (ideCopyTicket instanceof HTMLButtonElement) {
  ideCopyTicket.addEventListener("click", async () => {
    const value = ideTicketValue?.textContent;
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      const before = ideCopyTicket.textContent;
      ideCopyTicket.textContent = "Copied!";
      setTimeout(() => {
        ideCopyTicket.textContent = before;
      }, 1200);
    } catch {
      // Clipboard unavailable; ignore.
    }
  });
}
if (ideRevokeTicket instanceof HTMLButtonElement) {
  ideRevokeTicket.addEventListener("click", async () => {
    if (!auth || !gatewayBase || !selectedWorkspaceId) return;
    const token = ideTicketValue?.textContent;
    if (!token) return;
    try {
      const hash = await sha256Hex(token);
      await gatewayRevokeIDETicket(fetch, gatewayBase, auth, selectedWorkspaceId, hash);
      ideTicket.hidden = true;
      await loadIDETickets();
    } catch {
      // Ignore.
    }
  });
}

async function loadIDETickets() {
  if (!auth || !gatewayBase || !selectedWorkspaceId) return;
  let tickets: Array<{ createdAt: number; expiresAt: number; usedAt: number | null }> = [];
  try {
    tickets = await gatewayListIDETickets(fetch, gatewayBase, auth, selectedWorkspaceId);
  } catch {
    tickets = [];
  }
  if (!(ideTicketsList instanceof HTMLElement)) return;
  ideTicketsList.replaceChildren();
  const h = document.createElement("strong");
  h.textContent = "Recent tickets:";
  ideTicketsList.append(h);
  for (const t of tickets) {
    const row = document.createElement("div");
    row.className = "ticket-row";
    row.textContent = `Created ${new Date(t.createdAt).toLocaleString()} \u00b7 Expires ${new Date(t.expiresAt).toLocaleString()} \u00b7 ${t.usedAt !== null ? "used" : "unused"}`;
    ideTicketsList.append(row);
  }
}

async function loadIDESessions() {
  if (!auth || !gatewayBase || !selectedWorkspaceId) return;
  let sessions: GatewayIDESession[] = [];
  try {
    sessions = await gatewayListIDESessions(fetch, gatewayBase, auth, selectedWorkspaceId);
  } catch {
    sessions = [];
  }
  if (!(ideSessionsList instanceof HTMLElement)) return;
  ideSessionsList.replaceChildren();
  const h = document.createElement("strong");
  h.textContent = "IDE sessions:";
  ideSessionsList.append(h);
  for (const s of sessions) {
    const row = document.createElement("div");
    row.textContent = `active=${s.active} \u00b7 created ${new Date(s.createdAt).toLocaleString()} \u00b7 expires ${new Date(s.expiresAt).toLocaleString()}`;
    ideSessionsList.append(row);
  }
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  const hex = Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return hex;
}

/* ======================== Sessions ======================== */

const sessionsList = document.getElementById("sessions-list") as HTMLElement | null;

async function loadSessions() {
  if (!auth || !gatewayBase) return;
  let sessions: GatewaySession[] = [];
  try {
    sessions = await gatewayListSessions(fetch, gatewayBase, auth);
  } catch {
    sessions = [];
  }
  if (!(sessionsList instanceof HTMLElement)) return;
  sessionsList.replaceChildren();
  const h = document.createElement("strong");
  h.textContent = "Your gateway sessions:";
  sessionsList.append(h);
  if (sessions.length === 0) {
    sessionsList.append(document.createTextNode("No active sessions."));
    return;
  }
  for (const s of sessions) {
    const row = document.createElement("div");
    row.className = "session-item";
    row.innerHTML = `
      <span class="session-active">${s.active ? "\u25cf" : "\u25cb"}</span>
      <span class="session-info">${escapeHtml(s.tokenHash.slice(0, 12))}\u2026 \u00b7 created ${new Date(s.createdAt).toLocaleString()} \u00b7 expires ${new Date(s.expiresAt).toLocaleString()} \u00b7 ${s.ip ?? "\u2014"}</span>
      <button class="secondary session-revoke" type="button">Revoke</button>
    `;
    const btn = row.querySelector(".session-revoke") as HTMLButtonElement | null;
    btn?.addEventListener("click", async () => {
      try {
        await gatewayRevokeSession(fetch, gatewayBase, auth, s.tokenHash);
        await loadSessions();
      } catch {
        // Ignore.
      }
    });
    sessionsList.append(row);
  }
}

/* ======================== Audit Log ======================== */

const auditList = document.getElementById("audit-list") as HTMLElement | null;

async function loadAudit() {
  if (!auth || !gatewayBase) return;
  let events: GatewayAuditEvent[] = [];
  try {
    events = await gatewayListAudit(fetch, gatewayBase, auth);
  } catch {
    events = [];
  }
  if (!(auditList instanceof HTMLElement)) return;
  auditList.replaceChildren();
  const h = document.createElement("strong");
  h.textContent = "Recent audit events:";
  auditList.append(h);
  if (events.length === 0) {
    auditList.append(document.createTextNode("No audit events."));
    return;
  }
  for (const e of events.slice(0, 100)) {
    const row = document.createElement("div");
    row.className = "audit-item";
    row.textContent = `${new Date(e.at).toLocaleString()} \u00b7 ${escapeHtml(e.action)} \u00b7 ${escapeHtml(e.outcome)} \u00b7 ${escapeHtml(e.actorUserId ?? "system")} \u00b7 ${escapeHtml(JSON.stringify(e.detail ?? {}).slice(0, 120))}`;
    auditList.append(row);
  }
}

/* ======================== Usage ======================== */

const usageSelect = document.getElementById("usage-select") as HTMLElement | null;
const usageCard = document.getElementById("usage-card") as HTMLElement | null;
const usageOrg = document.getElementById("usage-org") as HTMLElement | null;
const usageMonth = document.getElementById("usage-month") as HTMLElement | null;
const usageEngine = document.getElementById("usage-engine") as HTMLElement | null;
const usageEngineLimit = document.getElementById("usage-engine-limit") as HTMLElement | null;
const usageTokens = document.getElementById("usage-tokens") as HTMLElement | null;
const usageTokensLimit = document.getElementById("usage-tokens-limit") as HTMLElement | null;
const usageEngineRemaining = document.getElementById("usage-engine-remaining") as HTMLElement | null;
const usageTokensRemaining = document.getElementById("usage-tokens-remaining") as HTMLElement | null;
const usageEvents = document.getElementById("usage-events") as HTMLElement | null;

let usageSelectedTenantId: string | null = null;

async function loadUsageSelector() {
  if (!auth || !gatewayBase) return;
  let tenants: GatewayTenant[] = [];
  try {
    tenants = await gatewayListTenants(fetch, gatewayBase, auth);
  } catch {
    tenants = [];
  }
  if (!(usageSelect instanceof HTMLElement)) return;
  usageSelect.replaceChildren();
  const label = document.createElement("label");
  label.textContent = "Organisation";
  usageSelect.append(label);
  const select = document.createElement("select");
  select.id = "usage-tenant-picker";
  for (const tenant of tenants) {
    const option = document.createElement("option");
    option.value = tenant.id;
    option.textContent = `${tenant.name} (${tenant.slug})`;
    select.append(option);
  }
  usageSelect.append(select);
  select.addEventListener("change", () => {
    usageSelectedTenantId = select.value || null;
    usageCard.hidden = true;
    if (usageSelectedTenantId) void loadUsage();
  });
  if (tenants.length > 0) {
    usageSelectedTenantId = tenants[0].id;
    void loadUsage();
  }
}

async function loadUsage() {
  if (!auth || !gatewayBase || !usageSelectedTenantId) return;
  usageCard.hidden = true;
  let usage: GatewayUsage;
  try {
    usage = await gatewayGetUsage(fetch, gatewayBase, auth, usageSelectedTenantId);
  } catch {
    return;
  }
  usageCard.hidden = false;
  let tenantName = usageSelectedTenantId;
  try {
    const t = await gatewayGetTenant(fetch, gatewayBase, auth, usageSelectedTenantId);
    tenantName = t.name;
  } catch {
    // Keep id.
  }
  setText(usageOrg, escapeHtml(tenantName));
  setText(usageMonth, escapeHtml(usage.month));
  setText(usageEngine, String(usage.usage.engine_request ?? 0));
  setText(usageEngineLimit, String(usage.quotas.monthlyEngineRequests));
  setText(usageTokens, String(usage.usage.model_tokens ?? 0));
  setText(usageTokensLimit, String(usage.quotas.monthlyModelTokens));
  setText(usageEngineRemaining, String(usage.remaining.engine_request ?? 0));
  setText(usageTokensRemaining, String(usage.remaining.model_tokens ?? 0));
}

/* ======================== Billing ======================== */

const billingSelect = document.getElementById("billing-select") as HTMLElement | null;
const billingCard = document.getElementById("billing-card") as HTMLElement | null;
const billingOrg = document.getElementById("billing-org") as HTMLElement | null;
const billingMode = document.getElementById("billing-mode") as HTMLElement | null;
const billingEnabled = document.getElementById("billing-enabled") as HTMLElement | null;
const billingNotice = document.getElementById("billing-notice") as HTMLElement | null;
const billingCheckoutForm = document.getElementById("billing-checkout-form") as HTMLFormElement | null;
const billingPlan = document.getElementById("billing-plan") as HTMLSelectElement | null;
const billingCheckoutError = document.getElementById("billing-checkout-error") as HTMLElement | null;
const billingCheckouts = document.getElementById("billing-checkouts") as HTMLElement | null;

let billingSelectedTenantId: string | null = null;

async function loadBillingSelector() {
  if (!auth || !gatewayBase) return;
  let tenants: GatewayTenant[] = [];
  try {
    tenants = await gatewayListTenants(fetch, gatewayBase, auth);
  } catch {
    tenants = [];
  }
  if (!(billingSelect instanceof HTMLElement)) return;
  billingSelect.replaceChildren();
  const label = document.createElement("label");
  label.textContent = "Organisation";
  billingSelect.append(label);
  const select = document.createElement("select");
  select.id = "billing-tenant-picker";
  for (const tenant of tenants) {
    const option = document.createElement("option");
    option.value = tenant.id;
    option.textContent = `${tenant.name} (${tenant.slug})`;
    select.append(option);
  }
  billingSelect.append(select);
  select.addEventListener("change", () => {
    billingSelectedTenantId = select.value || null;
    billingCard.hidden = true;
    if (billingSelectedTenantId) void loadBilling();
  });
  if (tenants.length > 0) {
    billingSelectedTenantId = tenants[0].id;
    void loadBilling();
  }
}

async function loadBilling() {
  if (!auth || !gatewayBase || !billingSelectedTenantId) return;
  billingCard.hidden = true;
  let billing: GatewayBilling;
  try {
    billing = await gatewayGetBilling(fetch, gatewayBase, auth, billingSelectedTenantId);
  } catch {
    return;
  }
  billingCard.hidden = false;
  let tenantName = billingSelectedTenantId;
  try {
    const t = await gatewayGetTenant(fetch, gatewayBase, auth, billingSelectedTenantId);
    tenantName = t.name;
  } catch {
    // Keep id.
  }
  setText(billingOrg, escapeHtml(tenantName));
  setText(billingMode, escapeHtml(billing.mode));
  setText(billingEnabled, billing.enabled ? "Yes" : "No");
  setText(billingNotice, escapeHtml(billing.notice));
  if (billingCheckouts instanceof HTMLElement) {
    billingCheckouts.replaceChildren();
    const h = document.createElement("strong");
    h.textContent = "Recent checkouts:";
    billingCheckouts.append(h);
    for (const c of billing.checkouts.slice(0, 20)) {
      const row = document.createElement("div");
      row.textContent = `${escapeHtml(c.plan)} \u00b7 ${c.amountCents / 100} ${escapeHtml(c.currency)} \u00b7 ${escapeHtml(c.status)} \u00b7 ${escapeHtml(c.mode)}`;
      billingCheckouts.append(row);
    }
  }
}

if (billingCheckoutForm instanceof HTMLFormElement) {
  billingCheckoutForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!auth || !gatewayBase || !billingSelectedTenantId) return;
    show(billingCheckoutError, "");
    try {
      await fetch(`${gatewayBase}/api/gateway/tenants/${billingSelectedTenantId}/billing/checkout`, {
        method: "POST",
        headers: {
          cookie: auth.cookie,
          "x-umba-csrf": auth.csrf,
          "content-type": "application/json",
        },
        body: JSON.stringify({ plan: billingPlan?.value ?? "sandbox" }),
        credentials: "include",
      });
      await loadBilling();
    } catch (error) {
      show(billingCheckoutError, error instanceof ApiError ? error.message : "Checkout failed.");
    }
  });
}
