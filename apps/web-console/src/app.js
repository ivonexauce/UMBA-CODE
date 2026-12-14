import {
  ApiError,
  authorization,
  listMessages,
  listSessions,
  messageText,
  normalizeBaseUrl,
  redactInfo,
  serverInfo,
} from "./api.js";

const STORAGE_KEY = "umba.console.v1";

const login = document.querySelector("#login");
const app = document.querySelector("#app");
const form = document.querySelector("#connect-form");
const urlInput = document.querySelector("#server-url");
const passwordInput = document.querySelector("#server-password");
const loginError = document.querySelector("#login-error");
const appError = document.querySelector("#app-error");
const connectButton = document.querySelector("#connect-button");
const useLocal = document.querySelector("#use-local");
const refreshButton = document.querySelector("#refresh");
const disconnectButton = document.querySelector("#disconnect");
const serverLabel = document.querySelector("#server-label");
const versionLabel = document.querySelector("#version-label");
const sessionCount = document.querySelector("#session-count");
const sessionCount2 = document.querySelector("#session-count-2");
const sessionsList = document.querySelector("#sessions");
const sessionsEmpty = document.querySelector("#sessions-empty");
const transcript = document.querySelector("#transcript");
const sessionTitle = document.querySelector("#session-title");

const state = { base: "", password: "", sessions: [], active: null };

if (!(login instanceof HTMLElement) || !(app instanceof HTMLElement) || !(form instanceof HTMLFormElement)) {
  throw new Error("console markup is incomplete");
}

function defaultUrl() {
  // Native shells have no engine of their own: the operator must type the URL.
  if (location.protocol === "capacitor:" || ("Capacitor" in window && window.Capacitor?.isNativePlatform?.())) return "";
  if (location.port === "4322" || location.protocol === "file:") return "http://127.0.0.1:4096";
  return location.origin;
}

function showError(node, message) {
  if (!(node instanceof HTMLElement)) return;
  node.textContent = message;
  node.hidden = !message;
}

function restore() {
  if (urlInput instanceof HTMLInputElement) {
    urlInput.value = defaultUrl();
    urlInput.placeholder = urlInput.value || "https://engine.example.com";
  }
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (typeof saved?.base === "string" && urlInput instanceof HTMLInputElement) urlInput.value = saved.base;
    if (typeof saved?.password === "string" && passwordInput instanceof HTMLInputElement) passwordInput.value = saved.password;
  } catch {
    sessionStorage.removeItem(STORAGE_KEY);
  }
}

function persist() {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ base: state.base, password: state.password }));
}

