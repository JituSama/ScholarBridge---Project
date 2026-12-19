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

// Pages the sign-in screen may send people back to.
const SB_NEXT_PAGES = ["/library", "/search", "/supervisors", "/supervision", "/supervisor-profile", "/admin", "/proposals", "/portfolio", "/people", "/teams", "/meetings", "/trends"];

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

  // The bell counts supervision requests waiting for a decision plus meetings waiting for an answer (feature 11).
  bellTarget: "/supervision",

  async refreshBell() {
    const dot = document.getElementById("notif-dot");
    if (!dot || !this.getToken()) {
      if (dot) dot.hidden = true;
      return;
    }
    try {
      const [requests, meetings] = await Promise.all([
        this.api("/api/supervision-requests/summary").catch(() => ({ incomingPending: 0 })),
        this.api("/api/meetings/summary").catch(() => ({ waitingForMe: 0 }))
      ]);
      const reqCount = requests.incomingPending || 0;
      const meetCount = meetings.waitingForMe || 0;
      const count = reqCount + meetCount;
      this.bellTarget = meetCount && !reqCount ? "/meetings" : "/supervision";
      dot.hidden = !count;
      dot.textContent = count > 9 ? "9+" : String(count || "");
      const parts = [];
      if (reqCount) parts.push(`${reqCount} supervision request${reqCount === 1 ? "" : "s"}`);
      if (meetCount) parts.push(`${meetCount} meeting${meetCount === 1 ? "" : "s"}`);
      document.getElementById("notif-btn").title = count ? `${parts.join(" and ")} waiting for you` : "Requests and meetings";
    } catch (_error) {
      dot.hidden = true;
    }
  }
});

document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("notif-btn")?.addEventListener("click", () => {
    window.location.assign(SB.getToken() ? SB.bellTarget : "/login?next=%2Fsupervision");
  });
  SB.refreshBell();
  if (SB.getUser()?.role === "admin" && !document.getElementById("nl-admin")) {
    document.querySelector(".nav-links")?.insertAdjacentHTML("beforeend", '<li><a href="/admin" id="nl-admin">Admin</a></li>');
  }
});
window.addEventListener("sb-auth-changed", () => SB.refreshBell());
