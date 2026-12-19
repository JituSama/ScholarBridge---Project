const SB = {
  tokenKey: "sb_token",
  userKey: "sb_user",

  getToken() {
    return localStorage.getItem(this.tokenKey);
  },

  getUser() {
    try {
      return JSON.parse(localStorage.getItem(this.userKey) || "null");
    } catch (_error) {
      return null;
    }
  },

  setSession(token, user) {
    localStorage.setItem(this.tokenKey, token);
    localStorage.setItem(this.userKey, JSON.stringify(user));
    this.refreshNav();
  },

  clearSession() {
    localStorage.removeItem(this.tokenKey);
    localStorage.removeItem(this.userKey);
    this.refreshNav();
  },

  async api(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body && !(options.body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
    }
    const token = this.getToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const response = await fetch(path, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || "Request failed");
      error.status = response.status;
      error.data = data;
      throw error;
    }
    return data;
  },

  toast(message) {
    const el = document.getElementById("toast");
    if (!el) {
      return;
    }
    el.textContent = message;
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 2800);
  },

  refreshNav() {
    const user = this.getUser();
    const label = document.getElementById("nav-user");
    const btn = document.getElementById("auth-btn");
    const av = document.getElementById("av");
    if (label) {
      label.textContent = user ? `${user.email}${user.role === "user" ? "" : ` · ${user.role}`}` : "";
    }
    if (btn) {
      btn.textContent = user ? "Sign out" : "Sign in";
    }
    // Menu items for one account type only (for example the supervisor dashboard).
    document.querySelectorAll(".nav-menu [data-role]").forEach((link) => {
      link.hidden = !user || user.role !== link.dataset.role;
    });
    if (av && user) {
      av.textContent = String(user.name || "SB")
        .split(" ")
        .map((part) => part[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();
    }
  },

  openAuth() {
    const path = window.location.pathname;
    const next = SB_NEXT_PAGES.includes(path) ? path : "/search";
    window.location.assign(`/login?next=${encodeURIComponent(next)}`);
  },

  closeAuth() {
    document.getElementById("auth-overlay")?.classList.remove("show");
  },

  confirm(message) {
    return new Promise((resolve) => {
      const overlay = document.getElementById("confirm-overlay");
      const msg = document.getElementById("confirm-msg");
      const ok = document.getElementById("confirm-ok");
      const cancel = document.getElementById("confirm-cancel");
      if (!overlay) {
        resolve(window.confirm(message));
        return;
      }
      msg.textContent = message;
      overlay.classList.add("show");
      const done = (value) => {
        overlay.classList.remove("show");
        ok.removeEventListener("click", onOk);
        cancel.removeEventListener("click", onCancel);
        resolve(value);
      };
      const onOk = () => done(true);
      const onCancel = () => done(false);
      ok.addEventListener("click", onOk);
      cancel.addEventListener("click", onCancel);
    });
  },

  escape(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  },

  paperCard(paper, options = {}) {
    const authors = (paper.authors || []).slice(0, 4).join("; ") + ((paper.authors || []).length > 4 ? " et al." : "");
    const saved = Boolean(paper.saved || options.saved);
    const saveBtn = options.hideSave
      ? ""
      : `<button class="sv-btn${saved ? " saved" : ""}" data-save="${this.escape(paper.openAlexId)}" title="${saved ? "Saved" : "Save"}" aria-label="${saved ? "Remove from saved" : "Save paper"}">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="${saved ? "currentColor" : "none"}" stroke="currentColor" stroke-width="${saved ? "1.5" : "2"}" stroke-linecap="round"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>
        </button>`;
    const extra = options.extraFooter || "";
    const oa = paper.isOpenAccess
      ? `<span class="bdg bdg-oa"><svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>Open Access</span>`
      : "";
    const pdf = paper.pdfUrl
      ? `<a href="${this.escape(paper.pdfUrl)}" class="plnk" target="_blank" rel="noopener"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>PDF</a>`
      : "";
    const view = paper.landingUrl
      ? `<a href="${this.escape(paper.landingUrl)}" class="plnk" target="_blank" rel="noopener"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>View Paper</a>`
      : "";
    return `<article class="pc" data-id="${this.escape(paper.openAlexId)}">
      <div class="pc-top">
        <div class="badges">
          ${oa}
          ${paper.year ? `<span class="bdg bdg-yr">${paper.year}</span>` : ""}
          ${paper.citedByCount == null ? "" : `<span class="bdg bdg-ct">${Number(paper.citedByCount).toLocaleString()} citations</span>`}
          <span class="bdg bdg-tp">${this.escape(paper.typeLabel || paper.type || "Article")}</span>
        </div>
        ${saveBtn}
      </div>
      <h2 class="ptitle">${this.escape(paper.title)}</h2>
      <div class="pmeta">
        ${authors ? `<span class="pmi pauth">${this.escape(authors)}</span>` : ""}
        ${paper.journal ? `<span class="pmi pjrnl">${this.escape(paper.journal)}</span>` : ""}
        ${paper.publicationDate ? `<span class="pmi">${this.escape(paper.publicationDate)}</span>` : ""}
      </div>
      ${paper.abstract ? `<p class="pabs">${this.escape(paper.abstract)}</p>` : ""}
      <div class="pfoot">
        <div class="plnks">${view}${pdf}${extra}</div>
        ${paper.doi ? `<div class="pdoi"><span class="doi-lbl">DOI</span>${this.escape(paper.doi)}</div>` : ""}
      </div>
    </article>`;
  }
};

document.addEventListener("DOMContentLoaded", () => {
  SB.refreshNav();
  document.getElementById("auth-btn")?.addEventListener("click", async () => {
    if (SB.getUser()) {
      SB.clearSession();
      SB.toast("Signed out.");
      window.dispatchEvent(new Event("sb-auth-changed"));
      return;
    }
    SB.openAuth();
  });
  document.getElementById("auth-cancel")?.addEventListener("click", () => SB.closeAuth());
  document.getElementById("auth-login")?.addEventListener("click", async () => {
    const err = document.getElementById("auth-error");
    try {
      const data = await SB.api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: document.getElementById("auth-email").value,
          password: document.getElementById("auth-password").value
        })
      });
      SB.setSession(data.token, data.user);
      SB.closeAuth();
      SB.toast("Signed in.");
      window.dispatchEvent(new Event("sb-auth-changed"));
    } catch (error) {
      err.textContent = error.message;
    }
  });
  document.getElementById("auth-register")?.addEventListener("click", async () => {
    const err = document.getElementById("auth-error");
    try {
      const data = await SB.api("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          name: document.getElementById("auth-name").value,
          email: document.getElementById("auth-email").value,
          password: document.getElementById("auth-password").value
        })
      });
      SB.setSession(data.token, data.user);
      SB.closeAuth();
      SB.toast("Account created.");
      window.dispatchEvent(new Event("sb-auth-changed"));
    } catch (error) {
      err.textContent = error.message;
    }
  });
});

