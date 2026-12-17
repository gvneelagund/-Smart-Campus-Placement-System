// Applications (staff, recruiter, student) and the student's job board.
import { html, mount, icon, $, get, post, patch, qs, toast, modal, confirmDialog, errorMessage, fmtDate, debounce } from "../core.js";
import { crudPage, badge, chips, loader, empty, errorBox, pager } from "../ui.js";

const person = (title, sub) => html`<strong>${title}</strong><div class="sub">${sub || ""}</div>`;
const STATUS = ["Applied", "Shortlisted", "Interview Scheduled", "Selected", "Rejected", "Withdrawn"];

const setStatus = (label, status, tone, icon, show) => ({
    name: status, label, icon, cls: tone, show,
    run: async (r, reload) => {
        const needs = ["Rejected", "Selected"].includes(status);
        if (needs && !(await confirmDialog(html`${label} <strong>${r.student_name}</strong> for ${r.job_title}?`, { confirmText: label, danger: status === "Rejected" }))) return;
        await patch(`/applications/${r.application_id}/status`, { status });
        toast(`Application ${status.toLowerCase()}`, "success"); reload();
    }
});

const applicantColumns = [
    { label: "Student", render: (r) => person(r.student_name, r.student_email) },
    { label: "Job", render: (r) => person(r.job_title, r.company_name) },
    { label: "Dept / CGPA", render: (r) => html`${r.department || "-"}<div class="sub">CGPA ${r.cgpa ?? "-"}${r.semester ? ` · Sem ${r.semester}` : ""}</div>` },
    { label: "Applied", render: (r) => fmtDate(r.application_date) }, { label: "Status", render: (r) => badge(r.status) }
];

// Placement office: all applications, with shortcuts to schedule.
export const applicationsStaff = (el) => crudPage(el, {
    title: "Applications", subtitle: "Review applications, shortlist students and move them to interview.", entity: "application", endpoint: "/applications", idKey: "application_id",
    searchPlaceholder: "Search student, job or company", canCreate: false, canEdit: false, canDelete: false, columns: applicantColumns,
    filters: [{ name: "status", label: "Status", options: STATUS }],
    rowActions: [
        { name: "schedule", label: "Schedule interview", icon: "calendar-plus", cls: "primary", show: (r) => ["Applied", "Shortlisted", "Interview Scheduled"].includes(r.status), run: async (r) => { location.hash = `#/scheduling?application=${r.application_id}`; } },
        setStatus("Shortlist", "Shortlisted", "success", "star", (r) => r.status === "Applied"),
        setStatus("Reject", "Rejected", "danger", "x", (r) => !["Rejected", "Selected", "Withdrawn"].includes(r.status)),
        setStatus("Select", "Selected", "success", "award", (r) => ["Shortlisted", "Interview Scheduled"].includes(r.status))
    ]
});

// Recruiter: applicants of their own company's jobs.
export const applicantsRecruiter = (el) => crudPage(el, {
    title: "Applicants", subtitle: "Students who applied to your jobs. Shortlist, reject or select.", entity: "applicant", endpoint: "/applications", idKey: "application_id",
    searchPlaceholder: "Search student or job", canCreate: false, canEdit: false, canDelete: false, columns: applicantColumns,
    filters: [{ name: "status", label: "Status", options: STATUS }],
    rowActions: [
        setStatus("Shortlist", "Shortlisted", "success", "star", (r) => r.status === "Applied"),
        setStatus("Reject", "Rejected", "danger", "x", (r) => !["Rejected", "Selected", "Withdrawn"].includes(r.status)),
        setStatus("Select", "Selected", "success", "award", (r) => ["Shortlisted", "Interview Scheduled"].includes(r.status))
    ]
});

