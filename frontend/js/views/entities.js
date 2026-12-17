import { api } from "../api.js";
import { el, badge, renderTable, renderPager, emptyState, openModal, confirmDialog, toast, icon } from "../ui.js";

function formModal(title, fields, initial = {}, onSave) {
  const inputs = {};
  const body = el("div", { class: "form-grid" }, fields.map((f) => {
    let ctrl;
    if (f.type === "select") {
      ctrl = el("select", { class: "input" }, f.options.map((o) => {
        const val = typeof o === "object" ? o.value : o;
        const lbl = typeof o === "object" ? o.label : o;
        return el("option", { value: val, selected: String(initial[f.name] ?? "") === String(val) }, lbl);
      }));
    } else if (f.type === "textarea") {
      ctrl = el("textarea", { class: "input", value: initial[f.name] ?? "" });
    } else {
      ctrl = el("input", {
        class: "input",
        type: f.type || "text",
        value: initial[f.name] ?? "",
        placeholder: f.placeholder || "",
        required: !!f.required,
        step: f.step,
        min: f.min,
        max: f.max
      });
    }
    inputs[f.name] = ctrl;
    return el("label", { class: `field ${f.full ? "full" : ""}` }, f.label, ctrl);
  }));

  openModal({
    title,
    body,
    footer: (close) => [
      el("button", { class: "btn", type: "button", onclick: close }, "Cancel"),
      el("button", {
        class: "btn primary",
        type: "button",
        onclick: async () => {
          const payload = {};
          for (const f of fields) {
            const raw = inputs[f.name].value;
            if (raw === "" && !f.required) continue;
            if (f.required && !String(raw).trim()) {
              toast(`${f.label} is required`, "error");
              return;
            }
            payload[f.name] = f.type === "number" ? Number(raw) : raw.trim();
          }
          try {
            await onSave(payload);
            close();
          } catch (err) {
            toast(err.message, "error");
          }
        }
      }, "Save")
    ]
  });
}

function buildQuery(params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== "") sp.set(k, String(v).trim());
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export async function renderStudents(container) {
  let page = 1;
  const searchIn = el("input", { class: "input", placeholder: "Search students...", style: { maxWidth: "240px" } });
  const host = el("div");

  async function load() {
    const res = await api.get(`/students${buildQuery({ search: searchIn.value, page, limit: 20 })}`);
    host.innerHTML = "";
    host.append(
      renderTable([
        { label: "Name", render: (r) => el("div", {}, el("strong", {}, r.name), el("div", { class: "small muted" }, r.email)) },
        { label: "Department", key: "department" },
        { label: "Semester", key: "semester" },
        { label: "CGPA", render: (r) => r.cgpa != null ? Number(r.cgpa).toFixed(2) : "—" },
        { label: "Phone", key: "phone" },
        {
          label: "Actions",
          class: "actions",
          render: (r) => [
            el("button", {
              class: "btn sm",
              onclick: () => formModal("Edit Student", [
                { name: "name", label: "Name", required: true },
                { name: "email", label: "Email", type: "email", required: true },
                { name: "department", label: "Department" },
                { name: "semester", label: "Semester", type: "number", min: 1, max: 12 },
                { name: "cgpa", label: "CGPA", type: "number", step: "0.01", min: 0, max: 10 },
                { name: "phone", label: "Phone" }
              ], r, async (p) => { await api.put(`/students/${r.student_id}`, p); toast("Student updated", "success"); load(); })
            }, "Edit"),
            el("button", {
              class: "btn sm danger",
              onclick: () => confirmDialog({
                title: `Delete Student — ${r.name}`,
                message: `Deleting ${r.name} will permanently remove their student profile and linked login account. This cannot be undone.`,
                confirmLabel: "Delete Student",
                onConfirm: async () => { await api.del(`/students/${r.student_id}`); toast("Student removed", "success"); load(); }
              })
            }, "Delete")
          ]
        }
      ], res.data || []),
      renderPager({ page: res.page || page, limit: res.limit || 20, total: res.total || 0, onPage: (p) => { page = p; load(); } })
    );
  }

  searchIn.addEventListener("input", () => { page = 1; load(); });
  container.innerHTML = "";
  container.append(el("div", { class: "page-header" },
    el("div", {}, el("h2", {}, "Students"), el("p", {}, "Manage campus placement candidates and academic eligibility.")),
    el("div", { class: "row" },
      searchIn,
      el("button", {
        class: "btn primary",
        onclick: () => formModal("Add Student (Creates Profile + Login)", [
          { name: "name", label: "Full Name", required: true },
          { name: "email", label: "Email", type: "email", required: true },
          { name: "username", label: "Username (optional)" },
          { name: "password", label: "Initial Password (8+ chars, letter+digit)", type: "password", required: true },
          { name: "department", label: "Department" },
          { name: "semester", label: "Semester", type: "number", min: 1, max: 12 },
          { name: "cgpa", label: "CGPA", type: "number", step: "0.01", min: 0, max: 10 },
          { name: "phone", label: "Phone" }
        ], {}, async (p) => { await api.post("/students", p); toast("Student & login created", "success"); load(); })
      }, icon("plus", 16), "Add Student")
    )
  ), host);
  await load();
}

