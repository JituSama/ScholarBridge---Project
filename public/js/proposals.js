// Feature 3: research proposals. Students write and submit; their supervisor reviews.
const FIELDS = ["title", "researchProblem", "objectives", "methodology", "expectedOutcome"];
const SECTION_LABELS = {
  researchProblem: "Research problem",
  objectives: "Objectives",
  methodology: "Methodology",
  expectedOutcome: "Expected outcome"
};
const STATUS_LABELS = {
  draft: "Draft",
  submitted: "Submitted",
  revision_required: "Revision Required",
  accepted: "Accepted",
  rejected: "Rejected"
};

let activeStatus = "";
let proposals = [];
let editingId = null; // null = new proposal
let reviewingId = null;
let isSupervisor = false;
const open = new Set(); // ids of cards showing full text

function requireSignIn() {
  if (SB.getToken()) {
    return true;
  }
  document.getElementById("prop-none").style.display = "block";
  SB.openAuth();
  return false;
}

function actionsFor(p) {
  const buttons = [];
  buttons.push(`<button class="plnk" type="button" data-act="toggle" data-id="${p.id}">${open.has(p.id) ? "Hide details" : "Show details"}</button>`);
  if (p.canEdit) {
    buttons.push(`<button class="plnk" type="button" data-act="edit" data-id="${p.id}">Edit</button>`);
    buttons.push(`<button class="plnk" type="button" data-act="submit" data-id="${p.id}">${p.status === "draft" ? "Submit" : "Resubmit"}</button>`);
  }
  if (p.canDelete) {
    buttons.push(`<button class="danger-btn" type="button" data-act="delete" data-id="${p.id}">Delete draft</button>`);
  }
  if (p.canReview) {
    buttons.push(`<button class="plnk" type="button" data-act="review" data-id="${p.id}">Review</button>`);
  }
  return buttons.join("");
}

function dates(p) {
  const parts = [`Updated ${SB.formatDate(p.updatedAt)}`];
  if (p.submittedAt) parts.push(`submitted ${SB.formatDate(p.submittedAt)}`);
  if (p.reviewedAt) parts.push(`reviewed ${SB.formatDate(p.reviewedAt)}`);
  return SB.escape(parts.join(" · "));
}

function proposalCard(p) {
  const who = p.viewerIs === "student"
    ? (p.reviewer ? `Supervisor: ${SB.escape(p.reviewer.name)}` : "Not sent yet")
    : `Student: ${SB.escape(p.student ? p.student.name : "Deleted account")}${p.student && p.student.email ? ` · ${SB.escape(p.student.email)}` : ""}`;
  const sections = Object.entries(SECTION_LABELS)
    .map(([key, label]) => `<div class="prop-sec"><h3>${label}</h3><p class="req-msg">${p[key] ? SB.escape(p[key]) : "<em>Not written yet</em>"}</p></div>`)
    .join("");
  const history = p.history.length
    ? `<ul class="prop-hist">${p.history
        .map((h) => `<li>${SB.escape(h.statusLabel)}${h.by ? ` by ${SB.escape(h.by)}` : ""}, ${SB.escape(SB.formatDate(h.at))}${h.note ? `: “${SB.escape(h.note)}”` : ""}</li>`)
        .join("")}</ul>`
    : "";
  return `<article class="pc">
    <div class="pc-top">
      <div class="badges">
        <span class="bdg st-${p.status}">${STATUS_LABELS[p.status]}</span>
        <span class="bdg bdg-off">${who}</span>
      </div>
    </div>
    <h2 class="ptitle" style="cursor:default">${SB.escape(p.title)}</h2>
    ${p.feedback ? `<div class="req-note"><strong>Supervisor's feedback:</strong> ${SB.escape(p.feedback)}</div>` : ""}
    <div class="prop-body" ${open.has(p.id) ? "" : "hidden"}>${sections}${history}</div>
    <div class="pfoot"><div class="plnks">${actionsFor(p)}</div><div class="pmi">${dates(p)}</div></div>
  </article>`;
}

function render() {
  const list = document.getElementById("prop-list");
  list.innerHTML = proposals.map(proposalCard).join("");
  list.style.display = proposals.length ? "flex" : "none";
  document.getElementById("prop-none").style.display = proposals.length ? "none" : "block";
}

function setRoleText() {
  document.getElementById("new-btn").hidden = isSupervisor;
  document.getElementById("f-draft").hidden = isSupervisor;
  document.getElementById("prop-heading").textContent = isSupervisor ? "Student Proposals" : "My Proposals";
  document.getElementById("prop-lead").textContent = isSupervisor
    ? "Proposals your students have sent you. Accept, reject, or ask for a revision with feedback."
    : "Write a research proposal, send it to your supervisor, and follow its review.";
  document.getElementById("prop-none-desc").textContent = isSupervisor
    ? "When one of your students submits a proposal, it shows up here."
    : "Start a draft. You can save it and come back before you submit it.";
}

async function checkSupervisor() {
  if (isSupervisor) {
    document.getElementById("no-sup-banner").hidden = true;
    return;
  }
  try {
    const data = await SB.api("/api/supervision-requests?status=accepted");
    document.getElementById("no-sup-banner").hidden = data.results.some((r) => r.viewerIs === "student");
  } catch (_error) {
    document.getElementById("no-sup-banner").hidden = true;
  }
}

async function loadProposals() {
  if (!requireSignIn()) {
    return;
  }
  const user = SB.getUser();
  isSupervisor = Boolean(user && user.role === "supervisor");
  setRoleText();
  checkSupervisor();
  try {
    const params = new URLSearchParams({ view: isSupervisor ? "review" : "mine" });
    if (activeStatus) params.set("status", activeStatus);
    const data = await SB.api(`/api/proposals?${params}`);
    proposals = data.results;
    const total = Object.values(data.counts).reduce((sum, n) => sum + n, 0);
    document.querySelector('[data-count="all"]').textContent = total;
    Object.entries(data.counts).forEach(([status, n]) => {
      document.querySelector(`[data-count="${status}"]`).textContent = n;
    });
    document.querySelectorAll("#status-list [data-status]").forEach((btn) => {
      btn.classList.toggle("on", btn.dataset.status === activeStatus);
    });
    document.getElementById("prop-count").innerHTML = `<strong>${proposals.length}</strong> proposal${proposals.length === 1 ? "" : "s"}`;
    document.getElementById("prop-sub").textContent = activeStatus ? STATUS_LABELS[activeStatus] : "All statuses";
    render();
  } catch (error) {
    if (error.status === 401) {
      SB.clearSession();
      requireSignIn();
      return;
    }
    SB.toast(error.message);
  }
}

function openEditor(p) {
  editingId = p ? p.id : null;
  document.getElementById("edit-title").textContent = p ? "Edit proposal" : "New proposal";
  FIELDS.forEach((key) => {
    document.getElementById(`e-${key}`).value = p ? p[key] : "";
  });
  const fb = document.getElementById("edit-feedback");
  fb.hidden = !(p && p.feedback);
  fb.innerHTML = p && p.feedback ? `<strong>Supervisor's feedback:</strong> ${SB.escape(p.feedback)}` : "";
  document.getElementById("edit-submit").textContent = p && p.status === "revision_required" ? "Save and resubmit" : "Save and submit";
  document.getElementById("edit-error").textContent = "";
  document.getElementById("edit-overlay").classList.add("show");
  document.getElementById("e-title").focus();
}

