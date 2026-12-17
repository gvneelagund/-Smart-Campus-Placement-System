// Configuration for the generic CRUD pages. Each export is a page renderer.
import { html, get, patch, toast, confirmDialog, fmtDate } from "../core.js";
import { crudPage, badge } from "../ui.js";

const person = (title, sub) => html`<strong>${title}</strong><div class="sub">${sub || ""}</div>`;
const yesNo = ["Active", "Inactive"];

export const students = (el) => crudPage(el, {
    title: "Students", subtitle: "Registered students and their academic details.", entity: "student", endpoint: "/students", idKey: "student_id",
    searchPlaceholder: "Search name, email or department", addLabel: "Add student",
    columns: [
        { label: "Student", render: (r) => person(r.name, r.email) }, { label: "Department", key: "department" }, { label: "Semester", key: "semester" },
        { label: "CGPA", render: (r) => r.cgpa ?? "-" }, { label: "Phone", key: "phone" }
    ],
    fields: [
        { name: "name", label: "Full name", required: true }, { name: "email", label: "Email", type: "email", required: true },
        { name: "department", label: "Department" }, { name: "semester", label: "Semester", type: "number", min: 1, max: 12 },
        { name: "cgpa", label: "CGPA", type: "number", min: 0, max: 10, step: "0.01" }, { name: "phone", label: "Phone", type: "tel" }
    ],
    createFields: [{ name: "password", label: "Initial password", type: "password", required: true, help: "8+ characters with a letter and a digit" }, { name: "username", label: "Username (optional)", help: "Defaults to the email" }]
});

export const companies = (el, ctx) => crudPage(el, {
    title: "Companies", subtitle: "Recruiting companies. New registrations stay Inactive until approved here.", entity: "company", endpoint: "/companies", idKey: "company_id",
    searchPlaceholder: "Search company, email or address", addLabel: "Add company",
    columns: [{ label: "Company", render: (r) => person(r.company_name, r.email) }, { label: "Phone", key: "phone" }, { label: "Address", key: "address" }, { label: "Status", render: (r) => badge(r.status) }],
    fields: [
        { name: "company_name", label: "Company name", required: true }, { name: "email", label: "Email", type: "email" },
        { name: "phone", label: "Phone", type: "tel" }, { name: "address", label: "Address" }, { name: "status", label: "Status", type: "select", options: yesNo, required: true }
    ],
    filters: [{ name: "status", label: "Status", options: yesNo }],
    rowActions: [{ name: "approve", label: "Approve", icon: "check", cls: "success", show: (r) => r.status === "Inactive",
        run: async (r, reload) => { await patchCompany(r); reload(); } }]
});
async function patchCompany(r) {
    const { put } = await import("../core.js");
    await put(`/companies/${r.company_id}`, { status: "Active" });
    toast(`${r.company_name} approved`, "success");
}

const jobFields = (withCompany) => [
    { name: "job_title", label: "Job title", required: true, full: true },
    ...(withCompany ? [{ name: "company_id", label: "Company", type: "select", required: true, options: async () => (await get("/companies?limit=100")).data.map((c) => ({ value: c.company_id, label: c.company_name })) }] : []),
    { name: "minimum_cgpa", label: "Minimum CGPA", type: "number", min: 0, max: 10, step: "0.01" },
    { name: "application_deadline", label: "Application deadline", type: "date" },
    { name: "status", label: "Status", type: "select", options: ["Open", "Closed"], required: true },
    { name: "eligibility_criteria", label: "Eligibility criteria", type: "textarea" },
    { name: "description", label: "Description", type: "textarea" }
];
const jobColumns = (withCompany) => [
    { label: "Job", render: (r) => person(r.job_title, withCompany ? r.company_name : r.eligibility_criteria) },
    { label: "Min CGPA", render: (r) => r.minimum_cgpa ?? "-" }, { label: "Deadline", render: (r) => (r.application_deadline ? fmtDate(r.application_deadline) : "-") },
    { label: "Applicants", key: "applicant_count" }, { label: "Status", render: (r) => badge(r.status) }
];
const jobPage = (withCompany) => (el) => crudPage(el, {
    title: withCompany ? "Job postings" : "My jobs", subtitle: withCompany ? "All jobs across companies." : "Create and manage your company's openings.", entity: "job", endpoint: "/jobs", idKey: "job_id",
    searchPlaceholder: "Search job or company", addLabel: "Post job", columns: jobColumns(withCompany), fields: jobFields(false), createFields: withCompany ? [jobFields(true)[1]] : [],
    filters: [{ name: "status", label: "Status", options: ["Open", "Closed"] }]
});
export const jobsAdmin = jobPage(true);
export const jobsRecruiter = jobPage(false);