// Where people land after signing in when no page was asked for: supervisors see their dashboard.
SB.homeFor = (user) => (user && user.role === "supervisor" ? "/dashboard" : "/search");

// Pages the sign-in screen may send people back to.
const SB_NEXT_PAGES = ["/library", "/search", "/supervisors", "/supervision", "/supervisor-profile", "/admin", "/proposals", "/portfolio", "/people", "/teams", "/meetings", "/trends", "/notifications", "/dashboard"];

// Feature 7 helpers: date formatting, fresh account role, and the navbar bell.
Object.assign(SB, {
  formatDate(iso) {
    return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
  },

  // Re-reads the account from the server so a changed role shows up without signing in again.
  async refreshUser() {
    if (!this.getToken()) {
      return null;
    }
    try {
      const data = await this.api("/api/auth/me");
      localStorage.setItem(this.userKey, JSON.stringify(data.user));
      this.refreshNav();
      return data.user;
    } catch (error) {
      if (error.status === 401) {
        this.clearSession();
      }
      return null;
    }
  },

  // Notification center: the bell shows unread notifications and opens a quick panel.
  bellTimer: null,

  timeAgo(iso) {
    const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (seconds < 60) return "just now";
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    const days = Math.round(hours / 24);
    if (days < 7) return `${days} d ago`;
    return this.formatDate(iso);
  },

  notifIcon(category) {
    const paths = {
      proposals: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
      supervision: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>',
      meetings: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
      teams: '<circle cx="12" cy="8" r="3"/><circle cx="5" cy="10" r="2"/><circle cx="19" cy="10" r="2"/><path d="M7 20v-1a5 5 0 0 1 10 0v1"/>',
      milestones: '<path d="M4 22V4"/><path d="M4 4h12l-2 4 2 4H4"/>'
    };
    return `<span class="ni-ic ni-${this.escape(category)}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths[category] || paths.proposals}</svg></span>`;
  },

  // One notification row, shared by the quick panel and the Notifications page.
  notifItem(n, { actions = false } = {}) {
    const tools = actions
      ? `<div class="ni-tools">
          <button type="button" class="np-link" data-toggle-read="${this.escape(n.id)}">${n.read ? "Mark unread" : "Mark read"}</button>
          <button type="button" class="np-link np-danger" data-delete="${this.escape(n.id)}">Delete</button>
        </div>`
      : "";
    return `<div class="ni${n.read ? "" : " unread"}" data-id="${this.escape(n.id)}">
      ${this.notifIcon(n.category)}
      <a class="ni-body" href="${this.escape(n.link)}" data-open="${this.escape(n.id)}">
        <span class="ni-title">${this.escape(n.title)}</span>
        <span class="ni-msg">${this.escape(n.message)}</span>
        <span class="ni-meta">${this.escape(n.categoryLabel)} · ${this.escape(this.timeAgo(n.createdAt))}</span>
      </a>
      ${tools}
    </div>`;
  },

  // Marks a notification read, then follows its link.
  async openNotification(id, href) {
    try {
      await this.api(`/api/notifications/${encodeURIComponent(id)}/read`, { method: "PATCH", body: JSON.stringify({ read: true }) });
    } catch (_error) {
      // Opening the page matters more than the read mark.
    }
    window.location.assign(href);
  },

  setBellCount(count) {
    const dot = document.getElementById("notif-dot");
    const btn = document.getElementById("notif-btn");
    if (!dot) return;
    dot.hidden = !count;
    dot.textContent = count > 9 ? "9+" : String(count || "");
    if (btn) btn.title = count ? `${count} unread notification${count === 1 ? "" : "s"}` : "Notifications";
  },

  async refreshBell() {
    if (!this.getToken()) {
      this.setBellCount(0);
      return;
    }
    try {
      const data = await this.api("/api/notifications/unread-count");
      this.setBellCount(data.unread || 0);
    } catch (_error) {
      this.setBellCount(0);
    }
  },

  async loadNotifPanel() {
    const list = document.getElementById("np-list");
    if (!list) return;
    try {
      const data = await this.api("/api/notifications?limit=8");
      this.setBellCount(data.unread || 0);
      list.innerHTML = data.results.length
        ? data.results.map((n) => this.notifItem(n)).join("")
        : '<p class="np-empty">No notifications yet. Updates on proposals, requests, meetings and teams will show up here.</p>';
    } catch (error) {
      list.innerHTML = `<p class="np-empty">${this.escape(error.message)}</p>`;
    }
  },

  toggleNotifPanel(force) {
    const panel = document.getElementById("notif-panel");
    const btn = document.getElementById("notif-btn");
    if (!panel) return;
    const open = typeof force === "boolean" ? force : panel.hidden;
    panel.hidden = !open;
    btn?.setAttribute("aria-expanded", String(open));
    if (open) this.loadNotifPanel();
  },

  // Navbar menus: open on click (and hover on wide screens), close on Escape or outside click.
  closeNavMenus(except) {
    document.querySelectorAll(".nav-group.open").forEach((group) => {
      if (group === except) return;
      group.classList.remove("open");
      group.querySelector(".nav-group-btn")?.setAttribute("aria-expanded", "false");
    });
  },

  setupNavMenus() {
    document.querySelectorAll(".nav-group").forEach((group) => {
      const btn = group.querySelector(".nav-group-btn");
      btn?.addEventListener("click", (event) => {
        event.stopPropagation();
        const open = !group.classList.contains("open");
        this.closeNavMenus(group);
        group.classList.toggle("open", open);
        btn.setAttribute("aria-expanded", String(open));
      });
    });
    document.getElementById("nav-burger")?.addEventListener("click", (event) => {
      event.stopPropagation();
      const nav = document.getElementById("navbar");
      const open = !nav.classList.contains("menu-open");
      nav.classList.toggle("menu-open", open);
      event.currentTarget.setAttribute("aria-expanded", String(open));
    });
  }
});

