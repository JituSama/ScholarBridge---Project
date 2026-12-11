// One research team (feature 8): details, members, applying, and the owner's application review.
const teamId = document.getElementById("main").dataset.teamId;
let team = null;
let deciding = null; // { id, status, name }

const $d = (id) => document.getElementById(id);

function message(title, desc) {
  $d("tm-body").hidden = true;
  $d("tm-msg").style.display = "block";
  $d("tm-msg-title").textContent = title;
  $d("tm-msg-desc").textContent = desc || "";
}

function portfolioSummary(p, matched) {
  if (!p) return `<div class="pf-empty">No portfolio yet.</div>`;
  const counts = [
    p.publications && `${p.publications} publication${p.publications === 1 ? "" : "s"}`,
    p.projects && `${p.projects} project${p.projects === 1 ? "" : "s"}`,
    p.experience && `${p.experience} experience entr${p.experience === 1 ? "y" : "ies"}`
  ].filter(Boolean);
  return `<div class="app-pf">
    ${p.headline ? `<div class="pf-sub">${SB.escape(p.headline)}</div>` : ""}
    ${p.skills.length ? `<div class="pf-label">Skills</div><div class="pf-tags">${TEAM.skills(p.skills, matched)}</div>` : `<div class="pf-empty">No skills listed.</div>`}
    ${p.researchInterests.length ? `<div class="pf-label">Research interests</div><div class="pf-tags">${p.researchInterests.map((r) => `<span class="bdg bdg-off">${SB.escape(r)}</span>`).join("")}</div>` : ""}
    ${counts.length ? `<div class="pf-sub" style="margin-top:6px">${counts.join(" · ")}</div>` : ""}
  </div>`;
}

function applicationRow(a) {
  const matched = a.matchingSkills || [];
  const need = team.requiredSkills.length;
  let actions = "";
  if (a.status === "pending") {
    actions = `<button class="plnk" type="button" data-decide="accepted" data-id="${a.id}" ${team.openPlaces > 0 ? "" : "disabled title=\"All positions are filled\""}>Accept</button>
      <button class="danger-btn" type="button" data-decide="rejected" data-id="${a.id}">Reject</button>`;
  } else if (a.status === "accepted") {
    actions = `<button class="danger-btn" type="button" data-decide="removed" data-id="${a.id}">Remove from team</button>`;
  }
  return `<div class="pf-entry">
    <div class="pf-sec-hdr">
      <h3><a href="/portfolio/${a.applicant.id}">${SB.escape(a.applicant.name)}</a> <span class="pf-sub" style="display:inline">· ${a.applicant.role === "supervisor" ? "Supervisor" : "Student"}</span></h3>
      <div class="badges">${TEAM.appBadge(a.status)}${need ? `<span class="bdg ${matched.length ? "skill-hit" : "bdg-off"}">${matched.length} / ${need} skills match</span>` : ""}</div>
    </div>
    <p class="req-msg">${SB.escape(a.motivation)}</p>
    ${portfolioSummary(a.portfolio, matched)}
    ${a.decisionNote ? `<div class="req-note" style="margin-top:8px"><strong>Your note:</strong> ${SB.escape(a.decisionNote)}</div>` : ""}
    <div class="pf-acts"><a class="ghost-btn" href="/portfolio/${a.applicant.id}" style="display:inline-flex;align-items:center">View full portfolio</a>${actions}</div>
    <div class="pf-sub">Applied ${SB.escape(SB.formatDate(a.createdAt))}${a.decidedAt ? ` · decided ${SB.escape(SB.formatDate(a.decidedAt))}` : ""}</div>
  </div>`;
}

function renderApplications() {
  const filter = $d("tm-apps-filter").value;
  const apps = (team.applications || []).filter((a) => !filter || a.status === filter);
  $d("tm-apps-count").textContent = (team.applications || []).filter((a) => a.status === "pending").length;
  $d("tm-apps").innerHTML = apps.length
    ? apps.map(applicationRow).join("")
    : `<p class="pf-empty">${filter === "pending" ? "No applications are waiting for a decision." : "No applications here."}</p>`;
}

