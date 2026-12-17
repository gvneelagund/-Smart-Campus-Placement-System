import { api } from "../api.js";
import { el, badge, fmtDateTime, renderTable, loadingSkeleton, icon, toast, openModal } from "../ui.js";

function kpiCard(label, value, iconName = "activity", accent = "") {
  return el("div", { class: "kpi" },
    el("div", { class: "kpi-top" },
      el("span", { class: "kpi-lbl" }, label),
      el("span", { class: "kpi-icon", style: accent ? { color: accent, background: "rgba(255,255,255,0.06)" } : {} }, icon(iconName, 15))
    ),
    el("div", { class: "kpi-val", style: accent ? { color: accent } : {} }, value ?? 0)
  );
}

export async function renderDashboard(container, user, navigate) {
  container.innerHTML = "";
  container.appendChild(loadingSkeleton(5));

  if (user.role === "Admin" || user.role === "PlacementOfficer") {
    const data = await api.get("/dashboard/admin");
    const c = data.counts || {};
    container.innerHTML = "";
    container.appendChild(el("div", { class: "page-header" },
      el("div", {},
        el("h2", {}, "Placement Command Center"),
        el("p", {}, "Live metrics across E1 Scheduling, E2 MySQL, E3 Concurrent Booking, and E4 API.")
      ),
      el("button", { class: "btn primary", onclick: () => navigate("scheduler") }, icon("calendar-plus", 16), "Schedule Interview")
    ));

    container.appendChild(el("div", { class: "grid grid-kpi" },
      kpiCard("Total Students", c.students, "graduation-cap"),
      kpiCard("Companies", c.companies, "building-2"),
      kpiCard("Job Postings", c.jobs, "briefcase"),
      kpiCard("Applications", c.applications, "file-text"),
      kpiCard("Scheduled Interviews", c.scheduled_interviews, "calendar-check", "#a78bfa"),
      kpiCard("Placed Students", c.placed_students, "award", "#34d399"),
      kpiCard("Conflicts (30d)", c.detected_conflicts, "alert-triangle", "#f87171")
    ));

    const chart1 = el("canvas");
    const chart2 = el("canvas");
    container.appendChild(el("div", { class: "grid grid-2", style: { marginBottom: "18px" } },
      el("div", { class: "card" },
        el("div", { class: "card-title" }, icon("bar-chart-3", 16), "Applications Pipeline"),
        el("div", { class: "chart-wrap" }, chart1)
      ),
      el("div", { class: "card" },
        el("div", { class: "card-title" }, icon("pie-chart", 16), "Interview Status Breakdown"),
        el("div", { class: "chart-wrap" }, chart2)
      )
    ));

    if (window.Chart) {
      const appStats = data.charts?.applications_by_status || [];
      new window.Chart(chart1, {
        type: "bar",
        data: {
          labels: appStats.map((x) => x.status),
          datasets: [{ label: "Applications", data: appStats.map((x) => Number(x.count || x.n || 0)), backgroundColor: "#7c3aed", borderRadius: 6 }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { ticks: { color: "#a1a1aa" }, grid: { color: "rgba(255,255,255,0.05)" } },
            y: { beginAtZero: true, ticks: { color: "#a1a1aa", precision: 0 }, grid: { color: "rgba(255,255,255,0.05)" } }
          }
        }
      });

      const schedStats = data.charts?.schedules_by_status || [];
      new window.Chart(chart2, {
        type: "doughnut",
        data: {
          labels: schedStats.map((x) => x.status),
          datasets: [{
            data: schedStats.map((x) => Number(x.count || x.n || 0)),
            backgroundColor: ["#3B82F6", "#10B981", "#7c3aed", "#F59E0B", "#EF4444", "#71717a"],
            borderColor: "#141419"
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { labels: { color: "#e4e4e7" } } }
        }
      });
    }

    container.appendChild(el("div", { class: "grid grid-2" },
      el("div", { class: "card" },
        el("div", { class: "card-title" }, icon("clock", 16), "Upcoming Interviews"),
        renderTable([
          { label: "Student", render: (r) => r.student_name },
          { label: "Company", key: "company_name" },
          { label: "Interviewer", key: "interviewer_name" },
          { label: "Time", render: (r) => fmtDateTime(r.start_time) },
          { label: "Room", key: "room_name" },
          { label: "Status", render: (r) => badge(r.status) }
        ], data.upcoming_interviews || [], "No upcoming interviews.")
      ),
      el("div", { class: "card" },
        el("div", { class: "card-title" }, icon("alert-triangle", 16), "Recent Conflict Detections (E1 DSA)"),
        renderTable([
          { label: "Source", key: "source" },
          { label: "Types", render: (r) => badge(r.conflict_types) },
          { label: "Slot", render: (r) => fmtDateTime(r.start_time) },
          { label: "Logged", render: (r) => fmtDateTime(r.created_at) }
        ], data.conflict_alerts || [], "No recent conflicts.")
      )
    ));
    return;
  }

  if (user.role === "Student") {
    const [data, profile, schedRes] = await Promise.all([
      api.get("/dashboard/student"),
      api.get("/students/me"),
      api.get("/schedules")
    ]);

    function openProfileEdit() {
      const nameIn = el("input", { class: "input", value: profile.name || "", required: true });
      const phoneIn = el("input", { class: "input", value: profile.phone || "", placeholder: "10-digit phone number" });
      openModal({
        title: "Edit Contact Profile",
        body: el("div", { class: "grid", style: { gap: "12px" } },
          el("label", { class: "field" }, "Full Name", nameIn),
          el("label", { class: "field" }, "Phone Number", phoneIn),
          el("p", { class: "small muted" }, "CGPA, department, and semester are managed by the Placement Office.")
        ),
        footer: (close) => [
          el("button", { class: "btn", type: "button", onclick: close }, "Cancel"),
          el("button", {
            class: "btn primary",
            type: "button",
            onclick: async () => {
              try {
                await api.put("/students/me", { name: nameIn.value.trim(), phone: phoneIn.value.trim() || null });
                toast("Profile updated", "success");
                close();
                renderDashboard(container, user, navigate);
              } catch (err) { toast(err.message, "error"); }
            }
          }, "Save Changes")
        ]
      });
    }

    container.innerHTML = "";
    container.appendChild(el("div", { class: "banner-card" },
      el("div", {},
        el("h2", { style: { fontSize: "20px", fontWeight: "700" } }, profile.name || user.username),
        el("p", { class: "small muted", style: { marginTop: "3px" } }, `${profile.department || "Student"} · ${profile.email || ""} · Phone: ${profile.phone || "Not set"}`)
      ),
      el("div", { class: "row" },
        el("button", { class: "btn", onclick: openProfileEdit }, icon("user-cog", 15), "Edit Profile"),
        el("button", { class: "btn primary", onclick: () => navigate("jobs") }, icon("briefcase", 15), "Browse Open Drives")
      )
    ));
    container.appendChild(el("div", { class: "grid grid-kpi" },
      kpiCard("My Applications", data.applications ?? 0, "file-text"),
      kpiCard("Upcoming Interviews", data.upcoming_interviews ?? 0, "calendar-check", "#a78bfa"),
      kpiCard("Open Drives", data.open_jobs ?? 0, "briefcase", "#60a5fa"),
      kpiCard("Verified CGPA", profile.cgpa != null ? Number(profile.cgpa).toFixed(2) : "—", "award", "#34d399")
    ));
    container.appendChild(el("div", { class: "grid grid-2" },
      el("div", { class: "card" },
        el("div", { class: "card-title" }, icon("calendar-days", 16), "My Scheduled Interviews"),
        renderTable([
          { label: "Company", key: "company_name" },
          { label: "Role", key: "job_title" },
          { label: "Interviewer", key: "interviewer_name" },
          { label: "Start", render: (r) => fmtDateTime(r.start_time) },
          { label: "Room", key: "room_name" },
          { label: "Status", render: (r) => badge(r.status) }
        ], schedRes.data || [], "No interviews scheduled yet.")
      ),
      el("div", { class: "card" },
        el("div", { class: "card-title" }, icon("layers", 16), "Application Status Summary"),
        renderTable([
          { label: "Status", render: (r) => badge(r.status) },
          { label: "Count", key: "count" }
        ], data.by_status || [], "No applications submitted yet.")
      )
    ));
    return;
  }

  if (user.role === "Recruiter") {
    const [data, schedRes, company] = await Promise.all([
      api.get("/dashboard/recruiter"),
      api.get("/schedules"),
      api.get(`/companies/${user.company_id}`)
    ]);

    function openCompanyEdit() {
      const nameIn = el("input", { class: "input", value: company.company_name || "", required: true });
      const emailIn = el("input", { class: "input", type: "email", value: company.email || "" });
      const phoneIn = el("input", { class: "input", value: company.phone || "" });
      const addrIn = el("input", { class: "input", value: company.address || "" });
      openModal({
        title: "Edit Company Profile",
        body: el("div", { class: "form-grid" },
          el("label", { class: "field full" }, "Company Name", nameIn),
          el("label", { class: "field" }, "Email", emailIn),
          el("label", { class: "field" }, "Phone", phoneIn),
          el("label", { class: "field full" }, "Address / Location", addrIn)
        ),
        footer: (close) => [
          el("button", { class: "btn", type: "button", onclick: close }, "Cancel"),
          el("button", {
            class: "btn primary",
            type: "button",
            onclick: async () => {
              try {
                await api.put(`/companies/${company.company_id}`, {
                  company_name: nameIn.value.trim(),
                  email: emailIn.value.trim() || null,
                  phone: phoneIn.value.trim() || null,
                  address: addrIn.value.trim() || null
                });
                toast("Company profile updated", "success");
                close();
                renderDashboard(container, user, navigate);
              } catch (err) { toast(err.message, "error"); }
            }
          }, "Save Company")
        ]
      });
    }

    container.innerHTML = "";
    container.appendChild(el("div", { class: "banner-card" },
      el("div", {},
        el("div", { class: "row" },
          el("h2", { style: { fontSize: "20px", fontWeight: "700" } }, company.company_name || "Recruiter Dashboard"),
          badge(company.status)
        ),
        el("p", { class: "small muted", style: { marginTop: "3px" } }, `${company.address || "Campus Partner"} · ${company.email || ""}`)
      ),
      el("div", { class: "row" },
        el("button", { class: "btn", onclick: openCompanyEdit }, icon("building-2", 15), "Edit Company Profile"),
        el("button", { class: "btn primary", onclick: () => navigate("jobs") }, icon("briefcase", 15), "Manage Jobs")
      )
    ));
    container.appendChild(el("div", { class: "grid grid-kpi" },
      kpiCard("Total Jobs", data.jobs ?? 0, "briefcase"),
      kpiCard("Open Jobs", data.open_jobs ?? 0, "check-circle", "#34d399"),
      kpiCard("Total Applicants", data.applicants ?? 0, "users", "#60a5fa"),
      kpiCard("Upcoming Interviews", data.upcoming_interviews ?? 0, "calendar-check", "#a78bfa"),
      kpiCard("Completed Interviews", data.completed_interviews ?? 0, "award")
    ));
    container.appendChild(el("div", { class: "card" },
      el("div", { class: "card-title" }, icon("calendar-days", 16), "Company Interviews"),
      renderTable([
        { label: "Candidate", key: "student_name" },
        { label: "Role", key: "job_title" },
        { label: "Interviewer", key: "interviewer_name" },
        { label: "Start", render: (r) => fmtDateTime(r.start_time) },
        { label: "Status", render: (r) => badge(r.status) }
      ], schedRes.data || [], "No interviews scheduled for your company yet.")
    ));
    return;
  }

  // Interviewer
  const [data, schedRes] = await Promise.all([
    api.get("/dashboard/interviewer"),
    api.get("/schedules")
  ]);
  let avail = data.availability || "Active";
  const availBtn = el("button", {
    class: `btn ${avail === "Active" ? "success" : ""}`,
    onclick: async () => {
      const next = avail === "Active" ? "Inactive" : "Active";
      await api.patch("/interviewers/me/availability", { status: next });
      avail = next;
      toast(`Availability set to ${next}`, "success");
      renderDashboard(container, user, navigate);
    }
  }, `Availability: ${avail}`);

  container.innerHTML = "";
  container.appendChild(el("div", { class: "banner-card" },
    el("div", {},
      el("h2", { style: { fontSize: "20px", fontWeight: "700" } }, "Interviewer Workspace"),
      el("p", { class: "small muted", style: { marginTop: "3px" } }, "Confirm assigned interviews, manage your availability, and record evaluations.")
    ),
    el("div", { class: "row" },
      availBtn,
      el("button", { class: "btn primary", onclick: () => navigate("schedules") }, icon("calendar-days", 15), "Open Interview Queue")
    )
  ));
  container.appendChild(el("div", { class: "grid grid-kpi" },
    kpiCard("Upcoming", data.upcoming ?? 0, "calendar-check", "#a78bfa"),
    kpiCard("Today", data.today ?? 0, "clock", "#60a5fa"),
    kpiCard("Awaiting Confirmation", data.awaiting_confirmation ?? 0, "alert-circle", "#fbbf24"),
    kpiCard("Completed", data.completed ?? 0, "check-circle-2", "#34d399")
  ));
  container.appendChild(el("div", { class: "card" },
    el("div", { class: "card-title" }, icon("user-check", 16), "Assigned Interviews"),
    renderTable([
      { label: "Candidate", key: "student_name" },
      { label: "Company / Job", render: (r) => `${r.company_name} · ${r.job_title}` },
      { label: "Time", render: (r) => fmtDateTime(r.start_time) },
      { label: "Room", key: "room_name" },
      { label: "Status", render: (r) => badge(r.status) }
    ], schedRes.data || [], "No interviews assigned yet.")
  ));
}
