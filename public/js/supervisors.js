let supervisors = [];
let activeArea = "";
let requesting = null; // the supervisor the request modal is open for

function supervisorCard(s) {
  const areas = s.researchAreas.map((a) => `<span class="bdg bdg-tp">${SB.escape(a)}</span>`).join("");
  const open = s.acceptingStudents && s.openPlaces > 0;
  const status = !s.acceptingStudents
    ? `<span class="bdg bdg-off">Not taking students</span>`
    : s.openPlaces > 0
      ? `<span class="bdg bdg-ok">Accepting students</span>`
      : `<span class="bdg bdg-off">No open places</span>`;
  const canRequest = open && s.researchAreas.length > 0;
  const meta = [s.designation, s.department].filter(Boolean).map(SB.escape).join(" · ");
  return `<article class="pc sup-card">
    <div class="pc-top"><div class="badges">${status}<span class="bdg bdg-yr">${s.acceptedCount} / ${s.maxStudents} students</span></div></div>
    <h2 class="ptitle"><a href="/portfolio/${s.id}">${SB.escape(s.name)}</a></h2>
    ${meta ? `<div class="sup-meta">${meta}</div>` : ""}
    ${areas ? `<div class="badges">${areas}</div>` : `<div class="sup-meta">No research areas listed yet.</div>`}
    ${s.bio ? `<p class="pabs">${SB.escape(s.bio)}</p>` : ""}
    <div class="pfoot">
      <div class="pmi">${s.officeLocation ? `Office: ${SB.escape(s.officeLocation)}` : ""}</div>
      <div class="plnks"><a class="plnk" href="/portfolio/${s.id}">View portfolio</a>
      <button class="plnk" type="button" data-request="${s.id}" ${canRequest ? "" : "disabled"}>Request supervision</button></div>
    </div>
  </article>`;
}

function renderAreas(areas) {
  const el = document.getElementById("area-chips");
  el.innerHTML = areas.length
    ? areas
        .map(
          (a) =>
            `<button class="chip${a.name === activeArea ? " on" : ""}" type="button" data-area="${SB.escape(a.name)}">${SB.escape(a.name)} (${a.count})</button>`
        )
        .join("")
    : `<span class="hint-lbl">None yet</span>`;
}

async function loadSupervisors() {
  const q = document.getElementById("sup-q").value.trim();
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (activeArea) params.set("area", activeArea);
  const list = document.getElementById("sup-list");
  const none = document.getElementById("sup-none");
  try {
    const data = await SB.api(`/api/supervisors?${params}`);
    supervisors = data.results;
    renderAreas(data.areas);
    document.getElementById("sup-count").innerHTML = `<strong>${data.total}</strong> supervisor${data.total === 1 ? "" : "s"}`;
    document.getElementById("sup-sub").textContent =
      [q && `Matching “${q}”`, activeArea && `Area: ${activeArea}`].filter(Boolean).join(" · ") || "All supervisors";
    list.innerHTML = supervisors.map(supervisorCard).join("");
    list.style.display = supervisors.length ? "grid" : "none";
    none.style.display = supervisors.length ? "none" : "block";
  } catch (error) {
    SB.toast(error.message);
  }
}

function openRequest(id) {
  const user = SB.getUser();
  if (!user) {
    SB.openAuth();
    return;
  }
  if (user.role !== "user") {
    SB.toast("Only student accounts can request supervision.");
    return;
  }
  requesting = supervisors.find((s) => s.id === id);
  document.getElementById("req-title").textContent = `Request supervision from ${requesting.name}`;
  document.getElementById("req-sub").textContent =
    "Pick the research area you want to work in and explain your interests. The supervisor accepts or rejects the request.";
  document.getElementById("req-area").innerHTML = requesting.researchAreas
    .map((a) => `<option value="${SB.escape(a)}"${a === activeArea ? " selected" : ""}>${SB.escape(a)}</option>`)
    .join("");
  document.getElementById("req-message").value = "";
  document.getElementById("req-count").textContent = "0 / 2000";
  document.getElementById("req-error").textContent = "";
  document.getElementById("req-overlay").classList.add("show");
  document.getElementById("req-message").focus();
}

document.getElementById("sup-form").addEventListener("submit", (event) => {
  event.preventDefault();
  loadSupervisors();
});

document.getElementById("area-chips").addEventListener("click", (event) => {
  const chip = event.target.closest("[data-area]");
  if (!chip) return;
  activeArea = activeArea === chip.dataset.area ? "" : chip.dataset.area;
  loadSupervisors();
});

document.getElementById("sup-list").addEventListener("click", (event) => {
  const btn = event.target.closest("[data-request]");
  if (btn) openRequest(btn.dataset.request);
});

document.getElementById("req-message").addEventListener("input", (event) => {
  document.getElementById("req-count").textContent = `${event.target.value.trim().length} / 2000`;
});

document.getElementById("req-cancel").addEventListener("click", () => {
  document.getElementById("req-overlay").classList.remove("show");
});

document.getElementById("req-send").addEventListener("click", async () => {
  const err = document.getElementById("req-error");
  const message = document.getElementById("req-message").value.trim();
  if (message.length < 20) {
    err.textContent = "Message must be at least 20 characters.";
    return;
  }
  const btn = document.getElementById("req-send");
  btn.disabled = true;
  try {
    await SB.api("/api/supervision-requests", {
      method: "POST",
      body: JSON.stringify({
        supervisorId: requesting.id,
        researchArea: document.getElementById("req-area").value,
        message
      })
    });
    document.getElementById("req-overlay").classList.remove("show");
    SB.toast(`Request sent to ${requesting.name}.`);
  } catch (error) {
    err.textContent = error.message;
  } finally {
    btn.disabled = false;
  }
});

// A portfolio page links here with ?q=<name> to start a request.
const initialQuery = new URLSearchParams(window.location.search).get("q");
if (initialQuery) document.getElementById("sup-q").value = initialQuery.slice(0, 100);

window.addEventListener("sb-auth-changed", loadSupervisors);
SB.refreshUser().finally(loadSupervisors);
