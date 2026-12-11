// Feature 4: shared rendering for the portfolio editor and the portfolio view page.
const PF = {
  SECTIONS: {
    publications: { title: "Publications", singular: "publication", empty: "No publications added yet." },
    projects: { title: "Projects", singular: "project", empty: "No projects added yet." },
    experience: { title: "Experience", singular: "experience", empty: "No experience added yet." }
  },

  years(e) {
    if (!e.startYear && !e.endYear) return "";
    if (e.startYear && !e.endYear) return `${e.startYear} – Present`;
    if (!e.startYear) return String(e.endYear);
    return e.startYear === e.endYear ? String(e.startYear) : `${e.startYear} – ${e.endYear}`;
  },

  link(url, text) {
    return url ? `<a href="${SB.escape(url)}" target="_blank" rel="noopener noreferrer">${SB.escape(text)}</a>` : SB.escape(text);
  },

  entryHtml(section, e, editable) {
    let title;
    let sub;
    if (section === "publications") {
      title = PF.link(e.url, e.title);
      sub = [e.authors, e.venue, e.year].filter(Boolean).map((v) => SB.escape(String(v))).join(" · ");
    } else if (section === "projects") {
      title = PF.link(e.url, e.title);
      sub = [e.role, PF.years(e)].filter(Boolean).map(SB.escape).join(" · ");
    } else {
      title = SB.escape(e.title);
      sub = [e.organization, PF.years(e)].filter(Boolean).map(SB.escape).join(" · ");
    }
    const acts = editable
      ? `<div class="pf-acts">
          <button class="plnk" type="button" data-edit="${section}" data-id="${e.id}">Edit</button>
          <button class="danger-btn" type="button" data-delete="${section}" data-id="${e.id}" style="height:28px">Delete</button>
        </div>`
      : "";
    return `<div class="pf-entry">
      <h3>${title}</h3>
      ${sub ? `<div class="pf-sub">${sub}</div>` : ""}
      ${e.description ? `<p class="pf-desc">${SB.escape(e.description)}</p>` : ""}
      ${acts}
    </div>`;
  },

  sectionHtml(section, entries, editable) {
    const info = PF.SECTIONS[section];
    const add = editable
      ? `<button class="plnk" type="button" data-add="${section}">+ Add ${info.singular}</button>`
      : "";
    const body = entries.length
      ? entries.map((e) => PF.entryHtml(section, e, editable)).join("")
      : `<div class="pf-empty">${info.empty}</div>`;
    return `<section class="form-card" id="sec-${section}">
      <div class="pf-sec-hdr"><h2>${info.title} <span class="cnt">${entries.length}</span></h2>${add}</div>
      ${body}
    </section>`;
  },

  tags(list, cls) {
    return list.length
      ? `<div class="pf-tags">${list.map((t) => `<span class="bdg ${cls}">${SB.escape(t)}</span>`).join("")}</div>`
      : `<div class="pf-empty">None listed yet.</div>`;
  },

  // Header card: name, role, headline, bio, interests, skills.
  aboutHtml(p, extra = "") {
    const role = p.role === "supervisor" ? "Supervisor" : "Student";
    const sup = p.supervisor;
    const meta = sup ? [sup.designation, sup.department].filter(Boolean).map(SB.escape).join(" · ") : "";
    return `<section class="form-card">
      <div class="pf-head">
        <div>
          <div class="badges"><span class="bdg ${p.role === "supervisor" ? "bdg-yr" : "bdg-tp"}">${role}</span>
          ${sup ? `<span class="bdg ${sup.acceptingStudents ? "bdg-ok" : "bdg-off"}">${sup.acceptingStudents ? "Accepting students" : "Not taking students"}</span>` : ""}</div>
          <div class="pf-name">${SB.escape(p.name)}</div>
          ${p.headline ? `<div class="pf-headline">${SB.escape(p.headline)}</div>` : ""}
          ${meta ? `<div class="sup-meta">${meta}${sup.officeLocation ? ` · Office ${SB.escape(sup.officeLocation)}` : ""}</div>` : ""}
        </div>
        ${extra}
      </div>
      ${p.bio ? `<p class="pf-bio">${SB.escape(p.bio)}</p>` : ""}
      <div class="pf-label">Research interests</div>
      ${PF.tags(p.researchInterests, "bdg-tp")}
      <div class="pf-label">Skills</div>
      ${PF.tags(p.skills, "bdg-ct")}
    </section>`;
  },

  allSectionsHtml(p, editable) {
    return Object.keys(PF.SECTIONS)
      .map((s) => PF.sectionHtml(s, p[s], editable))
      .join("");
  }
};
