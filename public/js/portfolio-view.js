// Feature 4: read-only view of someone's research portfolio.
const portfolioId = document.getElementById("main").dataset.portfolioId;

function showMessage(title, desc) {
  document.getElementById("pv-body").hidden = true;
  document.getElementById("pv-msg-title").textContent = title;
  document.getElementById("pv-msg-desc").textContent = desc;
  document.getElementById("pv-msg").style.display = "block";
}

async function loadView() {
  if (!SB.getToken()) {
    showMessage("Sign in to view portfolios", "Portfolios are visible to signed-in students and supervisors.");
    SB.openAuth();
    return;
  }
  try {
    const data = await SB.api(`/api/portfolios/${encodeURIComponent(portfolioId)}`);
    const p = data.portfolio;
    document.title = `${p.name} | ScholarBridge`;
    document.getElementById("pv-crumb").textContent = p.name;

    let extra = "";
    if (data.isOwner) {
      extra = `<a class="plnk" href="/portfolio">Edit my portfolio</a>`;
    } else if (p.role === "supervisor" && SB.getUser()?.role === "user") {
      extra = `<a class="plnk" href="/supervisors?q=${encodeURIComponent(p.name)}">Request supervision</a>`;
    }

    const body = document.getElementById("pv-body");
    body.innerHTML = PF.aboutHtml(p, extra) + PF.allSectionsHtml(p, false);
    body.hidden = false;
    document.getElementById("pv-msg").style.display = "none";
  } catch (error) {
    if (error.status === 401) {
      SB.clearSession();
      showMessage("Sign in to view portfolios", "Your session ended. Sign in again.");
      SB.openAuth();
    } else if (error.status === 404 || error.status === 400) {
      showMessage("Portfolio not found", "This account does not exist or has no portfolio.");
    } else {
      SB.toast(error.message);
    }
  }
}

window.addEventListener("sb-auth-changed", loadView);
SB.refreshUser().finally(loadView);