export async function renderCompanies(container) {
  let page = 1;
  const searchIn = el("input", { class: "input", placeholder: "Search companies...", style: { maxWidth: "220px" } });
  const statusSel = el("select", { class: "input", style: { width: "150px" }, onchange: () => { page = 1; load(); } },
    el("option", { value: "" }, "All Statuses"),
    el("option", { value: "Active" }, "Active"),
    el("option", { value: "Inactive" }, "Inactive")
  );
  const host = el("div");

  async function load() {
    const res = await api.get(`/companies${buildQuery({ search: searchIn.value, status: statusSel.value, page, limit: 20 })}`);
    host.innerHTML = "";
    host.append(
      renderTable([
        { label: "Company", render: (r) => el("div", {}, el("strong", {}, r.company_name), el("div", { class: "small muted" }, r.email || "—")) },
        { label: "Location", key: "address" },
        { label: "Phone", key: "phone" },
        { label: "Status", render: (r) => badge(r.status) },
        {
          label: "Actions",
          class: "actions",
          render: (r) => [
            el("button", {
              class: "btn sm",
              onclick: () => formModal("Edit Company", [
                { name: "company_name", label: "Company Name", required: true },
                { name: "email", label: "Email", type: "email" },
                { name: "phone", label: "Phone" },
                { name: "address", label: "Address" },
                { name: "status", label: "Status", type: "select", options: ["Active", "Inactive"] }
              ], r, async (p) => { await api.put(`/companies/${r.company_id}`, p); toast("Company updated", "success"); load(); })
            }, "Edit"),
            el("button", {
              class: "btn sm",
              onclick: async () => {
                const next = r.status === "Active" ? "Inactive" : "Active";
                await api.put(`/companies/${r.company_id}`, { status: next });
                toast(`Company set to ${next}`, "success");
                load();
              }
            }, r.status === "Active" ? "Deactivate" : "Approve"),
            el("button", {
              class: "btn sm danger",
              onclick: () => confirmDialog({
                title: `Delete Company — ${r.company_name}`,
                message: `Are you sure you want to delete ${r.company_name}? Deletion will be blocked if jobs still exist for this company.`,
                confirmLabel: "Delete Company",
                onConfirm: async () => { await api.del(`/companies/${r.company_id}`); toast("Company deleted", "success"); load(); }
              })
            }, "Delete")
          ]
        }
      ], res.data || []),
      renderPager({ page: res.page || page, limit: res.limit || 20, total: res.total || 0, onPage: (p) => { page = p; load(); } })
    );
  }
  searchIn.addEventListener("input", () => { page = 1; load(); });
  container.innerHTML = "";
  container.append(el("div", { class: "page-header" },
    el("div", {}, el("h2", {}, "Companies"), el("p", {}, "Approve and manage campus recruiting partners.")),
    el("div", { class: "row" },
      searchIn,
      statusSel,
      el("button", {
        class: "btn primary",
        onclick: () => formModal("Add Company", [
          { name: "company_name", label: "Company Name", required: true },
          { name: "email", label: "Email", type: "email" },
          { name: "phone", label: "Phone" },
          { name: "address", label: "Address" },
          { name: "status", label: "Status", type: "select", options: ["Active", "Inactive"] }
        ], { status: "Active" }, async (p) => { await api.post("/companies", p); toast("Company added", "success"); load(); })
      }, icon("plus", 16), "Add Company")
    )
  ), host);
  await load();
}

