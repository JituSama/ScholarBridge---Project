function fill(profile) {
  document.getElementById("p-designation").value = profile.designation;
  document.getElementById("p-department").value = profile.department;
  document.getElementById("p-areas").value = profile.researchAreas.join(", ");
  document.getElementById("p-bio").value = profile.bio;
  document.getElementById("p-office").value = profile.officeLocation;
  document.getElementById("p-max").value = profile.maxStudents;
  document.getElementById("p-accepting").checked = profile.acceptingStudents;
}

function readForm() {
  return {
    designation: document.getElementById("p-designation").value,
    department: document.getElementById("p-department").value,
    researchAreas: document.getElementById("p-areas").value,
    bio: document.getElementById("p-bio").value,
    officeLocation: document.getElementById("p-office").value,
    maxStudents: Number(document.getElementById("p-max").value),
    acceptingStudents: document.getElementById("p-accepting").checked
  };
}

async function loadProfile() {
  if (!SB.getToken()) {
    SB.openAuth();
    return;
  }
  const user = await SB.refreshUser();
  if (!user || user.role !== "supervisor") {
    document.getElementById("not-sup").style.display = "block";
    document.getElementById("profile-form").hidden = true;
    return;
  }
  try {
    const data = await SB.api("/api/supervisors/me/profile");
    fill(data.profile);
    document.getElementById("not-sup").style.display = "none";
    document.getElementById("profile-form").hidden = false;
  } catch (error) {
    SB.toast(error.message);
  }
}

document.getElementById("profile-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const err = document.getElementById("profile-error");
  const btn = document.getElementById("profile-save");
  err.textContent = "";
  btn.disabled = true;
  try {
    const data = await SB.api("/api/supervisors/me/profile", { method: "PUT", body: JSON.stringify(readForm()) });
    fill(data.profile);
    SB.toast("Profile saved.");
  } catch (error) {
    err.textContent = error.message;
  } finally {
    btn.disabled = false;
  }
});

window.addEventListener("sb-auth-changed", loadProfile);
loadProfile();
