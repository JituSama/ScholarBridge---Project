// Research Teams list page (feature 8): browse and filter open opportunities, the ones you created, and your applications.
let teamView = new URLSearchParams(window.location.search).get("view") || "browse";
let activeSkill = "";
let teamItems = [];

const $t = (id) => document.getElementById(id);

function setViewButtons() {
  document.querySelectorAll("#view-list [data-view]").forEach((btn) => btn.classList.toggle("on", btn.dataset.view === teamView));
  const browsing = teamView === "browse";
  $t("team-form").hidden = !browsing;
  $t("skill-row").hidden = !browsing;
}

function applicationCard(a) {
  const o = a.opportunity;
  const decided = a.decidedAt ? ` · updated ${SB.escape(SB.formatDate(a.decidedAt))}` : "";
  let actions = "";
  if (a.status === "pending") actions = `<button class="danger-btn" type="button" data-app-act="withdrawn" data-id="${a.id}">Withdraw</button>`;
  if (a.status === "accepted") actions = `<button class="danger-btn" type="button" data-app-act="left" data-id="${a.id}">Leave team</button>`;
  if (["withdrawn", "left"].includes(a.status) && TEAM.canApply({ ...o, myApplication: a })) {
    actions = `<button class="plnk" type="button" data-apply="${o.id}">Apply again</button>`;
  }
  return `<article class="pc team-card">
    <div class="pc-top"><div class="badges">${TEAM.appBadge(a.status)}${TEAM.placesBadge(o)}</div></div>
    <h2 class="ptitle"><a href="/teams/${o.id}">${SB.escape(o.title)}</a></h2>
    <div class="pmeta"><span class="pmi">Owner: <a href="/portfolio/${o.owner.id}">${SB.escape(o.owner.name || "")}</a></span>${o.researchArea ? `<span class="pmi">${SB.escape(o.researchArea)}</span>` : ""}</div>
    <p class="req-msg">${SB.escape(a.motivation)}</p>
    ${a.decisionNote ? `<div class="req-note"><strong>Owner's note:</strong> ${SB.escape(a.decisionNote)}</div>` : ""}
    <div class="pfoot"><div class="plnks"><a class="plnk" href="/teams/${o.id}">View team</a>${actions}</div><div class="pmi">Applied ${SB.escape(SB.formatDate(a.createdAt))}${decided}</div></div>
  </article>`;
}

function renderSkills(skills) {
  $t("skill-chips").innerHTML = skills.length
    ? skills
        .map((s) => `<button class="chip${s.name.toLowerCase() === activeSkill.toLowerCase() ? " on" : ""}" type="button" data-skill="${SB.escape(s.name)}">${SB.escape(s.name)} (${s.count})</button>`)
        .join("")
    : `<span class="hint-lbl">None yet</span>`;
}

function showEmpty(title, desc) {
  $t("team-none-title").textContent = title;
  $t("team-none-desc").textContent = desc;
  $t("team-none").style.display = "block";
}

async function refreshCounts() {
  try {
    const [mine, apps] = await Promise.all([SB.api("/api/teams?mine=1&status=all"), SB.api("/api/teams/applications/mine")]);
    $t("cnt-mine").textContent = mine.total;
    $t("cnt-apps").textContent = apps.results.length;
  } catch (_error) {
    /* counts are optional */
  }
}

async function loadTeams() {
  setViewButtons();
  const list = $t("team-list");
  $t("team-none").style.display = "none";
  if (!TEAM.requireMember()) {
    $t("team-sub").textContent = "Sign in with a student or supervisor account to see research teams.";
    list.innerHTML = "";
    return;
  }
  try {
    if (teamView === "applications") {
      const data = await SB.api("/api/teams/applications/mine");
      teamItems = data.results;
      $t("team-count").innerHTML = `<strong>${teamItems.length}</strong> application${teamItems.length === 1 ? "" : "s"}`;
      $t("team-sub").textContent = "Teams you applied to, and teams you are a member of.";
      list.innerHTML = teamItems.map(applicationCard).join("");
      if (!teamItems.length) showEmpty("No applications yet", "Browse open opportunities and apply to a team that fits your interests.");
    } else {
      const params = new URLSearchParams();
      if (teamView === "mine") {
        params.set("mine", "1");
        params.set("status", "all");
      } else {
        const q = $t("team-q").value.trim();
        if (q) params.set("q", q);
        if (activeSkill) params.set("skill", activeSkill);
      }
      const data = await SB.api(`/api/teams?${params}`);
      teamItems = data.results;
      if (teamView === "browse") renderSkills(data.skills);
      $t("team-count").innerHTML = `<strong>${data.total}</strong> opportunit${data.total === 1 ? "y" : "ies"}`;
      const q = $t("team-q").value.trim();
      $t("team-sub").textContent =
        teamView === "mine"
          ? "Opportunities you created. Open one to review applicants."
          : [q && `Matching “${q}”`, activeSkill && `Skill: ${activeSkill}`].filter(Boolean).join(" · ") || "All open opportunities";
      list.innerHTML = teamItems
        .map((o) => TEAM.card(o, { footer: TEAM.canApply(o) ? `<button class="plnk" type="button" data-apply="${o.id}">Apply to join</button>` : "" }))
        .join("");
      if (!teamItems.length) {
        if (teamView === "mine") showEmpty("You have not created a team yet", "Use New opportunity to describe a project and the skills you need.");
        else showEmpty("No opportunities found", "Try another search or skill, or open a team yourself.");
      }
    }
    refreshCounts();
  } catch (error) {
    if (error.status === 401) {
      SB.clearSession();
      SB.openAuth();
      return;
    }
    SB.toast(error.message);
  }
}

document.getElementById("view-list").addEventListener("click", (event) => {
  const btn = event.target.closest("[data-view]");
  if (!btn) return;
  teamView = btn.dataset.view;
  history.replaceState(null, "", teamView === "browse" ? "/teams" : `/teams?view=${teamView}`);
  loadTeams();
});

document.getElementById("team-form").addEventListener("submit", (event) => {
  event.preventDefault();
  loadTeams();
});

document.getElementById("skill-chips").addEventListener("click", (event) => {
  const chip = event.target.closest("[data-skill]");
  if (!chip) return;
  activeSkill = activeSkill.toLowerCase() === chip.dataset.skill.toLowerCase() ? "" : chip.dataset.skill;
  loadTeams();
});

document.getElementById("new-team").addEventListener("click", () => {
  if (!TEAM.requireMember()) return;
  TEAM.openEditor(null, (saved) => window.location.assign(`/teams/${saved.id}`));
});

document.getElementById("team-list").addEventListener("click", async (event) => {
  const apply = event.target.closest("[data-apply]");
  if (apply) {
    const opp = teamItems.map((x) => x.opportunity || x).find((o) => o.id === apply.dataset.apply);
    if (opp) TEAM.openApply(opp, loadTeams);
    return;
  }
  const act = event.target.closest("[data-app-act]");
  if (act) {
    const leaving = act.dataset.appAct === "left";
    const ok = await SB.confirm(leaving ? "Leave this team? You can apply again later while it has open positions." : "Withdraw this application?");
    if (!ok) return;
    try {
      await SB.api(`/api/teams/applications/${act.dataset.id}/status`, { method: "PATCH", body: JSON.stringify({ status: act.dataset.appAct }) });
      SB.toast(leaving ? "You left the team." : "Application withdrawn.");
      loadTeams();
    } catch (error) {
      SB.toast(error.message);
    }
  }
});

window.addEventListener("sb-auth-changed", loadTeams);
SB.refreshUser().finally(loadTeams);