export async function renderJobs(container, user) {
  const isStaff = user.role === "Admin" || user.role === "PlacementOfficer";
  const isRecruiter = user.role === "Recruiter";
  const isStudent = user.role === "Student";
  let page = 1;
  const searchIn = el("input", { class: "input", placeholder: "Search jobs or companies...", style: { maxWidth: "240px" } });
  const statusSel = !isStudent
    ? el("select", { class: "input", style: { width: "140px" }, onchange: () => { page = 1; load(); } },
        el("option", { value: "" }, "All Statuses"),
        el("option", { value: "Open" }, "Open"),
        el("option", { value: "Closed" }, "Closed"))
    : null;
  const host = el("div");

  function openApplicantsModal(job) {
    const appHost = el("div", { class: "muted" }, "Loading applicants...");
    openModal({
      title: `Applicants — ${job.job_title} (${job.company_name || ""})`,
      body: appHost
    });
    async function loadApps() {
      const res = await api.get(`/jobs/${job.job_id}/applicants?limit=50`);
      const rows = res.data || [];
      appHost.innerHTML = "";
      appHost.appendChild(renderTable([
        { label: "Student", render: (a) => el("div", {}, el("strong", {}, a.student_name), el("div", { class: "small muted" }, `${a.department || ""} · CGPA ${a.cgpa ?? "—"}`)) },
        { label: "Applied", render: (a) => String(a.application_date || "").slice(0, 10) },
        { label: "Status", render: (a) => badge(a.status) },
        {
          label: "Actions",
          class: "actions",
          render: (a) => {
            const btns = [];
            if (a.status === "Applied") {
              btns.push(el("button", { class: "btn sm success", onclick: async () => { await api.patch(`/applications/${a.application_id}/status`, { status: "Shortlisted" }); toast("Shortlisted", "success"); loadApps(); } }, "Shortlist"));
              btns.push(el("button", { class: "btn sm danger", onclick: async () => { await api.patch(`/applications/${a.application_id}/status`, { status: "Rejected" }); toast("Rejected", "info"); loadApps(); } }, "Reject"));
            }
            if (["Shortlisted", "Interview Scheduled"].includes(a.status)) {
              btns.push(el("button", { class: "btn sm primary", onclick: async () => { await api.patch(`/applications/${a.application_id}/status`, { status: "Selected" }); toast("Selected!", "success"); loadApps(); } }, "Select"));
            }
            return btns.length ? btns : "—";
          }
        }
      ], rows, "No applicants for this job yet."));
    }
    loadApps().catch((err) => { appHost.textContent = err.message; });
  }

  async function load() {
    const res = await api.get(`/jobs${buildQuery({ search: searchIn.value, status: statusSel ? statusSel.value : "", page, limit: 20 })}`);
    const jobs = res.data || [];
    host.innerHTML = "";
    if (!jobs.length) {
      host.appendChild(emptyState("No jobs available", "No matching placement drives found.", "briefcase"));
      return;
    }
    host.append(
      el("div", { class: "grid grid-cards" }, jobs.map((j) =>
        el("div", { class: "card", style: { display: "flex", flexDirection: "column", gap: "10px" } },
          el("div", { class: "row", style: { justifyContent: "space-between" } },
            el("strong", { style: { fontSize: "16px" } }, j.job_title),
            badge(j.status)
          ),
          el("div", { class: "small muted" }, `${j.company_name || "Company #" + j.company_id} · Min CGPA: ${j.minimum_cgpa ?? "Any"} · Deadline: ${j.application_deadline ? String(j.application_deadline).slice(0, 10) : "Open"}`),
          el("p", { class: "muted small" }, j.description || j.eligibility_criteria || "No description provided."),
          el("div", { class: "row", style: { marginTop: "auto", paddingTop: "8px" } },
            isStudent && j.status === "Open" ? (
              j.applied
                ? badge("Applied")
                : el("button", {
                    class: "btn sm primary",
                    onclick: async () => {
                      try {
                        await api.post("/applications", { job_id: j.job_id });
                        toast(`Applied to ${j.job_title}!`, "success");
                        load();
                      } catch (err) { toast(err.message, "error"); }
                    }
                  }, "Apply Now")
            ) : null,
            (isStaff || isRecruiter) ? [
              el("button", {
                class: "btn sm",
                onclick: () => openApplicantsModal(j)
              }, `Applicants (${j.applicant_count ?? 0})`),
              el("button", {
                class: "btn sm",
                onclick: () => formModal("Edit Job", [
                  { name: "job_title", label: "Job Title", required: true },
                  { name: "minimum_cgpa", label: "Minimum CGPA", type: "number", step: "0.01", min: 0, max: 10 },
                  { name: "application_deadline", label: "Deadline", type: "date" },
                  { name: "status", label: "Status", type: "select", options: ["Open", "Closed"] },
                  { name: "eligibility_criteria", label: "Eligibility Criteria", full: true },
                  { name: "description", label: "Description", type: "textarea", full: true }
                ], { ...j, application_deadline: j.application_deadline ? String(j.application_deadline).slice(0, 10) : "" }, async (p) => {
                  await api.put(`/jobs/${j.job_id}`, p);
                  toast("Job updated", "success");
                  load();
                })
              }, "Edit"),
              el("button", {
                class: "btn sm",
                onclick: async () => {
                  const next = j.status === "Open" ? "Closed" : "Open";
                  await api.put(`/jobs/${j.job_id}`, { status: next });
                  toast(`Job ${next}`, "success");
                  load();
                }
              }, j.status === "Open" ? "Close" : "Reopen"),
              el("button", {
                class: "btn sm danger",
                onclick: () => confirmDialog({
                  title: `Delete Job — ${j.job_title}`,
                  message: `Are you sure you want to delete "${j.job_title}"? Deletion is blocked if applications exist.`,
                  confirmLabel: "Delete Job",
                  onConfirm: async () => { await api.del(`/jobs/${j.job_id}`); toast("Job deleted", "success"); load(); }
                })
              }, "Delete")
            ] : null
          )
        )
      )),
      renderPager({ page: res.page || page, limit: res.limit || 20, total: res.total || 0, onPage: (p) => { page = p; load(); } })
    );
  }

  let companies = [];
  if (isStaff) companies = (await api.get("/companies?limit=100")).data || [];
  searchIn.addEventListener("input", () => { page = 1; load(); });

  container.innerHTML = "";
  container.append(el("div", { class: "page-header" },
    el("div", {}, el("h2", {}, isStudent ? "Open Placement Drives" : "Job Postings"), el("p", {}, "Browse active campus roles and eligibility rules.")),
    el("div", { class: "row" },
      searchIn,
      statusSel,
      (isStaff || isRecruiter) ? el("button", {
        class: "btn primary",
        onclick: () => {
          const fields = [];
          if (isStaff) fields.push({ name: "company_id", label: "Company", type: "select", required: true, options: companies.map((c) => ({ value: c.company_id, label: c.company_name })) });
          fields.push(
            { name: "job_title", label: "Job Title", required: true },
            { name: "minimum_cgpa", label: "Minimum CGPA", type: "number", step: "0.01", min: 0, max: 10 },
            { name: "application_deadline", label: "Deadline", type: "date" },
            { name: "eligibility_criteria", label: "Eligibility Criteria", full: true },
            { name: "description", label: "Description", type: "textarea", full: true }
          );
          formModal("Post New Job", fields, {}, async (p) => { await api.post("/jobs", p); toast("Job posted!", "success"); load(); });
        }
      }, icon("plus", 16), "Post Job") : null
    )
  ), host);
  await load();
}