export const interviewers = (el) => crudPage(el, {
    title: "Interviewers", subtitle: "People who conduct interviews. Inactive interviewers cannot be booked.", entity: "interviewer", endpoint: "/interviewers", idKey: "interviewer_id",
    searchPlaceholder: "Search name, email or department", addLabel: "Add interviewer",
    columns: [{ label: "Interviewer", render: (r) => person(r.name, r.email) }, { label: "Department", key: "department" }, { label: "Phone", key: "phone" }, { label: "Status", render: (r) => badge(r.status) }],
    fields: [{ name: "name", label: "Full name", required: true }, { name: "email", label: "Email", type: "email", required: true }, { name: "department", label: "Department" }, { name: "phone", label: "Phone", type: "tel" }, { name: "status", label: "Status", type: "select", options: yesNo }],
    createFields: [{ name: "password", label: "Initial password", type: "password", required: true, help: "8+ characters with a letter and a digit" }, { name: "username", label: "Username (optional)", help: "Defaults to the email" }],
    filters: [{ name: "status", label: "Status", options: yesNo }]
});

export const rooms = (el) => crudPage(el, {
    title: "Interview rooms", subtitle: "Rooms available for interviews.", entity: "room", endpoint: "/rooms", idKey: "room_id",
    searchPlaceholder: "Search room, location or type", addLabel: "Add room",
    columns: [{ label: "Room", render: (r) => person(r.room_name, r.location) }, { label: "Type", key: "room_type" }, { label: "Capacity", key: "capacity" }, { label: "Status", render: (r) => badge(r.status) }],
    fields: [{ name: "room_name", label: "Room name", required: true }, { name: "location", label: "Location" }, { name: "capacity", label: "Capacity", type: "number", min: 1 }, { name: "room_type", label: "Type" }, { name: "status", label: "Status", type: "select", options: ["Available", "Unavailable", "Maintenance"] }],
    filters: [{ name: "status", label: "Status", options: ["Available", "Unavailable", "Maintenance"] }]
});

export const users = (el, ctx) => crudPage(el, {
    title: "User accounts", subtitle: "Every login in the system. Suspend an account to block access immediately.", entity: "staff account", endpoint: "/users", idKey: "user_id",
    searchPlaceholder: "Search username or email", addLabel: "Add staff account", canEdit: false, canDelete: false,
    columns: [{ label: "User", render: (r) => person(r.username, r.email) }, { label: "Role", render: (r) => html`<span class="tag">${r.role}</span>` }, { label: "Status", render: (r) => badge(r.status) }, { label: "Created", render: (r) => fmtDate(r.created_at) }],
    fields: [{ name: "username", label: "Username", required: true }, { name: "email", label: "Email", type: "email", required: true }, { name: "role", label: "Role", type: "select", required: true, options: ["PlacementOfficer", "Admin"] }],
    createFields: [{ name: "password", label: "Password", type: "password", required: true }],
    filters: [{ name: "role", label: "Role", options: ["Admin", "PlacementOfficer", "Recruiter", "Student", "Interviewer"] }, { name: "status", label: "Status", options: ["Active", "Inactive", "Suspended"] }],
    rowActions: [
        { name: "suspend", label: "Suspend", icon: "ban", cls: "danger", show: (r) => r.status === "Active" && r.user_id !== ctx.user.user_id,
            run: async (r, reload) => { if (await confirmDialog(html`Suspend <strong>${r.username}</strong>? They are signed out immediately.`, { confirmText: "Suspend", danger: true })) { await patch(`/users/${r.user_id}/status`, { status: "Suspended" }); toast("Account suspended", "success"); reload(); } } },
        { name: "activate", label: "Activate", icon: "check", cls: "success", show: (r) => r.status !== "Active",
            run: async (r, reload) => { await patch(`/users/${r.user_id}/status`, { status: "Active" }); toast("Account activated", "success"); reload(); } }
    ]
});
