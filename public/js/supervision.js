let activeStatus = "";
let requests = [];
let deciding = null; // { id, status }

const STATUS_LABELS = { pending: "Pending", accepted: "Accepted", rejected: "Rejected", withdrawn: "Withdrawn" };

function requireSignIn() {
  if (SB.getToken()) {
    return true;
  }
  document.getElementById("req-none").style.display = "block";
  SB.openAuth();
  return false;
}

function actionsFor(r) {
  // Feature 11: a student with an accepted supervisor can book meetings.
  if (r.status === "accepted" && r.viewerIs === "student") {
    return `<a class="plnk" href="/meetings">Book a meeting</a>`;
  }
  if (r.status !== "pending") {
    return "";
  }
  if (r.viewerIs === "supervisor") {
    return `<button class="plnk" type="button" data-act="accepted" data-id="${r.id}">Accept</button>
      <button class="danger-btn" type="button" data-act="rejected" data-id="${r.id}">Reject</button>`;
  }
  return `<button class="danger-btn" type="button" data-act="withdrawn" data-id="${r.id}">Withdraw request</button>`;
}

function requestCard(r) {
  const other = r.viewerIs === "student" ? r.supervisor : r.student;
  const role = r.viewerIs === "student" ? "Supervisor" : "Student";
  const decided = r.decidedAt ? ` · decided ${SB.escape(SB.formatDate(r.decidedAt))}` : "";
  return `<article class="pc">
    <div class="pc-top">
      <div class="badges">
        <span class="bdg st-${r.status}">${STATUS_LABELS[r.status]}</span>
        <span class="bdg bdg-tp">${SB.escape(r.researchArea)}</span>
        <span class="bdg bdg-off">${r.viewerIs === "student" ? "Sent by you" : "Sent to you"}</span>
      </div>
    </div>
    <h2 class="ptitle" style="cursor:default">${role}: ${other ? `<a href="/portfolio/${other.id}">${SB.escape(other.name)}</a>` : "Deleted account"}</h2>
    ${other && other.email ? `<div class="pmeta"><span class="pmi">${SB.escape(other.email)}</span></div>` : ""}
    <p class="req-msg">${SB.escape(r.message)}</p>
    ${r.decisionNote ? `<div class="req-note"><strong>${r.status === "withdrawn" ? "Note" : "Supervisor's note"}:</strong> ${SB.escape(r.decisionNote)}</div>` : ""}
    <div class="pfoot"><div class="plnks">${other ? `<a class="plnk" href="/portfolio/${other.id}">${r.viewerIs === "supervisor" ? "View student's portfolio" : "View portfolio"}</a>` : ""}${actionsFor(r)}</div><div class="pmi">Sent ${SB.escape(SB.formatDate(r.createdAt))}${decided}</div></div>
  </article>`;
}

async function loadRequests() {
  if (!requireSignIn()) {
    return;
  }
  const user = SB.getUser();
  const isSupervisor = user && user.role === "supervisor";
  document.getElementById("sup-actions").hidden = !isSupervisor;
  document.getElementById("find-btn").style.display = isSupervisor ? "none" : "";
  document.getElementById("req-lead").textContent = isSupervisor
    ? "Students who want you as their supervisor. Read their message, then accept or reject."
    : "Requests you have sent and the supervisor's decision.";
  document.getElementById("req-none-desc").textContent = isSupervisor
    ? "When a student asks you to supervise them, the request shows up here."
    : "Find a supervisor whose research areas match yours and send a request.";

  try {
    const query = activeStatus ? `?status=${activeStatus}` : "";
    const data = await SB.api(`/api/supervision-requests${query}`);
    requests = data.results;
    const total = Object.values(data.counts).reduce((sum, n) => sum + n, 0);
    document.querySelector('[data-count="all"]').textContent = total;
    Object.entries(data.counts).forEach(([status, n]) => {
      document.querySelector(`[data-count="${status}"]`).textContent = n;
    });
    document.querySelectorAll("#status-list [data-status]").forEach((btn) => {
      btn.classList.toggle("on", btn.dataset.status === activeStatus);
    });
    document.getElementById("req-count").innerHTML = `<strong>${requests.length}</strong> request${requests.length === 1 ? "" : "s"}`;
    document.getElementById("req-sub").textContent = activeStatus ? STATUS_LABELS[activeStatus] : "All statuses";
    const list = document.getElementById("req-list");
    list.innerHTML = requests.map(requestCard).join("");
    list.style.display = requests.length ? "flex" : "none";
    document.getElementById("req-none").style.display = requests.length ? "none" : "block";
    SB.refreshBell();
  } catch (error) {
    if (error.status === 401) {
      SB.clearSession();
      requireSignIn();
      return;
    }
    SB.toast(error.message);
  }
}

async function changeStatus(id, status, note) {
  await SB.api(`/api/supervision-requests/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status, note })
  });
  SB.toast(`Request ${STATUS_LABELS[status].toLowerCase()}.`);
  loadRequests();
}

document.getElementById("status-list").addEventListener("click", (event) => {
  const btn = event.target.closest("[data-status]");
  if (!btn) return;
  activeStatus = btn.dataset.status;
  loadRequests();
});

document.getElementById("req-list").addEventListener("click", async (event) => {
  const btn = event.target.closest("[data-act]");
  if (!btn) return;
  const r = requests.find((item) => item.id === btn.dataset.id);
  const status = btn.dataset.act;
  if (status === "withdrawn") {
    const ok = await SB.confirm(`Withdraw your request to ${r.supervisor.name}?`);
    if (!ok) return;
    try {
      await changeStatus(r.id, status, "");
    } catch (error) {
      SB.toast(error.message);
    }
    return;
  }
  deciding = { id: r.id, status };
  document.getElementById("decide-title").textContent = status === "accepted" ? "Accept request" : "Reject request";
  document.getElementById("decide-sub").textContent = `${r.student.name} · ${r.researchArea}`;
  document.getElementById("decide-note").value = "";
  document.getElementById("decide-error").textContent = "";
  document.getElementById("decide-ok").textContent = status === "accepted" ? "Accept" : "Reject";
  document.getElementById("decide-overlay").classList.add("show");
});

document.getElementById("decide-cancel").addEventListener("click", () => {
  document.getElementById("decide-overlay").classList.remove("show");
});

document.getElementById("decide-ok").addEventListener("click", async () => {
  try {
    await changeStatus(deciding.id, deciding.status, document.getElementById("decide-note").value.trim());
    document.getElementById("decide-overlay").classList.remove("show");
  } catch (error) {
    document.getElementById("decide-error").textContent = error.message;
  }
});

window.addEventListener("sb-auth-changed", loadRequests);
SB.refreshUser().finally(loadRequests);