export async function renderApplications(container, user) {
  const isStaff = user.role === "Admin" || user.role === "PlacementOfficer";
  const isRecruiter = user.role === "Recruiter";
  const isStudent = user.role === "Student";
  let page = 1;
  const searchIn = el("input", { class: "input", placeholder: "Search applications...", style: { maxWidth: "220px" } });
  const statusSel = el("select", { class: "input", style: { width: "170px" }, onchange: () => { page = 1; load(); } },
    el("option", { value: "" }, "All Statuses"),
    ["Applied", "Shortlisted", "Interview Scheduled", "Selected", "Rejected", "Withdrawn"].map((s) => el("option", { value: s }, s))
  );
  const host = el("div");

  async function load() {
    const res = await api.get(`/applications${buildQuery({ search: searchIn.value, status: statusSel.value, page, limit: 20 })}`);
    host.innerHTML = "";
    host.append(
      renderTable([
        { label: "ID", render: (r) => `#${r.application_id}` },
        { label: "Student", render: (r) => r.student_name || `#${r.student_id}` },
        { label: "Job", render: (r) => `${r.company_name || ""} ${r.job_title || "#" + r.job_id}` },
        { label: "Applied", render: (r) => String(r.application_date || "").slice(0, 10) },
        { label: "Status", render: (r) => badge(r.status) },
        {
          label: "Actions",
          class: "actions",
          render: (r) => {
            const btns = [];
            if ((isStaff || isRecruiter) && r.status === "Applied") {
              btns.push(el("button", { class: "btn sm success", onclick: async () => { await api.patch(`/applications/${r.application_id}/status`, { status: "Shortlisted" }); toast("Shortlisted", "success"); load(); } }, "Shortlist"));
              btns.push(el("button", { class: "btn sm danger", onclick: async () => { await api.patch(`/applications/${r.application_id}/status`, { status: "Rejected" }); toast("Rejected", "info"); load(); } }, "Reject"));
            }
            if ((isStaff || isRecruiter) && ["Shortlisted", "Interview Scheduled"].includes(r.status)) {
              btns.push(el("button", { class: "btn sm primary", onclick: async () => { await api.patch(`/applications/${r.application_id}/status`, { status: "Selected" }); toast("Candidate Selected!", "success"); load(); } }, "Select"));
            }
            if (isStudent && !["Selected", "Rejected", "Withdrawn"].includes(r.status)) {
              btns.push(el("button", {
                class: "btn sm danger",
                onclick: () => confirmDialog({
                  title: "Withdraw Application",
                  message: `Are you sure you want to withdraw your application for ${r.job_title || "this job"}? This action cannot be undone.`,
                  confirmLabel: "Withdraw",
                  onConfirm: async () => { await api.patch(`/applications/${r.application_id}/status`, { status: "Withdrawn" }); toast("Application withdrawn", "info"); load(); }
                })
              }, "Withdraw"));
            }
            return btns.length ? btns : "—";
          }
        }
      ], res.data || []),
      renderPager({ page: res.page || page, limit: res.limit || 20, total: res.total || 0, onPage: (p) => { page = p; load(); } })
    );
  }
  searchIn.addEventListener("input", () => { page = 1; load(); });
  container.innerHTML = "";
  container.append(el("div", { class: "page-header" },
    el("div", {}, el("h2", {}, "Applications"), el("p", {}, "Track candidate pipeline and shortlisting decisions.")),
    el("div", { class: "row" }, searchIn, statusSel)
  ), host);
  await load();
}

