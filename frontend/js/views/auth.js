import { api, setToken } from "../api.js";
import { el, icon, toast } from "../ui.js";

export function renderAuth(container, onLogin) {
  let mode = "login"; // login | student | company
  const healthBadge = el("span", { class: "badge" }, "Checking backend...");

  api.get("/health")
    .then((h) => {
      healthBadge.className = "badge green";
      healthBadge.textContent = `API Online · DB: ${h.database}`;
    })
    .catch(() => {
      healthBadge.className = "badge red";
      healthBadge.textContent = "Backend / MySQL Offline";
    });

  const formHost = el("div");
  const errBox = el("div", { class: "alert-box bad hidden" });

  function showErr(msg) {
    errBox.textContent = msg;
    errBox.classList.remove("hidden");
  }

  function renderForm() {
    errBox.classList.add("hidden");
    formHost.innerHTML = "";

    if (mode === "login") {
      const idIn = el("input", { class: "input", name: "identifier", placeholder: "username or email", required: true });
      const pwIn = el("input", { class: "input", name: "password", type: "password", placeholder: "••••••••", required: true });
      const btn = el("button", { class: "btn primary", type: "submit", style: { width: "100%" } }, icon("log-in", 16), "Sign In");

      formHost.appendChild(el("form", {
        onsubmit: async (e) => {
          e.preventDefault();
          errBox.classList.add("hidden");
          btn.disabled = true;
          try {
            const res = await api.post("/auth/login", { identifier: idIn.value.trim(), password: pwIn.value });
            setToken(res.token);
            toast(`Welcome back, ${res.user.username}`, "success");
            onLogin(res.user);
          } catch (err) {
            showErr(err.message);
          } finally {
            btn.disabled = false;
          }
        }
      },
      el("div", { class: "grid", style: { gap: "14px" } },
        el("label", { class: "field" }, "Username or Email", idIn),
        el("label", { class: "field" }, "Password", pwIn),
        btn
      )));
      return;
    }

    if (mode === "student") {
      const f = (name, label, type = "text", req = false, extra = {}) =>
        el("label", { class: "field" }, label, el("input", { class: "input", name, type, required: req, ...extra }));
      const form = el("form", {
        onsubmit: async (e) => {
          e.preventDefault();
          errBox.classList.add("hidden");
          const fd = Object.fromEntries(new FormData(e.target).entries());
          if (fd.semester) fd.semester = Number(fd.semester);
          if (fd.cgpa) fd.cgpa = Number(fd.cgpa);
          try {
            const res = await api.post("/auth/register/student", fd);
            setToken(res.token);
            toast("Student account registered!", "success");
            onLogin(res.user);
          } catch (err) {
            showErr(err.message);
          }
        }
      },
      el("div", { class: "form-grid" },
        f("name", "Full Name", "text", true),
        f("username", "Username", "text", true),
        f("email", "Email", "email", true),
        f("phone", "Phone", "text", false),
        f("department", "Department", "text", false, { placeholder: "Computer Science" }),
        f("semester", "Semester (1-12)", "number", false, { min: 1, max: 12 }),
        f("cgpa", "CGPA (0-10)", "number", false, { min: 0, max: 10, step: "0.01" }),
        f("password", "Password (8+ chars, letter+digit)", "password", true),
        el("div", { class: "full" }, el("button", { class: "btn primary", type: "submit", style: { width: "100%" } }, "Create Student Account"))
      ));
      formHost.appendChild(form);
      return;
    }

    // Company registration
    const f = (name, label, type = "text", req = false) =>
      el("label", { class: "field" }, label, el("input", { class: "input", name, type, required: req }));
    formHost.appendChild(el("form", {
      onsubmit: async (e) => {
        e.preventDefault();
        errBox.classList.add("hidden");
        const fd = Object.fromEntries(new FormData(e.target).entries());
        try {
          const res = await api.post("/auth/register/company", fd);
          setToken(res.token);
          toast(res.message || "Company registered!", "success");
          onLogin(res.user);
        } catch (err) {
          showErr(err.message);
        }
      }
    },
    el("div", { class: "form-grid" },
      f("company_name", "Company Name", "text", true),
      f("username", "Recruiter Username", "text", true),
      f("email", "Corporate Email", "email", true),
      f("phone", "Phone", "text", false),
      el("div", { class: "full" }, f("address", "Location / Address", "text", false)),
      el("div", { class: "full" }, f("password", "Password (8+ chars, letter+digit)", "password", true)),
      el("div", { class: "full" }, el("button", { class: "btn primary", type: "submit", style: { width: "100%" } }, "Register Company"))
    )));
  }

  const tabs = el("div", { class: "tabs" });
  const tabButtons = [
    ["login", "Sign In"],
    ["student", "Student Sign Up"],
    ["company", "Company Sign Up"]
  ].map(([k, lbl]) => {
    const b = el("button", {
      class: `tab-btn ${mode === k ? "active" : ""}`,
      type: "button",
      onclick: () => {
        mode = k;
        tabButtons.forEach((tb, idx) => tb.classList.toggle("active", ["login", "student", "company"][idx] === k));
        renderForm();
      }
    }, lbl);
    return b;
  });
  tabs.append(...tabButtons);
  renderForm();

  container.innerHTML = "";
  container.appendChild(el("div", { class: "auth-wrap" },
    el("section", { class: "auth-left" },
      el("div", { class: "row" },
        el("div", { class: "brand-badge" }, icon("calendar-check", 20)),
        el("div", {}, el("strong", {}, "CampusPlace"), el("div", { class: "small muted" }, "4-Engine Placement & Scheduling Platform"))
      ),
      el("h1", {}, "Conflict-Free ", el("em", {}, "Interview Scheduling"), " Built on E1–E4 Engines."),
      el("p", { class: "muted", style: { maxWidth: "500px" } },
        "Powered by E1 (DSA Merge Sort & Interval Index), E2 (BCNF-verified MySQL DBMS), E3 (OS Deadlock-Free Concurrent Booking), and E4 (Express REST Security)."
      ),
      el("div", { class: "row" }, healthBadge)
    ),
    el("section", { class: "auth-right" },
      el("div", { class: "auth-card" },
        el("h2", { style: { marginBottom: "6px" } }, "Portal Access"),
        el("p", { class: "muted small", style: { marginBottom: "18px" } }, "Sign in with your campus credentials or register a new profile."),
        tabs,
        errBox,
        formHost
      )
    )
  ));
}