function readEditor() {
  return Object.fromEntries(FIELDS.map((key) => [key, document.getElementById(`e-${key}`).value]));
}

async function saveEditor() {
  const body = JSON.stringify(readEditor());
  const saved = editingId
    ? await SB.api(`/api/proposals/${editingId}`, { method: "PUT", body })
    : await SB.api("/api/proposals", { method: "POST", body });
  editingId = saved.id;
  return saved;
}

async function submitProposal(id) {
  await SB.api(`/api/proposals/${id}/submit`, { method: "POST" });
  SB.toast("Proposal sent to your supervisor.");
}

document.getElementById("new-btn").addEventListener("click", () => openEditor(null));
document.getElementById("edit-cancel").addEventListener("click", () => {
  document.getElementById("edit-overlay").classList.remove("show");
  loadProposals();
});

document.getElementById("edit-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await saveEditor();
    document.getElementById("edit-overlay").classList.remove("show");
    SB.toast("Draft saved.");
    loadProposals();
  } catch (error) {
    document.getElementById("edit-error").textContent = error.message;
  }
});

document.getElementById("edit-submit").addEventListener("click", async () => {
  try {
    const saved = await saveEditor();
    await submitProposal(saved.id);
    document.getElementById("edit-overlay").classList.remove("show");
    loadProposals();
  } catch (error) {
    // The text is saved even when submitting fails, so the student does not lose work.
    document.getElementById("edit-error").textContent = error.message;
  }
});

document.getElementById("status-list").addEventListener("click", (event) => {
  const btn = event.target.closest("[data-status]");
  if (!btn) return;
  activeStatus = btn.dataset.status;
  loadProposals();
});

document.getElementById("prop-list").addEventListener("click", async (event) => {
  const btn = event.target.closest("[data-act]");
  if (!btn) return;
  const p = proposals.find((item) => item.id === btn.dataset.id);
  if (!p) return;
  const act = btn.dataset.act;
  try {
    if (act === "toggle") {
      if (open.has(p.id)) open.delete(p.id);
      else open.add(p.id);
      render();
    } else if (act === "edit") {
      openEditor(p);
    } else if (act === "submit") {
      const ok = await SB.confirm(`Send “${p.title}” to your supervisor? You cannot edit it while it is under review.`);
      if (!ok) return;
      await submitProposal(p.id);
      loadProposals();
    } else if (act === "delete") {
      const ok = await SB.confirm(`Delete the draft “${p.title}”? This cannot be undone.`);
      if (!ok) return;
      await SB.api(`/api/proposals/${p.id}`, { method: "DELETE" });
      SB.toast("Draft deleted.");
      loadProposals();
    } else if (act === "review") {
      reviewingId = p.id;
      document.getElementById("review-sub").textContent = `${p.title} · ${p.student ? p.student.name : ""}`;
      document.getElementById("review-status").value = "accepted";
      document.getElementById("review-feedback").value = "";
      document.getElementById("review-error").textContent = "";
      document.getElementById("review-overlay").classList.add("show");
    }
  } catch (error) {
    SB.toast(error.message);
  }
});

document.getElementById("review-cancel").addEventListener("click", () => {
  document.getElementById("review-overlay").classList.remove("show");
});

document.getElementById("review-ok").addEventListener("click", async () => {
  const status = document.getElementById("review-status").value;
  try {
    await SB.api(`/api/proposals/${reviewingId}/review`, {
      method: "PATCH",
      body: JSON.stringify({ status, feedback: document.getElementById("review-feedback").value.trim() })
    });
    document.getElementById("review-overlay").classList.remove("show");
    SB.toast(`Proposal marked ${STATUS_LABELS[status]}.`);
    loadProposals();
  } catch (error) {
    document.getElementById("review-error").textContent = error.message;
  }
});

window.addEventListener("sb-auth-changed", loadProposals);
SB.refreshUser().finally(loadProposals);