export async function renderInterviewers(container) {
  let page = 1;
  const searchIn = el("input", { class: "input", placeholder: "Search interviewers...", style: { maxWidth: "220px" } });
  const statusSel = el("select", { class: "input", style: { width: "150px" }, onchange: () => { page = 1; load(); } },
    el("option", { value: "" }, "All Statuses"),
    el("option", { value: "Active" }, "Active"),
    el("option", { value: "Inactive" }, "Inactive")
  );
  const host = el("div");

  async function load() {
    const res = await api.get(`/interviewers${buildQuery({ search: searchIn.value, status: statusSel.value, page, limit: 20 })}`);
    host.innerHTML = "";
    host.append(
      renderTable([
        { label: "Name", render: (r) => el("div", {}, el("strong", {}, r.name), el("div", { class: "small muted" }, r.email)) },
        { label: "Department", key: "department" },
        { label: "Phone", key: "phone" },
        { label: "Status", render: (r) => badge(r.status) },
        {
          label: "Actions",
          class: "actions",
          render: (r) => [
            el("button", {
              class: "btn sm",
              onclick: () => formModal("Edit Interviewer", [
                { name: "name", label: "Name", required: true },
                { name: "email", label: "Email", type: "email", required: true },
                { name: "department", label: "Department" },
                { name: "phone", label: "Phone" },
                { name: "status", label: "Status", type: "select", options: ["Active", "Inactive"] }
              ], r, async (p) => { await api.put(`/interviewers/${r.interviewer_id}`, p); toast("Interviewer updated", "success"); load(); })
            }, "Edit"),
            el("button", {
              class: "btn sm",
              onclick: async () => {
                const next = r.status === "Active" ? "Inactive" : "Active";
                await api.put(`/interviewers/${r.interviewer_id}`, { status: next });
                toast(`Interviewer ${next}`, "success");
                load();
              }
            }, r.status === "Active" ? "Set Inactive" : "Activate"),
            el("button", {
              class: "btn sm danger",
              onclick: () => confirmDialog({
                title: `Delete Interviewer — ${r.name}`,
                message: `Are you sure you want to delete ${r.name}? Deletion will be blocked if schedules are assigned to this interviewer.`,
                confirmLabel: "Delete Interviewer",
                onConfirm: async () => { await api.del(`/interviewers/${r.interviewer_id}`); toast("Interviewer removed", "success"); load(); }
              })
            }, "Delete")
          ]
        }
      ], res.data || []),
      renderPager({ page: res.page || page, limit: res.limit || 20, total: res.total || 0, onPage: (p) => { page = p; load(); } })
    );
  }
  searchIn.addEventListener("input", () => { page = 1; load(); });
  container.innerHTML = "";
  container.append(el("div", { class: "page-header" },
    el("div", {}, el("h2", {}, "Interviewers"), el("p", {}, "Manage panel evaluators and availability status.")),
    el("div", { class: "row" },
      searchIn,
      statusSel,
      el("button", {
        class: "btn primary",
        onclick: () => formModal("Add Interviewer (Creates Profile + Login)", [
          { name: "name", label: "Name", required: true },
          { name: "email", label: "Email", type: "email", required: true },
          { name: "username", label: "Username (optional)" },
          { name: "password", label: "Initial Password (8+ chars, letter+digit)", type: "password", required: true },
          { name: "department", label: "Department" },
          { name: "phone", label: "Phone" }
        ], {}, async (p) => { await api.post("/interviewers", p); toast("Interviewer & login created", "success"); load(); })
      }, icon("plus", 16), "Add Interviewer")
    )
  ), host);
  await load();
}

