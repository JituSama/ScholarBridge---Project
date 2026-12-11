// Shared by the Research Teams pages (feature 8): opportunity cards and the create/edit and apply forms.
const TEAM = {
  APP_LABELS: { pending: "Pending", accepted: "Member", rejected: "Rejected", withdrawn: "Withdrawn", left: "Left team", removed: "Removed" },

  // Teams are for student and supervisor accounts. Returns the user, or null after sending them to sign in.
  requireMember() {
    const user = SB.getUser();
    if (!SB.getToken() || !user) {
      SB.openAuth();
      return null;
    }
    if (!["user", "supervisor"].includes(user.role)) {
      SB.toast("Research teams are for student and supervisor accounts.");
      return null;
    }
    return user;
  },

  appBadge(status) {
    return `<span class="bdg st-${status === "accepted" ? "accepted" : status}">${this.APP_LABELS[status] || status}</span>`;
  },

  placesBadge(o) {
    if (o.status === "closed") return `<span class="bdg bdg-off">Closed</span>`;
    return o.openPlaces > 0
      ? `<span class="bdg bdg-ok">${o.openPlaces} open position${o.openPlaces === 1 ? "" : "s"}</span>`
      : `<span class="bdg bdg-off">Team full</span>`;
  },

  skills(list, matched = []) {
    const hit = new Set(matched.map((s) => s.toLowerCase()));
    return list
      .map((s) => `<span class="bdg ${hit.has(s.toLowerCase()) ? "skill-hit" : "bdg-tp"}">${SB.escape(s)}</span>`)
      .join("");
  },

  card(o, { footer = "" } = {}) {
    const mine = o.myApplication ? this.appBadge(o.myApplication.status) : "";
    const owner = o.owner && o.owner.name
      ? `<a href="/portfolio/${o.owner.id}">${SB.escape(o.owner.name)}</a> · ${o.owner.role === "supervisor" ? "Supervisor" : "Student"}`
      : "";
    const desc = o.description.length > 280 ? `${o.description.slice(0, 280)}…` : o.description;
    return `<article class="pc team-card">
      <div class="pc-top"><div class="badges">${this.placesBadge(o)}<span class="bdg bdg-yr">${o.acceptedCount} / ${o.positions} members</span>${o.isOwner ? '<span class="bdg bdg-off">Created by you</span>' : ""}${mine}</div></div>
      <h2 class="ptitle"><a href="/teams/${o.id}">${SB.escape(o.title)}</a></h2>
      <div class="pmeta">${owner ? `<span class="pmi">${owner}</span>` : ""}${o.researchArea ? `<span class="pmi">${SB.escape(o.researchArea)}</span>` : ""}<span class="pmi">${SB.escape(SB.formatDate(o.createdAt))}</span></div>
      <p class="pabs">${SB.escape(desc)}</p>
      ${o.requiredSkills.length ? `<div class="badges">${this.skills(o.requiredSkills)}</div>` : ""}
      <div class="pfoot"><div class="plnks"><a class="plnk" href="/teams/${o.id}">${o.isOwner ? "Manage team" : "View details"}</a>${footer}</div></div>
    </article>`;
  },

  canApply(o) {
    return !o.isOwner && o.status === "open" && o.openPlaces > 0 && (!o.myApplication || ["withdrawn", "left"].includes(o.myApplication.status));
  },

  // Create (opp = null) or edit an opportunity. onSaved(opportunity) runs after a successful save.
  openEditor(opp, onSaved) {
    const $ = (id) => document.getElementById(id);
    $("opp-title").textContent = opp ? "Edit opportunity" : "New research team opportunity";
    $("opp-save").textContent = opp ? "Save changes" : "Create";
    $("opp-name").value = opp ? opp.title : "";
    $("opp-desc").value = opp ? opp.description : "";
    $("opp-area").value = opp ? opp.researchArea : "";
    $("opp-positions").value = opp ? opp.positions : 2;
    $("opp-skills").value = opp ? opp.requiredSkills.join(", ") : "";
    $("opp-error").textContent = "";
    $("opp-overlay").classList.add("show");
    $("opp-name").focus();
    this._editing = { opp, onSaved };
  },

  openApply(opp, onSent) {
    const $ = (id) => document.getElementById(id);
    $("apply-title").textContent = `Apply to join “${opp.title}”`;
    $("apply-motivation").value = "";
    $("apply-count").textContent = "0 / 2000";
    $("apply-error").textContent = "";
    $("apply-overlay").classList.add("show");
    $("apply-motivation").focus();
    this._applying = { opp, onSent };
  }
};

document.getElementById("opp-cancel").addEventListener("click", () => document.getElementById("opp-overlay").classList.remove("show"));
document.getElementById("apply-cancel").addEventListener("click", () => document.getElementById("apply-overlay").classList.remove("show"));
document.getElementById("apply-motivation").addEventListener("input", (event) => {
  document.getElementById("apply-count").textContent = `${event.target.value.trim().length} / 2000`;
});

document.getElementById("opp-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const $ = (id) => document.getElementById(id);
  const body = {
    title: $("opp-name").value,
    description: $("opp-desc").value,
    researchArea: $("opp-area").value,
    positions: Number($("opp-positions").value),
    requiredSkills: $("opp-skills").value
  };
  const { opp, onSaved } = TEAM._editing || {};
  const btn = $("opp-save");
  btn.disabled = true;
  try {
    const saved = opp
      ? await SB.api(`/api/teams/${opp.id}`, { method: "PUT", body: JSON.stringify(body) })
      : await SB.api("/api/teams", { method: "POST", body: JSON.stringify(body) });
    $("opp-overlay").classList.remove("show");
    SB.toast(opp ? "Opportunity updated." : "Opportunity created.");
    if (onSaved) onSaved(saved);
  } catch (error) {
    $("opp-error").textContent = error.message;
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("apply-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const $ = (id) => document.getElementById(id);
  const motivation = $("apply-motivation").value.trim();
  if (motivation.length < 20) {
    $("apply-error").textContent = "Motivation must be at least 20 characters.";
    return;
  }
  const { opp, onSent } = TEAM._applying || {};
  const btn = $("apply-send");
  btn.disabled = true;
  try {
    await SB.api(`/api/teams/${opp.id}/applications`, { method: "POST", body: JSON.stringify({ motivation }) });
    $("apply-overlay").classList.remove("show");
    SB.toast("Application sent.");
    if (onSent) onSent();
  } catch (error) {
    $("apply-error").textContent = error.message;
  } finally {
    btn.disabled = false;
  }
});
