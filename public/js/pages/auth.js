
import {
    html, mount, icon, $, $$, post, session,
    toast, setBusy
} from "../core.js";
import { formError } from "../ui.js";

// Login and registration screen.
// Existing API endpoints and authentication logic are preserved.
export function renderAuth(root, onAuthed) {

    const features = [
        ["calendar-check", "Conflict-free interview scheduling"],
        ["shield-check", "Secure role-based access"],
        ["chart-no-axes-combined", "Live placement analytics"]
    ];

    mount(root, html`
        <main class="auth">

            <!-- LEFT: BRAND AND WELCOME SECTION -->
            <section class="auth-hero">

                <div class="auth-brand">
                    <div class="brand-mark">
                        ${icon("graduation-cap")}
                    </div>

                    <div>
                        <strong>Smart Campus</strong>
                        <span>PLACEMENT MANAGEMENT</span>
                    </div>
                </div>

                <div class="auth-hero-content">
                    <div class="auth-eyebrow">
                        <span class="auth-pulse"></span>
                        SMART PLACEMENT PLATFORM
                    </div>

                    <h1>
                        Place students faster with
                        <em>zero scheduling clashes.</em>
                    </h1>

                    <p class="auth-description">
                        Manage applications, companies and interviews
                        in one intelligent platform. Every booking is
                        checked for student, interviewer and room
                        conflicts before confirmation.
                    </p>

                    <div class="auth-features">
                        ${features.map(([ic, title]) => html`
                            <div class="auth-feature">
                                <div class="auth-feature-icon">
                                    ${icon(ic)}
                                </div>
                                <span>${title}</span>
                                <span class="auth-feature-check">
                                    ${icon("check")}
                                </span>
                            </div>
                        `)}
                    </div>
                </div>

                <div class="auth-hero-footer">
                    <span>SMART CAMPUS PLACEMENT SYSTEM</span>
                    <span>INTELLIGENT · SECURE · RELIABLE</span>
                </div>

            </section>

            <!-- RIGHT: LOGIN AND REGISTRATION -->
            <section class="auth-panel">

                <div class="auth-card">

                    <div class="auth-mobile-brand">
                        <div class="brand-mark">
                            ${icon("graduation-cap")}
                        </div>
                        <strong>Smart Campus</strong>
                    </div>

                    <div class="auth-heading">
                        <span class="auth-kicker">YOUR CAMPUS PORTAL</span>
                        <h2>Welcome back</h2>
                        <p>Sign in or create an account to continue.</p>
                    </div>

                    <div class="tabs auth-tabs" role="tablist"
                         aria-label="Account options">

                        <button class="on" data-tab="login"
                                type="button" role="tab"
                                aria-selected="true">
                            ${icon("log-in")}
                            <span>Sign in</span>
                        </button>

                        <button data-tab="student"
                                type="button" role="tab"
                                aria-selected="false">
                            ${icon("graduation-cap")}
                            <span>Student</span>
                        </button>

                        <button data-tab="company"
                                type="button" role="tab"
                                aria-selected="false">
                            ${icon("building-2")}
                            <span>Company</span>
                        </button>

                    </div>

                    <div id="auth-msg" aria-live="polite"></div>

                    <!-- LOGIN FORM -->
                    <form id="login" class="stack auth-form"
                          novalidate>

                        <div class="auth-form-title">
                            <h3>Sign in to your account</h3>
                            <p>Enter your account credentials below.</p>
                        </div>

                        <label class="field">
                            Username or email
                            <div class="auth-input-wrap">
                                ${icon("user-round")}
                                <input class="input"
                                       name="identifier"
                                       placeholder="Enter your username or email"
                                       autocomplete="username"
                                       required>
                            </div>
                        </label>

                        <label class="field">
                            Password
                            <div class="auth-input-wrap">
                                ${icon("lock-keyhole")}
                                <input class="input"
                                       type="password"
                                       name="password"
                                       placeholder="Enter your password"
                                       autocomplete="current-password"
                                       required>
                            </div>
                        </label>

                        <button class="btn primary auth-submit"
                                type="submit">
                            Sign in to dashboard
                            ${icon("arrow-right")}
                        </button>

                        <p class="auth-switch-note">
                            New to Smart Campus?
                            <span>Choose Student or Company above to register.</span>
                        </p>

                    </form>

                    <!-- STUDENT REGISTRATION -->
                    <form id="student"
                          class="stack auth-form hidden"
                          novalidate>

                        <div class="auth-form-title">
                            <h3>Create student account</h3>
                            <p>Register to explore placement opportunities.</p>
                        </div>

                        <div class="form-grid">

                            <label class="field full">
                                Full name *
                                <input class="input"
                                       name="name"
                                       placeholder="Enter your full name"
                                       autocomplete="name"
                                       required>
                            </label>

                            <label class="field full">
                                Email *
                                <input class="input"
                                       type="email"
                                       name="email"
                                       placeholder="Enter your email"
                                       autocomplete="email"
                                       required>
                            </label>

                            <label class="field">
                                Department
                                <input class="input"
                                       name="department"
                                       placeholder="e.g. CSE">
                            </label>

                            <label class="field">
                                Semester
                                <input class="input"
                                       type="number"
                                       name="semester"
                                       min="1" max="12"
                                       placeholder="Semester">
                            </label>

                            <label class="field">
                                CGPA
                                <input class="input"
                                       type="number"
                                       name="cgpa"
                                       min="0" max="10"
                                       step="0.01"
                                       placeholder="e.g. 8.50">
                            </label>

                            <label class="field">
                                Phone
                                <input class="input"
                                       type="tel"
                                       name="phone"
                                       placeholder="Phone number">
                            </label>

                            <label class="field full">
                                Password *
                                <span class="faint small">
                                    8+ characters with a letter and a digit
                                </span>
                                <input class="input"
                                       type="password"
                                       name="password"
                                       autocomplete="new-password"
                                       placeholder="Create a password"
                                       required>
                            </label>

                        </div>

                        <button class="btn primary auth-submit"
                                type="submit">
                            Create student account
                            ${icon("arrow-right")}
                        </button>

                    </form>

                    <!-- COMPANY REGISTRATION -->
                    <form id="company"
                          class="stack auth-form hidden"
                          novalidate>

                        <div class="auth-form-title">
                            <h3>Register your company</h3>
                            <p>Connect with students and campus talent.</p>
                        </div>

                        <div class="form-grid">

                            <label class="field full">
                                Company name *
                                <input class="input"
                                       name="company_name"
                                       placeholder="Enter company name"
                                       required>
                            </label>

                            <label class="field full">
                                Contact email *
                                <input class="input"
                                       type="email"
                                       name="email"
                                       autocomplete="email"
                                       placeholder="Enter company email"
                                       required>
                            </label>

                            <label class="field">
                                Phone
                                <input class="input"
                                       type="tel"
                                       name="phone"
                                       placeholder="Phone number">
                            </label>

                            <label class="field">
                                Address
                                <input class="input"
                                       name="address"
                                       placeholder="Company address">
                            </label>

                            <label class="field full">
                                Password *
                                <span class="faint small">
                                    8+ characters with a letter and a digit
                                </span>
                                <input class="input"
                                       type="password"
                                       name="password"
                                       autocomplete="new-password"
                                       placeholder="Create a password"
                                       required>
                            </label>

                        </div>

                        <p class="auth-review-note">
                            ${icon("info")}
                            New companies are reviewed by the placement
                            office before students can see their jobs.
                        </p>

                        <button class="btn primary auth-submit"
                                type="submit">
                            Register company
                            ${icon("arrow-right")}
                        </button>

                    </form>

                    <div class="auth-bottom">
                        <span>${icon("shield-check")}</span>
                        Secure Smart Campus access
                    </div>

                </div>

            </section>

        </main>
    `);

    // TAB SWITCHING
    const msg = $("#auth-msg", root);

    $$("[data-tab]", root).forEach((button) => {
        button.addEventListener("click", () => {

            $$("[data-tab]", root).forEach((tab) => {
                const active = tab === button;
                tab.classList.toggle("on", active);
                tab.setAttribute("aria-selected", String(active));
            });

            ["login", "student", "company"].forEach((id) => {
                $(`#${id}`, root).classList.toggle(
                    "hidden",
                    id !== button.dataset.tab
                );
            });

            mount(msg, "");
        });
    });

    // EXISTING AUTHENTICATION AND REGISTRATION API LOGIC
    const wire = (id, path, mapBody) => {
        $(`#${id}`, root).addEventListener("submit", async (e) => {

            e.preventDefault();

            const form = e.target;
            const btn = $("button[type=submit]", form);
            const body = {};

            for (const el of form.elements) {
                if (el.name && el.value.trim() !== "") {
                    body[el.name] = el.value.trim();
                }
            }

            setBusy(btn, true);
            mount(msg, "");

            try {
                const res = await post(
                    path,
                    mapBody ? mapBody(body) : body
                );

                session.token = res.token;

                if (res.message) {
                    toast(res.message, "info", 8000);
                }

                onAuthed(res.user);

            } catch (err) {
                mount(msg, formError(err));
                setBusy(btn, false);
            }
        });
    };

    wire("login", "/auth/login");
    wire("student", "/auth/register/student");
    wire("company", "/auth/register/company");
}