export async function renderRooms(container) {
  let page = 1;
  const searchIn = el("input", { class: "input", placeholder: "Search rooms...", style: { maxWidth: "220px" } });
  const statusSel = el("select", { class: "input", style: { width: "160px" }, onchange: () => { page = 1; load(); } },
    el("option", { value: "" }, "All Statuses"),
    ["Available", "Unavailable", "Maintenance"].map((s) => el("option", { value: s }, s))
  );
  const host = el("div");

  async function load() {
    const res = await api.get(`/rooms${buildQuery({ search: searchIn.value, status: statusSel.value, page, limit: 20 })}`);
    host.innerHTML = "";
    host.append(
      renderTable([
        { label: "Room", key: "room_name" },
        { label: "Location", key: "location" },
        { label: "Type", key: "room_type" },
        { label: "Capacity", key: "capacity" },
        { label: "Status", render: (r) => badge(r.status) },
        {
          label: "Actions",
          class: "actions",
          render: (r) => [
            el("button", {
              class: "btn sm",
              onclick: () => formModal("Edit Room", [
                { name: "room_name", label: "Room Name", required: true },
                { name: "location", label: "Location" },
                { name: "capacity", label: "Capacity", type: "number", min: 1 },
                { name: "room_type", label: "Room Type" },
                { name: "status", label: "Status", type: "select", options: ["Available", "Unavailable", "Maintenance"] }
              ], r, async (p) => { await api.put(`/rooms/${r.room_id}`, p); toast("Room updated", "success"); load(); })
            }, "Edit"),
            el("button", {
              class: "btn sm danger",
              onclick: () => confirmDialog({
                title: `Delete Room — ${r.room_name}`,
                message: `Are you sure you want to delete ${r.room_name}? Deletion is blocked if schedules reference this room.`,
                confirmLabel: "Delete Room",
                onConfirm: async () => { await api.del(`/rooms/${r.room_id}`); toast("Room deleted", "success"); load(); }
              })
            }, "Delete")
          ]
        }
      ], res.data || []),
      renderPager({ page: res.page || page, limit: res.limit || 20, total: res.total || 0, onPage: (p) => { page = p; load(); } })
    );
  }
  searchIn.addEventListener("input", () => { page = 1; load(); });
  container.innerHTML = "";
  container.append(el("div", { class: "page-header" },
    el("div", {}, el("h2", {}, "Interview Rooms"), el("p", {}, "Configure campus interview suites, labs, and capacity.")),
    el("div", { class: "row" },
      searchIn,
      statusSel,
      el("button", {
        class: "btn primary",
        onclick: () => formModal("Add Room", [
          { name: "room_name", label: "Room Name", required: true },
          { name: "location", label: "Location" },
          { name: "capacity", label: "Capacity", type: "number", min: 1 },
          { name: "room_type", label: "Room Type" },
          { name: "status", label: "Status", type: "select", options: ["Available", "Unavailable", "Maintenance"] }
        ], { status: "Available", room_type: "Interview" }, async (p) => { await api.post("/rooms", p); toast("Room added", "success"); load(); })
      }, icon("plus", 16), "Add Room")
    )
  ), host);
  await load();
}

