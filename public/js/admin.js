const ROLES = ["user", "supervisor", "admin"];
const ROLE_LABELS = { user: "Student", supervisor: "Supervisor", admin: "Admin" };

async function loadAccounts() {
  if (!SB.getToken()) {
    SB.openAuth();
    return;
  }
  const me = await SB.refreshUser();
  const table = document.getElementById("admin-table");
  const notAdmin = document.getElementById("not-admin");
  if (!me || me.role !== "admin") {
    notAdmin.style.display = "block";
    table.hidden = true;
    return;
  }
  try {
    const data = await SB.api("/api/admin/users");
    document.getElementById("admin-rows").innerHTML = data.users
      .map((u) => {
        const self = String(u.id) === String(me.id);
        const options = ROLES.map((r) => `<option value="${r}"${r === u.role ? " selected" : ""}>${ROLE_LABELS[r]}</option>`).join("");
        return `<tr>
          <td>${SB.escape(u.name)}${self ? " (you)" : ""}</td>
          <td>${SB.escape(u.email)}</td>
          <td>${new Date(u.createdAt).toLocaleDateString()}</td>
          <td><select class="move-sel" data-user="${u.id}" data-was="${u.role}" ${self ? "disabled" : ""} aria-label="Role for ${SB.escape(u.name)}">${options}</select></td>
        </tr>`;
      })
      .join("");
    notAdmin.style.display = "none";
    table.hidden = false;
  } catch (error) {
    SB.toast(error.message);
  }
}

document.getElementById("admin-rows").addEventListener("change", async (event) => {
  const sel = event.target.closest("[data-user]");
  if (!sel) return;
  const ok = await SB.confirm(`Change this account to ${ROLE_LABELS[sel.value]}?`);
  if (!ok) {
    sel.value = sel.dataset.was;
    return;
  }
  try {
    await SB.api(`/api/admin/users/${sel.dataset.user}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role: sel.value })
    });
    sel.dataset.was = sel.value;
    SB.toast("Role updated.");
  } catch (error) {
    sel.value = sel.dataset.was;
    SB.toast(error.message);
  }
});

window.addEventListener("sb-auth-changed", loadAccounts);
loadAccounts();
