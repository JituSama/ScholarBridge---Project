require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const SavedPaper = require("../models/SavedPaper");
const Collection = require("../models/Collection");

const base = `http://127.0.0.1:${process.env.PORT || 3000}`;
const results = [];

function record(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail: detail || "" });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function request(path, { method = "GET", token, body } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (_error) {
      data = { raw: text.slice(0, 80) };
    }
  }
  return { status: response.status, data };
}

function errorText(data) {
  return data && data.error ? data.error : "";
}

async function main() {
  const userEmail = process.env.SEED_USER_EMAIL;
  const userPassword = process.env.SEED_USER_PASSWORD;
  const adminEmail = process.env.SEED_ADMIN_EMAIL;
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!userEmail || !userPassword || !adminEmail || !adminPassword) {
    throw new Error("Seed account variables are missing from .env.");
  }

  const page = await fetch(`${base}/login`);
  record("login page", page.status === 200 && (await page.text()).includes("Sign in"), `status ${page.status}`);

  const emptyLogin = await request("/api/auth/login", { method: "POST", body: { email: "", password: "" } });
  record("empty login rejected", emptyLogin.status === 400, errorText(emptyLogin.data));

  const unknown = await request("/api/auth/login", {
    method: "POST",
    body: { email: "missing.person@scholarbridge.local", password: "Validpass1" }
  });
  record("unknown email rejected", unknown.status === 401, errorText(unknown.data));

  const userLogin = await request("/api/auth/login", {
    method: "POST",
    body: { email: userEmail, password: userPassword }
  });
  const userOk = userLogin.status === 200
    && userLogin.data.success === true
    && userLogin.data.message === "Login successful"
    && typeof userLogin.data.token === "string"
    && userLogin.data.user
    && userLogin.data.user.role === "user"
    && !userLogin.data.user.passwordHash;
  record("user login", userOk, userOk ? "role user" : `status ${userLogin.status} ${errorText(userLogin.data)}`);
  const userToken = userLogin.data.token;

  const badPassword = await request("/api/auth/login", {
    method: "POST",
    body: { email: userEmail, password: "wrong-password-1" }
  });
  record("wrong password rejected", badPassword.status === 401, errorText(badPassword.data));

  const adminLogin = await request("/api/auth/login", {
    method: "POST",
    body: { email: adminEmail, password: adminPassword }
  });
  const adminOk = adminLogin.status === 200 && adminLogin.data.user && adminLogin.data.user.role === "admin";
  record("admin login", adminOk, adminOk ? "role admin" : `status ${adminLogin.status} ${errorText(adminLogin.data)}`);
  const adminToken = adminLogin.data.token;

  const forged = await request("/api/admin/users", { token: userToken });
  record("user cannot call admin API", forged.status === 403, errorText(forged.data));

  const adminList = await request("/api/admin/users", { token: adminToken });
  const roles = new Set((adminList.data.users || []).map((user) => user.role));
  record(
    "admin can list accounts",
    adminList.status === 200 && roles.has("admin") && roles.has("user"),
    `status ${adminList.status}`
  );

  const me = await request("/api/auth/me", { token: userToken });
  record("current user", me.status === 200 && me.data.user && me.data.user.role === "user" && !me.data.user.passwordHash);

  const expired = await request("/api/library/papers", { token: "not-a-token" });
  record("invalid token rejected", expired.status === 401, errorText(expired.data));

  const emptySearch = await request("/api/papers/search?q=");
  record("empty search rejected", emptySearch.status === 400, errorText(emptySearch.data));

  const badPage = await request("/api/papers/search?q=learning&page=nope");
  record("invalid page rejected", badPage.status === 400, errorText(badPage.data));

  const search = await request(`/api/papers/search?q=${encodeURIComponent("machine learning")}&perPage=3&page=1`, {
    token: userToken
  });
  const first = search.data.results && search.data.results[0];
  record(
    "paper search",
    search.status === 200 && first && first.openAlexId && first.title && Array.isArray(first.authors),
    first ? `results ${search.data.results.length}, year ${first.year || "n/a"}` : `status ${search.status} ${errorText(search.data)}`
  );

  const page2 = await request(`/api/papers/search?q=${encodeURIComponent("machine learning")}&perPage=3&page=2`);
  record(
    "search pagination",
    page2.status === 200 && page2.data.meta && page2.data.meta.page === 2,
    `status ${page2.status}`
  );

  const none = await request("/api/papers/search?q=zzzzqqqscholarbridgenomatch999991234&perPage=1");
  record(
    "search with no matches",
    none.status === 200 && none.data.meta && none.data.meta.count === 0 && Array.isArray(none.data.results) && none.data.results.length === 0,
    none.data.meta ? `count ${none.data.meta.count}` : `status ${none.status}`
  );

  if (!first || !userToken) {
    throw new Error("Stopping library checks because login or search did not return usable data.");
  }

  const saved = await request("/api/library/papers", {
    method: "POST",
    token: userToken,
    body: first
  });
  record("save paper", saved.status === 201 && saved.data.id && saved.data.openAlexId === first.openAlexId, `status ${saved.status} ${errorText(saved.data)}`);
  const savedId = saved.data.id;

  const duplicate = await request("/api/library/papers", {
    method: "POST",
    token: userToken,
    body: { openAlexId: first.openAlexId, title: first.title }
  });
  record("duplicate save rejected", duplicate.status === 409, errorText(duplicate.data));

  const one = await request(`/api/library/papers/${savedId}`, { token: userToken });
  record("get saved paper", one.status === 200 && one.data.id === savedId);

  const hidden = await request(`/api/library/papers/${savedId}`, { token: adminToken });
  record("admin cannot read another user's paper", hidden.status === 404, errorText(hidden.data));

  const hiddenDelete = await request(`/api/library/papers/${savedId}`, { method: "DELETE", token: adminToken });
  record("admin cannot delete another user's paper", hiddenDelete.status === 404, errorText(hiddenDelete.data));

  const collections = await request("/api/library/collections", { token: userToken });
  const defaultCollection = (collections.data.collections || []).find((item) => item.isDefault);
  record("list collections", collections.status === 200 && Boolean(defaultCollection), `status ${collections.status}`);

  const blockedDefault = defaultCollection
    ? await request(`/api/library/collections/${defaultCollection.id}`, { method: "DELETE", token: userToken })
    : { status: 0, data: { error: "No default collection." } };
  record("default collection cannot be deleted", blockedDefault.status === 400, errorText(blockedDefault.data));

  const created = await request("/api/library/collections", {
    method: "POST",
    token: userToken,
    body: { name: "Phase 2 Methods" }
  });
  record("create collection", created.status === 201 && created.data.name === "Phase 2 Methods", `status ${created.status} ${errorText(created.data)}`);
  const collectionId = created.data.id;

  const duplicateName = await request("/api/library/collections", {
    method: "POST",
    token: userToken,
    body: { name: "Phase 2 Methods" }
  });
  record("duplicate collection rejected", duplicateName.status === 409, errorText(duplicateName.data));

  const moved = await request(`/api/library/papers/${savedId}/collection`, {
    method: "PATCH",
    token: userToken,
    body: { collectionId }
  });
  record("move paper", moved.status === 200 && moved.data.collectionId === collectionId, `status ${moved.status} ${errorText(moved.data)}`);

  const foreignMove = await request(`/api/library/papers/${savedId}/collection`, {
    method: "PATCH",
    token: adminToken,
    body: { collectionId }
  });
  record("admin cannot move another user's paper", foreignMove.status === 404, errorText(foreignMove.data));

  const fetchedCollection = await request(`/api/library/collections/${collectionId}`, { token: userToken });
  const containsPaper = (fetchedCollection.data.papers || []).some((item) => item.id === savedId);
  record("get collection", fetchedCollection.status === 200 && containsPaper, `status ${fetchedCollection.status}`);

  const adminCollection = await request(`/api/library/collections/${collectionId}`, { token: adminToken });
  record("admin cannot read another user's collection", adminCollection.status === 404, errorText(adminCollection.data));

  const renamed = await request(`/api/library/collections/${collectionId}`, {
    method: "PATCH",
    token: userToken,
    body: { name: "Phase 2 Reading" }
  });
  record("rename collection", renamed.status === 200 && renamed.data.name === "Phase 2 Reading", `status ${renamed.status} ${errorText(renamed.data)}`);

  const removedCollection = await request(`/api/library/collections/${collectionId}`, {
    method: "DELETE",
    token: userToken
  });
  record("delete collection", removedCollection.status === 200, `status ${removedCollection.status} ${errorText(removedCollection.data)}`);

  const afterDelete = await request(`/api/library/papers/${savedId}`, { token: userToken });
  record(
    "paper remains after collection delete",
    afterDelete.status === 200 && defaultCollection && afterDelete.data.collectionId === defaultCollection.id,
    `status ${afterDelete.status}`
  );

  const removedPaper = await request(`/api/library/papers/${savedId}`, { method: "DELETE", token: userToken });
  record("remove saved paper", removedPaper.status === 200, `status ${removedPaper.status} ${errorText(removedPaper.data)}`);

  const gone = await request(`/api/library/papers/${savedId}`, { token: userToken });
  record("removed paper is gone", gone.status === 404, errorText(gone.data));

  const roleEmail = `rolecheck.${Date.now()}@scholarbridge.local`;
  const registered = await request("/api/auth/register", {
    method: "POST",
    body: { name: "Role Check", email: roleEmail, password: "Rolecheck1", role: "admin" }
  });
  record(
    "registration cannot self-assign admin",
    registered.status === 201 && registered.data.user && registered.data.user.role === "user",
    `status ${registered.status} role ${registered.data.user && registered.data.user.role}`
  );

  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  const storedUser = await User.findOne({ email: userEmail.toLowerCase() }).select("+passwordHash");
  const hashOk = Boolean(storedUser)
    && storedUser.role === "user"
    && typeof storedUser.passwordHash === "string"
    && storedUser.passwordHash.startsWith("$2")
    && storedUser.passwordHash !== userPassword
    && await bcrypt.compare(userPassword, storedUser.passwordHash);
  record("user password is hashed", hashOk);

  const storedAdmin = await User.findOne({ email: adminEmail.toLowerCase() }).select("+passwordHash");
  record(
    "admin password is hashed",
    Boolean(storedAdmin)
      && storedAdmin.role === "admin"
      && storedAdmin.passwordHash.startsWith("$2")
      && storedAdmin.passwordHash !== adminPassword
  );

  const roleUser = await User.findOne({ email: roleEmail.toLowerCase() });
  if (roleUser) {
    await SavedPaper.deleteMany({ user: roleUser._id });
    await Collection.deleteMany({ user: roleUser._id });
    await User.deleteOne({ _id: roleUser._id });
  }
  if (storedUser) {
    await SavedPaper.deleteMany({ user: storedUser._id });
    await Collection.deleteMany({ user: storedUser._id, isDefault: false });
  }
  await mongoose.disconnect();

  const failed = results.filter((item) => !item.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length) {
    process.exitCode = 1;
  }
}

main().catch(async (error) => {
  console.error(String(error.message || error).replace(/mongodb(?:\+srv)?:\/\/\S+/gi, "[redacted-uri]"));
  await mongoose.disconnect().catch(() => {});
  process.exitCode = 1;
});