export async function renderReports(container) {
  const r = await api.get("/reports/placements");
  container.innerHTML = "";
  container.append(
    el("div", { class: "page-header" },
      el("div", {}, el("h2", {}, "Placement Reports & Analytics"), el("p", {}, `Placement Rate: ${r.totals?.placement_rate ?? 0}% (${r.totals?.placed ?? 0}/${r.totals?.students ?? 0} students) · Peak Concurrent Interviews (E1 Sweep-Line): ${r.totals?.peak_concurrent_interviews ?? 0}`)),
      el("button", { class: "btn primary", onclick: () => api.downloadCsv("/reports/placements.csv", "placement-report.csv") }, icon("download", 16), "Export CSV")
    ),
    el("div", { class: "grid grid-2", style: { marginBottom: "20px" } },
      el("div", { class: "card" },
        el("div", { class: "card-title" }, "By Company"),
        renderTable([
          { label: "Company", key: "company_name" },
          { label: "Jobs", key: "jobs" },
          { label: "Applications", key: "applications" },
          { label: "Shortlisted", key: "shortlisted" },
          { label: "Selected", key: "selected" }
        ], r.by_company || [])
      ),
      el("div", { class: "card" },
        el("div", { class: "card-title" }, "By Department"),
        renderTable([
          { label: "Department", key: "department" },
          { label: "Students", key: "students" },
          { label: "Placed", key: "placed" },
          { label: "Rate %", key: "rate" }
        ], r.by_department || [])
      )
    ),
    el("div", { class: "card" },
      el("div", { class: "card-title" }, "Selected Students"),
      renderTable([
        { label: "Student", key: "student_name" },
        { label: "Department", key: "department" },
        { label: "CGPA", key: "cgpa" },
        { label: "Company", key: "company_name" },
        { label: "Role", key: "job_title" }
      ], r.selections || [])
    )
  );
}