function clear() {
  sessionStorage.removeItem(STORAGE_KEY);
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatDate(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  try {
    return new Date(value).toLocaleString();
  } catch {
    return "";
  }
}

function renderSessions() {
  if (!(sessionsList instanceof HTMLElement)) return;
  sessionsList.replaceChildren();
  const sessions = state.sessions;
  if (sessionCount) sessionCount.textContent = String(sessions.length);
  if (sessionCount2) sessionCount2.textContent = String(sessions.length);
  if (sessionsEmpty instanceof HTMLElement) sessionsEmpty.hidden = sessions.length > 0;

  for (const session of sessions) {
    const item = document.createElement("li");
    const button = element("button", "", session.title);
    button.type = "button";
    button.dataset.session = session.id;
    button.setAttribute("aria-current", state.active === session.id ? "true" : "false");
    const meta = element("span", "", [session.id, formatDate(session.updated)].filter(Boolean).join(" · "));
    button.append(meta);
    button.addEventListener("click", () => selectSession(session));
    item.append(button);
    sessionsList.append(item);
  }
}

function renderTranscript(entries) {
  if (!(transcript instanceof HTMLElement)) return;
  transcript.replaceChildren();
  if (entries.length === 0) {
    transcript.append(element("p", "empty", "This session has no text messages."));
    return;
  }
  for (const entry of entries) {
    const card = element("article", `message ${entry.role}`);
    const meta = element("div", "meta");
    meta.append(element("span", "", entry.role), element("span", "", formatDate(entry.created)));
    card.append(meta);
    card.append(element("p", "", entry.text || "[no text content]"));
    transcript.append(card);
  }
}

async function selectSession(session) {
  state.active = session.id;
  if (sessionTitle) sessionTitle.textContent = session.title;
  renderSessions();
  showError(appError, "");
  if (transcript instanceof HTMLElement) {
    transcript.replaceChildren(element("p", "empty", "Loading messages…"));
  }
  try {
    const entries = await listMessages(fetch, state.base, state.password, session.id);
    renderTranscript(entries);
  } catch (error) {
    showError(appError, error instanceof ApiError ? error.message : "Failed to load messages.");
    if (transcript instanceof HTMLElement) transcript.replaceChildren();
  }
}

async function loadSessions() {
  const sessions = await listSessions(fetch, state.base, state.password);
  state.sessions = sessions;
  if (state.active && !sessions.some((session) => session.id === state.active)) {
    state.active = null;
    if (sessionTitle) sessionTitle.textContent = "Select a session";
    if (transcript instanceof HTMLElement) {
      transcript.replaceChildren(element("p", "empty", "Choose a session on the left to read its text messages."));
    }
  }
  renderSessions();
}

async function connect(base, password) {
  connectButton instanceof HTMLButtonElement && (connectButton.disabled = true);
  showError(loginError, "");
  try {
    const info = await serverInfo(fetch, base, password);
    // Verify auth header construction early so a malformed password fails loudly.
    authorization(password);
    state.base = base;
    state.password = password;
    persist();

    const safe = redactInfo(info);
    if (serverLabel) serverLabel.textContent = base;
    if (versionLabel) versionLabel.textContent = `${safe.version}${safe.hostname ? ` · ${safe.hostname}` : ""}`;
    login.hidden = true;
    app.hidden = false;
    await loadSessions();
    if (passwordInput instanceof HTMLInputElement) passwordInput.value = "";
  } catch (error) {
    showError(loginError, error instanceof ApiError ? error.message : "Connection failed.");
  } finally {
    if (connectButton instanceof HTMLButtonElement) connectButton.disabled = false;
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!(urlInput instanceof HTMLInputElement) || !(passwordInput instanceof HTMLInputElement)) return;
  let base;
  try {
    base = normalizeBaseUrl(urlInput.value);
  } catch (error) {
    showError(loginError, error instanceof Error ? error.message : "Invalid server URL.");
    return;
  }
  urlInput.value = base;
  void connect(base, passwordInput.value);
});

if (useLocal instanceof HTMLButtonElement) {
  useLocal.addEventListener("click", () => {
    if (urlInput instanceof HTMLInputElement) urlInput.value = "http://127.0.0.1:4096";
    passwordInput instanceof HTMLInputElement && passwordInput.focus();
  });
}

if (refreshButton instanceof HTMLButtonElement) {
  refreshButton.addEventListener("click", async () => {
    refreshButton.disabled = true;
    showError(appError, "");
    try {
      await loadSessions();
      if (state.active) {
        const session = state.sessions.find((item) => item.id === state.active);
        if (session) await selectSession(session);
      }
    } catch (error) {
      showError(appError, error instanceof ApiError ? error.message : "Refresh failed.");
    } finally {
      refreshButton.disabled = false;
    }
  });
}

if (disconnectButton instanceof HTMLButtonElement) {
  disconnectButton.addEventListener("click", () => {
    clear();
    state.base = "";
    state.password = "";
    state.sessions = [];
    state.active = null;
    app.hidden = true;
    login.hidden = false;
    if (passwordInput instanceof HTMLInputElement) passwordInput.value = "";
    if (transcript instanceof HTMLElement) transcript.replaceChildren();
    showError(appError, "");
  });
}

restore();
if (urlInput instanceof HTMLInputElement && passwordInput instanceof HTMLInputElement && urlInput.value && passwordInput.value) {
  // Do not auto-connect: the password is prefilled only for this tab, and the
  // operator must still choose to reconnect.
  connectButton instanceof HTMLButtonElement && (connectButton.disabled = false);
}