// Student: own applications, with withdraw.
export const applicationsStudent = (el) => crudPage(el, {
    title: "My applications", subtitle: "Track every application and its progress.", entity: "application", endpoint: "/applications", idKey: "application_id",
    searchPlaceholder: "Search job or company", canCreate: false, canEdit: false, canDelete: false, emptyText: "You have not applied to any job yet",
    columns: [{ label: "Job", render: (r) => person(r.job_title, r.company_name) }, { label: "Applied", render: (r) => fmtDate(r.application_date) }, { label: "Status", render: (r) => badge(r.status) }],
    filters: [{ name: "status", label: "Status", options: STATUS }],
    rowActions: [{ name: "withdraw", label: "Withdraw", icon: "undo-2", cls: "danger", text: " Withdraw", show: (r) => !["Selected", "Rejected", "Withdrawn"].includes(r.status),
        run: async (r, reload) => { if (await confirmDialog(html`Withdraw your application for <strong>${r.job_title}</strong> at ${r.company_name}?`, { confirmText: "Withdraw", danger: true })) { await patch(`/applications/${r.application_id}/status`, { status: "Withdrawn" }); toast("Application withdrawn", "success"); reload(); } } }]
});

// Student: job board with cards and one-click apply.
export async function jobBoard(el) {
    const state = { page: 1, search: "" };
    mount(el, html`<div class="page-head"><div><h2>Open jobs</h2><p>Jobs you can apply to right now.</p></div></div>
        <div class="toolbar"><div class="search">${icon("search")}<input class="input" id="job-search" type="search" placeholder="Search job or company" aria-label="Search jobs"></div></div>
        <div id="jobs-body">${loader()}</div>`);
    const body = $("#jobs-body", el);
    let jobs = [];

    async function load() {
        try {
            const res = await get(`/jobs${qs({ page: state.page, limit: 12, search: state.search })}`);
            jobs = res.data;
            mount(body, jobs.length ? html`<div class="job-grid">${jobs.map((j) => html`
                <div class="card job"><div><h4>${j.job_title}</h4><div class="muted small">${j.company_name}</div></div>
                    <p>${j.description || j.eligibility_criteria || "No description provided."}</p>
                    <div class="meta">${j.minimum_cgpa ? html`<span class="tag">Min CGPA ${j.minimum_cgpa}</span>` : ""}${j.application_deadline ? html`<span class="tag">Apply by ${fmtDate(j.application_deadline)}</span>` : ""}</div>
                    <div class="foot"><button class="btn sm" data-view="${j.job_id}">${icon("eye")}Details</button>
                        ${j.applied ? html`<span class="badge green">Applied</span>` : html`<button class="btn sm primary" data-apply="${j.job_id}">${icon("send")}Apply</button>`}</div></div>`)}</div>
                ${pager({ page: res.page, limit: res.limit, total: res.total })}`
                : html`<div class="card">${empty("briefcase", "No open jobs", state.search ? "Try a different search." : "Check back soon.")}</div>`);
        } catch (err) { mount(body, errorBox(err)); }
    }

    body.addEventListener("click", async (e) => {
        const pg = e.target.closest("[data-page]"), view = e.target.closest("[data-view]"), apply = e.target.closest("[data-apply]");
        if (pg && !pg.disabled) { state.page = Number(pg.dataset.page); load(); }
        const id = (view || apply)?.dataset.view || apply?.dataset.apply;
        const job = jobs.find((j) => String(j.job_id) === String(id));
        if (!job) return;
        if (view) {
            modal({ title: job.job_title, wide: true, body: html`<div class="stack"><div class="muted">${job.company_name}</div>
                ${chips([job.minimum_cgpa ? `Min CGPA ${job.minimum_cgpa}` : "", job.application_deadline ? `Apply by ${fmtDate(job.application_deadline)}` : ""])}
                <div><div class="small faint">Description</div><p>${job.description || "-"}</p></div><div><div class="small faint">Eligibility</div><p>${job.eligibility_criteria || "-"}</p></div></div>` });
        } else if (apply) {
            if (!(await confirmDialog(html`Apply for <strong>${job.job_title}</strong> at ${job.company_name}?`, { confirmText: "Apply" }))) return;
            apply.disabled = true;
            try { await post("/applications", { job_id: job.job_id }); toast("Application submitted", "success"); load(); }
            catch (err) { toast(errorMessage(err), "error"); apply.disabled = false; }
        }
    });
    $("#job-search", el).addEventListener("input", debounce((e) => { state.search = e.target.value.trim(); state.page = 1; load(); }));
    await load();
}