export async function renderUsers(container, currentUser) {
  let page = 1;
  const searchIn = el("input", { class: "input", placeholder: "Search users...", style: { maxWidth: "200px" } });
  const roleSel = el("select", { class: "input", style: { width: "160px" }, onchange: () => { page = 1; load(); } },
    el("option", { value: "" }, "All Roles"),
    ["Admin", "PlacementOfficer", "Recruiter", "Interviewer", "Student"].map((r) => el("option", { value: r }, r))
  );
  const host = el("div");

  async function load() {
    const res = await api.get(`/users${buildQuery({ search: searchIn.value, role: roleSel.value, page, limit: 20 })}`);
    host.innerHTML = "";
    host.append(
      renderTable([
        { label: "Username", key: "username" },
        { label: "Email", key: "email" },
        { label: "Role", render: (r) => badge(r.role) },
        { label: "Status", render: (r) => badge(r.status) },
        {
          label: "Actions",
          class: "actions",
          render: (r) => currentUser && r.user_id === currentUser.user_id
            ? el("span", { class: "muted small" }, "Current user")
            : el("button", {
                class: "btn sm",
                onclick: () => {
                  const next = r.status === "Active" ? "Suspended" : "Active";
                  confirmDialog({
                    title: `${next === "Suspended" ? "Suspend" : "Activate"} User — ${r.username}`,
                    message: `Set ${r.username}'s account status to ${next}?`,
                    confirmLabel: next === "Suspended" ? "Suspend" : "Activate",
                    danger: next === "Suspended",
                    onConfirm: async () => { await api.patch(`/users/${r.user_id}/status`, { status: next }); toast(`User ${next}`, "success"); load(); }
                  });
                }
              }, r.status === "Active" ? "Suspend" : "Activate")
        }
      ], res.data || []),
      renderPager({ page: res.page || page, limit: res.limit || 20, total: res.total || 0, onPage: (p) => { page = p; load(); } })
    );
  }
  searchIn.addEventListener("input", () => { page = 1; load(); });
  container.innerHTML = "";
  container.append(el("div", { class: "page-header" },
    el("div", {}, el("h2", {}, "User Accounts"), el("p", {}, "Administer campus roles and account access.")),
    el("div", { class: "row" },
      searchIn,
      roleSel,
      el("button", {
        class: "btn primary",
        onclick: () => formModal("Add Staff Account", [
          { name: "username", label: "Username", required: true },
          { name: "email", label: "Email", type: "email", required: true },
          { name: "role", label: "Role", type: "select", options: ["PlacementOfficer", "Admin"] },
          { name: "password", label: "Password (8+ chars, letter+digit)", type: "password", required: true }
        ], { role: "PlacementOfficer" }, async (p) => { await api.post("/users", p); toast("Staff account created", "success"); load(); })
      }, icon("plus", 16), "Add Staff User")
    )
  ), host);
  await load();
}
