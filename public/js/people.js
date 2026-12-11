// Feature 4: browse research portfolios of students and supervisors.
let activeRole = "";

function personCard(p) {
  const interests = p.researchInterests.map((t) => `<span class="bdg bdg-tp">${SB.escape(t)}</span>`).join("");
  const skills = p.skills.map((t) => `<span class="bdg bdg-ct">${SB.escape(t)}</span>`).join("");
  const c = p.counts;
  const counts = [
    `${c.publications} publication${c.publications === 1 ? "" : "s"}`,
    `${c.projects} project${c.projects === 1 ? "" : "s"}`,
    `${c.experience} experience`
  ].join(" · ");
  return `<article class="pc sup-card">
    <div class="pc-top"><div class="badges"><span class="bdg ${p.role === "supervisor" ? "bdg-yr" : "bdg-tp"}">${p.role === "supervisor" ? "Supervisor" : "Student"}</span></div></div>
    <h2 class="ptitle"><a href="/portfolio/${p.id}">${SB.escape(p.name)}</a></h2>
    ${p.headline || p.department ? `<div class="sup-meta">${SB.escape(p.headline || p.department)}</div>` : ""}
    ${interests ? `<div class="badges">${interests}</div>` : ""}
    ${skills ? `<div class="badges">${skills}</div>` : ""}
    <div class="pfoot"><div class="pmi">${counts}</div><a class="plnk" href="/portfolio/${p.id}">View portfolio</a></div>
  </article>`;
}

async function loadPeople() {
  const list = document.getElementById("ppl-list");
  const none = document.getElementById("ppl-none");
  if (!SB.getToken()) {
    list.style.display = "none";
    document.getElementById("ppl-none-title").textContent = "Sign in to browse portfolios";
    document.getElementById("ppl-none-desc").textContent = "Portfolios are visible to signed-in students and supervisors.";
    none.style.display = "block";
    SB.openAuth();
    return;
  }
  const q = document.getElementById("ppl-q").value.trim();
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (activeRole) params.set("role", activeRole);
  try {
    const data = await SB.api(`/api/portfolios?${params}`);
    document.querySelectorAll("#role-chips [data-role]").forEach((chip) => {
      chip.classList.toggle("on", chip.dataset.role === activeRole);
    });
    document.getElementById("ppl-count").innerHTML = `<strong>${data.total}</strong> ${data.total === 1 ? "person" : "people"}`;
    document.getElementById("ppl-sub").textContent =
      [q && `Matching “${q}”`, activeRole && (activeRole === "student" ? "Students" : "Supervisors")].filter(Boolean).join(" · ") ||
      "Everyone";
    list.innerHTML = data.results.map(personCard).join("");
    list.style.display = data.results.length ? "grid" : "none";
    document.getElementById("ppl-none-title").textContent = "No portfolios found";
    document.getElementById("ppl-none-desc").textContent = "Try another name, research interest, or skill.";
    none.style.display = data.results.length ? "none" : "block";
  } catch (error) {
    if (error.status === 401) {
      SB.clearSession();
      return loadPeople();
    }
    SB.toast(error.message);
  }
}

document.getElementById("ppl-form").addEventListener("submit", (event) => {
  event.preventDefault();
  loadPeople();
});

document.getElementById("role-chips").addEventListener("click", (event) => {
  const chip = event.target.closest("[data-role]");
  if (!chip) return;
  activeRole = chip.dataset.role;
  loadPeople();
});

window.addEventListener("sb-auth-changed", loadPeople);
loadPeople();
