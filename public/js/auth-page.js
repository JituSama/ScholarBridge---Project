const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function nextUrl(user) {
  const next = new URLSearchParams(window.location.search).get("next");
  if (SB_NEXT_PAGES.includes(next)) {
    return next;
  }
  return SB.homeFor(user || SB.getUser());
}

function showError(message) {
  const el = document.getElementById("auth-error");
  if (el) {
    el.textContent = message || "";
  }
}

function setLoading(form, loading) {
  const button = form.querySelector("[type=submit]");
  const status = document.getElementById("auth-status");
  button.disabled = loading;
  form.querySelectorAll("input, button").forEach((control) => {
    if (control !== button && control.type !== "button") {
      control.disabled = loading;
    }
  });
  button.textContent = loading ? "Please wait..." : button.dataset.label;
  if (status) {
    status.hidden = !loading;
  }
}

function bindPasswordToggle() {
  const toggle = document.getElementById("toggle-password");
  const input = document.getElementById("password");
  if (!toggle || !input) {
    return;
  }
  toggle.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    toggle.textContent = show ? "Hide" : "Show";
    toggle.setAttribute("aria-pressed", String(show));
  });
}

function preserveNextLinks() {
  const next = new URLSearchParams(window.location.search).get("next");
  const suffix = next ? `?next=${encodeURIComponent(next)}` : "";
  document.querySelectorAll("[data-auth-link]").forEach((link) => {
    link.href = `${link.dataset.authLink}${suffix}`;
  });
}

// Feature 11: "Continue with Google" keeps the chosen role and the page to return to.
function googleHref() {
  const btn = document.getElementById("google-btn");
  if (!btn) return;
  const params = new URLSearchParams({ intent: btn.dataset.intent });
  const next = new URLSearchParams(window.location.search).get("next");
  if (next) params.set("next", next);
  const role = document.querySelector('input[name="role"]:checked');
  if (role) params.set("role", role.value);
  btn.href = `/auth/google?${params}`;
}

function showGoogleMessages() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("google_error")) {
    showError(params.get("google_error"));
  }
  const note = document.getElementById("google-note");
  if (note && params.get("google") === "noaccount") {
    note.textContent = `There is no ScholarBridge account for ${params.get("email") || "that Google account"} yet. Choose Student or Supervisor, then click "Sign up with Google".`;
    note.hidden = false;
  }
}

bindPasswordToggle();
preserveNextLinks();
googleHref();
showGoogleMessages();
document.querySelectorAll('input[name="role"]').forEach((input) => input.addEventListener("change", googleHref));

const continueLink = document.getElementById("continue-link");
if (continueLink) {
  continueLink.href = nextUrl();
}

document.getElementById("sign-out")?.addEventListener("click", () => {
  SB.clearSession();
  document.getElementById("already-in").hidden = true;
  SB.toast("Signed out.");
});

if (SB.getToken() && document.getElementById("already-in")) {
  document.getElementById("already-in").hidden = false;
}

document.getElementById("login-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  if (!email || !password) {
    showError("Email and password are required.");
    return;
  }
  if (!EMAIL_PATTERN.test(email)) {
    showError("Enter a valid email address.");
    return;
  }
  showError("");
  setLoading(form, true);
  try {
    const data = await SB.api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password })
    });
    SB.setSession(data.token, data.user);
    window.location.assign(nextUrl(data.user));
  } catch (error) {
    setLoading(form, false);
    showError(error.message || "Invalid email or password.");
  }
});

document.getElementById("register-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const name = document.getElementById("name").value.trim();
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  const confirm = document.getElementById("confirm").value;
  const role = form.querySelector('input[name="role"]:checked')?.value || "user";
  if (!name || !email || !password || !confirm) {
    showError("Name, email, and password are required.");
    return;
  }
  if (name.length < 2) {
    showError("Name must be at least 2 characters.");
    return;
  }
  if (!EMAIL_PATTERN.test(email)) {
    showError("Enter a valid email address.");
    return;
  }
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    showError("Password must be 8 to 128 characters and include a letter and a number.");
    return;
  }
  if (password !== confirm) {
    showError("Passwords do not match.");
    return;
  }
  showError("");
  setLoading(form, true);
  try {
    const data = await SB.api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password, role })
    });
    SB.setSession(data.token, data.user);
    // New supervisors fill in their profile first so students can find them.
    window.location.assign(role === "supervisor" ? "/supervisor-profile" : nextUrl());
  } catch (error) {
    setLoading(form, false);
    showError(error.message || "Could not create the account.");
  }
});