document.addEventListener("DOMContentLoaded", () => {
  SB.setupNavMenus();
  document.getElementById("notif-btn")?.addEventListener("click", (event) => {
    event.stopPropagation();
    if (!SB.getToken()) {
      window.location.assign("/login?next=%2Fnotifications");
      return;
    }
    SB.closeNavMenus();
    SB.toggleNotifPanel();
  });
  document.getElementById("notif-panel")?.addEventListener("click", async (event) => {
    event.stopPropagation();
    const link = event.target.closest("[data-open]");
    if (link) {
      event.preventDefault();
      SB.openNotification(link.dataset.open, link.getAttribute("href"));
      return;
    }
    if (event.target.closest("#np-readall")) {
      try {
        await SB.api("/api/notifications/read-all", { method: "POST", body: JSON.stringify({}) });
        SB.loadNotifPanel();
        window.dispatchEvent(new Event("sb-notifications-changed"));
      } catch (error) {
        SB.toast(error.message);
      }
    }
  });
  document.addEventListener("click", () => {
    SB.closeNavMenus();
    SB.toggleNotifPanel(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      SB.closeNavMenus();
      SB.toggleNotifPanel(false);
    }
  });
  SB.refreshBell();
  // Re-check the bell every minute, and when the tab comes back into view.
  SB.bellTimer = setInterval(() => {
    if (!document.hidden) SB.refreshBell();
  }, 60000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) SB.refreshBell();
  });
  if (SB.getUser()?.role === "admin" && !document.getElementById("nl-admin")) {
    document.querySelector(".nav-links")?.insertAdjacentHTML("beforeend", '<li><a href="/admin" id="nl-admin" class="nav-plain">Admin</a></li>');
  }
});
window.addEventListener("sb-auth-changed", () => SB.refreshBell());
