import { api } from "../api.js";
import { el, badge, fmtDateTime, renderTable, icon, toast, openModal } from "../ui.js";

function kpiCard(label, value, accent = "") {
  return el("div", { class: "kpi" },
    el("div", { class: "kpi-val", style: accent ? { color: accent } : {} }, value ?? 0),
    el("div", { class: "kpi-lbl" }, label)
  );
}

export async function renderDashboard(container, user, navigate) {
  container.innerHTML = "";
  container.appendChild(el("div", { class: "card muted" }, "Loading dashboard..."));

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
      kpiCard("Total Students", c.students),
      kpiCard("Companies", c.companies),
      kpiCard("Job Postings", c.jobs),
      kpiCard("Applications", c.applications),
      kpiCard("Scheduled Interviews", c.scheduled_interviews, "#a78bfa"),
      kpiCard("Placed Students", c.placed_students, "#34d399"),
      kpiCard("Conflicts Detected (30d)", c.detected_conflicts, "#f87171")
    ));

    const chart1 = el("canvas");
    const chart2 = el("canvas");
    container.appendChild(el("div", { class: "grid grid-2", style: { marginBottom: "20px" } },
      el("div", { class: "card" },
        el("div", { class: "card-title" }, icon("bar-chart-3", 17), "Applications Pipeline"),
        el("div", { class: "chart-wrap" }, chart1)
      ),
      el("div", { class: "card" },
        el("div", { class: "card-title" }, icon("pie-chart", 17), "Interview Status Breakdown"),
        el("div", { class: "chart-wrap" }, chart2)
      )
    ));

    if (window.Chart) {
      const appStats = data.charts?.applications_by_status || [];
      new window.Chart(chart1, {
        type: "bar",
        data: {
          labels: appStats.map((x) => x.status),
          datasets: [{ label: "Applications", data: appStats.map((x) => Number(x.count || x.n || 0)), backgroundColor: "#8B5CF6", borderRadius: 6 }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { ticks: { color: "#a1a1aa" }, grid: { color: "rgba(255,255,255,0.06)" } },
            y: { beginAtZero: true, ticks: { color: "#a1a1aa", precision: 0 }, grid: { color: "rgba(255,255,255,0.06)" } }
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
            backgroundColor: ["#3B82F6", "#10B981", "#8B5CF6", "#F59E0B", "#EF4444", "#71717a"],
            borderColor: "#171717"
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
        el("div", { class: "card-title" }, icon("clock", 17), "Upcoming Interviews"),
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
        el("div", { class: "card-title" }, icon("alert-triangle", 17), "Recent Conflict Detections (E1 DSA)"),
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
    container.appendChild(el("div", { class: "page-header" },
      el("div", {}, el("h2", {}, `Welcome, ${profile.name || user.username}`), el("p", {}, `${profile.department || "Student"} · ${profile.email || ""} · Phone: ${profile.phone || "Not set"}`)),
      el("div", { class: "row" },
        el("button", { class: "btn", onclick: openProfileEdit }, icon("user-cog", 16), "Edit Profile"),
        el("button", { class: "btn primary", onclick: () => navigate("jobs") }, "Browse Open Drives")
      )
    ));
    container.appendChild(el("div", { class: "grid grid-kpi" },
      kpiCard("My Applications", data.applications ?? 0),
      kpiCard("Upcoming Interviews", data.upcoming_interviews ?? 0, "#a78bfa"),
      kpiCard("Open Drives", data.open_jobs ?? 0, "#60a5fa"),
      kpiCard("CGPA", profile.cgpa != null ? Number(profile.cgpa).toFixed(2) : "—", "#34d399")
    ));
    container.appendChild(el("div", { class: "card" },
      el("div", { class: "card-title" }, "My Scheduled Interviews"),
      renderTable([
        { label: "Company", key: "company_name" },
        { label: "Role", key: "job_title" },
        { label: "Interviewer", key: "interviewer_name" },
        { label: "Start", render: (r) => fmtDateTime(r.start_time) },
        { label: "Room", key: "room_name" },
        { label: "Status", render: (r) => badge(r.status) }
      ], schedRes.data || [], "No interviews scheduled yet.")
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
    container.appendChild(el("div", { class: "page-header" },
      el("div", {}, el("h2", {}, company.company_name || "Recruiter Dashboard"), el("p", {}, `${company.address || "Campus Partner"} · Status: ${company.status}`)),
      el("div", { class: "row" },
        el("button", { class: "btn", onclick: openCompanyEdit }, icon("building-2", 16), "Edit Company Profile"),
        el("button", { class: "btn primary", onclick: () => navigate("jobs") }, "Manage Jobs")
      )
    ));
    container.appendChild(el("div", { class: "grid grid-kpi" },
      kpiCard("Total Jobs", data.jobs ?? 0),
      kpiCard("Open Jobs", data.open_jobs ?? 0, "#34d399"),
      kpiCard("Total Applicants", data.applicants ?? 0, "#60a5fa"),
      kpiCard("Upcoming Interviews", data.upcoming_interviews ?? 0, "#a78bfa"),
      kpiCard("Completed Interviews", data.completed_interviews ?? 0)
    ));
    container.appendChild(el("div", { class: "card" },
      el("div", { class: "card-title" }, "Company Interviews"),
      renderTable([
        { label: "Candidate", key: "student_name" },
        { label: "Role", key: "job_title" },
        { label: "Interviewer", key: "interviewer_name" },
        { label: "Start", render: (r) => fmtDateTime(r.start_time) },
        { label: "Status", render: (r) => badge(r.status) }
      ], schedRes.data || [], "No interviews yet.")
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
  container.appendChild(el("div", { class: "page-header" },
    el("div", {}, el("h2", {}, "Interviewer Workspace"), el("p", {}, "Confirm assigned interviews and submit candidate evaluations.")),
    el("div", { class: "row" },
      availBtn,
      el("button", { class: "btn primary", onclick: () => navigate("schedules") }, "Open Interview Queue")
    )
  ));
  container.appendChild(el("div", { class: "grid grid-kpi" },
    kpiCard("Upcoming", data.upcoming ?? 0, "#a78bfa"),
    kpiCard("Today", data.today ?? 0, "#60a5fa"),
    kpiCard("Awaiting Confirmation", data.awaiting_confirmation ?? 0, "#fbbf24"),
    kpiCard("Completed", data.completed ?? 0, "#34d399")
  ));
  container.appendChild(el("div", { class: "card" },
    el("div", { class: "card-title" }, "Assigned Interviews"),
    renderTable([
      { label: "Candidate", key: "student_name" },
      { label: "Company / Job", render: (r) => `${r.company_name} · ${r.job_title}` },
      { label: "Time", render: (r) => fmtDateTime(r.start_time) },
      { label: "Room", key: "room_name" },
      { label: "Status", render: (r) => badge(r.status) }
    ], schedRes.data || [], "No interviews assigned.")
  ));
}