function renderMine() {
  const el = $d("tm-mine");
  const a = team.myApplication;
  if (team.isOwner) {
    el.innerHTML = "";
    return;
  }
  let html = "";
  if (a) {
    html += `<div class="req-note" style="margin-top:14px"><strong>Your application:</strong> ${TEAM.APP_LABELS[a.status]}${a.status === "accepted" ? ". You are a member of this team." : ""}${
      a.decisionNote ? `<br><strong>Owner's note:</strong> ${SB.escape(a.decisionNote)}` : ""
    }</div>`;
  }
  const buttons = [];
  if (TEAM.canApply(team)) buttons.push(`<button class="srch-btn" type="button" id="tm-apply" style="height:37px;padding:0 16px">${a ? "Apply again" : "Apply to join"}</button>`);
  if (a && a.status === "pending") buttons.push(`<button class="danger-btn" type="button" data-self="withdrawn">Withdraw application</button>`);
  if (a && a.status === "accepted") buttons.push(`<button class="danger-btn" type="button" data-self="left">Leave team</button>`);
  if (!buttons.length && !a && team.status === "closed") html += `<p class="pf-note" style="margin-top:12px">This opportunity is closed to new applications.</p>`;
  if (!buttons.length && !a && team.status === "open" && team.openPlaces <= 0) html += `<p class="pf-note" style="margin-top:12px">All positions on this team are filled.</p>`;
  el.innerHTML = html + (buttons.length ? `<div class="pf-acts" style="margin-top:12px">${buttons.join("")}</div>` : "");
}

function render() {
  $d("tm-msg").style.display = "none";
  $d("tm-body").hidden = false;
  document.title = `${team.title} | ScholarBridge`;
  $d("tm-crumb").textContent = team.title;
  $d("tm-title").textContent = team.title;
  $d("tm-badges").innerHTML = `${TEAM.placesBadge(team)}<span class="bdg bdg-yr">${team.acceptedCount} / ${team.positions} members</span>${team.researchArea ? `<span class="bdg bdg-tp">${SB.escape(team.researchArea)}</span>` : ""}`;
  $d("tm-owner").innerHTML = `Created by <a class="pf-link" href="/portfolio/${team.owner.id}">${SB.escape(team.owner.name)}</a> (${team.owner.role === "supervisor" ? "Supervisor" : "Student"}) on ${SB.escape(SB.formatDate(team.createdAt))}`;
  $d("tm-desc").textContent = team.description;
  $d("tm-skills").innerHTML = team.requiredSkills.length ? TEAM.skills(team.requiredSkills) : `<span class="pf-empty">No specific skills listed.</span>`;
  $d("tm-actions").innerHTML = team.isOwner
    ? `<button class="ghost-btn" type="button" id="tm-edit">Edit</button>
       <button class="ghost-btn" type="button" id="tm-toggle">${team.status === "open" ? "Close to applications" : "Reopen"}</button>
       <button class="danger-btn" type="button" id="tm-delete">Delete</button>`
    : "";
  $d("tm-members-count").textContent = team.members.length;
  $d("tm-members").innerHTML = team.members.length
    ? team.members
        .map((m) => `<div class="pf-entry"><h3><a href="/portfolio/${m.id}">${SB.escape(m.name)}</a></h3><div class="pf-sub">${m.role === "supervisor" ? "Supervisor" : "Student"}${m.since ? ` · joined ${SB.escape(SB.formatDate(m.since))}` : ""}</div></div>`)
        .join("")
    : `<p class="pf-empty">No members yet.</p>`;
  $d("tm-apps-card").hidden = !team.isOwner;
  if (team.isOwner) renderApplications();
  renderMine();
}

async function loadTeam() {
  if (!TEAM.requireMember()) {
    message("Sign in to view this team", "Research teams are visible to signed-in students and supervisors.");
    return;
  }
  try {
    team = await SB.api(`/api/teams/${encodeURIComponent(teamId)}`);
    render();
  } catch (error) {
    if (error.status === 401) {
      SB.clearSession();
      SB.openAuth();
      return;
    }
    message(error.status === 404 ? "Team not found" : "Could not load this team", error.status === 404 ? "It may have been deleted by its owner." : error.message);
  }
}

async function setApplicationStatus(id, status, note) {
  await SB.api(`/api/teams/applications/${id}/status`, { method: "PATCH", body: JSON.stringify({ status, note }) });
}

$d("tm-body").addEventListener("click", async (event) => {
  const target = event.target;
  if (target.closest("#tm-apply")) {
    TEAM.openApply(team, loadTeam);
    return;
  }
  if (target.closest("#tm-edit")) {
    TEAM.openEditor(team, loadTeam);
    return;
  }
  if (target.closest("#tm-toggle")) {
    const next = team.status === "open" ? "closed" : "open";
    try {
      await SB.api(`/api/teams/${team.id}/status`, { method: "PATCH", body: JSON.stringify({ status: next }) });
      SB.toast(next === "closed" ? "Closed to new applications." : "Reopened for applications.");
      loadTeam();
    } catch (error) {
      SB.toast(error.message);
    }
    return;
  }
  if (target.closest("#tm-delete")) {
    const ok = await SB.confirm("Delete this opportunity? Its applications and member list are deleted too.");
    if (!ok) return;
    try {
      await SB.api(`/api/teams/${team.id}`, { method: "DELETE" });
      window.location.assign("/teams?view=mine");
    } catch (error) {
      SB.toast(error.message);
    }
    return;
  }
  const self = target.closest("[data-self]");
  if (self) {
    const leaving = self.dataset.self === "left";
    const ok = await SB.confirm(leaving ? "Leave this team?" : "Withdraw your application?");
    if (!ok) return;
    try {
      await setApplicationStatus(team.myApplication.id, self.dataset.self, "");
      SB.toast(leaving ? "You left the team." : "Application withdrawn.");
      loadTeam();
    } catch (error) {
      SB.toast(error.message);
    }
    return;
  }
  const decide = target.closest("[data-decide]");
  if (decide) {
    const app = team.applications.find((a) => a.id === decide.dataset.id);
    const labels = { accepted: "Accept", rejected: "Reject", removed: "Remove from team" };
    deciding = { id: app.id, status: decide.dataset.decide };
    $d("decide-title").textContent = `${labels[deciding.status]}: ${app.applicant.name}`;
    $d("decide-sub").textContent =
      deciding.status === "accepted"
        ? "They become a member of this team and see your decision on their applications page."
        : deciding.status === "rejected"
          ? "They see that the application was rejected, with your note if you add one."
          : "They stop being a member. Their place opens up again.";
    $d("decide-ok").textContent = labels[deciding.status];
    $d("decide-ok").className = deciding.status === "accepted" ? "srch-btn" : "danger-btn";
    $d("decide-note").value = "";
    $d("decide-error").textContent = "";
    $d("decide-overlay").classList.add("show");
  }
});

$d("tm-apps-filter").addEventListener("change", renderApplications);
$d("decide-cancel").addEventListener("click", () => $d("decide-overlay").classList.remove("show"));
$d("decide-ok").addEventListener("click", async () => {
  const btn = $d("decide-ok");
  btn.disabled = true;
  try {
    await setApplicationStatus(deciding.id, deciding.status, $d("decide-note").value);
    $d("decide-overlay").classList.remove("show");
    SB.toast("Decision saved.");
    loadTeam();
  } catch (error) {
    $d("decide-error").textContent = error.message;
  } finally {
    btn.disabled = false;
  }
});

window.addEventListener("sb-auth-changed", loadTeam);
SB.refreshUser().finally(loadTeam);
