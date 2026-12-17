import { api, ApiError } from "../api.js";
import { el, badge, fmtDateTime, renderTable, openModal, confirmDialog, toast, icon } from "../ui.js";

function toDateTimeStr(dateVal, timeVal) {
  return `${dateVal} ${timeVal}:00`;
}

export async function renderScheduler(container) {
  container.innerHTML = "";
  container.appendChild(el("div", { class: "card muted" }, "Loading scheduling workbench..."));

  const fd = await api.get("/schedules/form-data");
  const applications = fd.applications || [];
  const interviewers = fd.interviewers || [];
  const rooms = fd.rooms || [];

  const today = new Date();
  today.setDate(today.getDate() + 1);
  while (today.getDay() === 0 || today.getDay() === 6) today.setDate(today.getDate() + 1);
  const defaultDate = today.toISOString().slice(0, 10);

  const appSel = el("select", { class: "input" },
    applications.map((a) => el("option", { value: a.application_id }, `#${a.application_id} · ${a.student_name} (${a.company_name} — ${a.job_title}) [${a.status}]`))
  );
  const ivSel = el("select", { class: "input" },
    interviewers.map((i) => el("option", { value: i.interviewer_id }, `${i.name} (${i.department || "Panel"})`))
  );
  const roomSel = el("select", { class: "input" },
    rooms.map((r) => el("option", { value: r.room_id }, `${r.room_name} (${r.room_type || "Room"}, cap ${r.capacity || "—"})`))
  );
  const dateIn = el("input", { class: "input", type: "date", value: defaultDate, required: true });
  const startIn = el("input", { class: "input", type: "time", value: "10:00", required: true });
  const endIn = el("input", { class: "input", type: "time", value: "11:00", required: true });
  const typeSel = el("select", { class: "input" },
    ["Technical", "HR", "Managerial", "Aptitude", "Group Discussion"].map((t) => el("option", { value: t }, t))
  );

  const inspector = el("div", { class: "card" },
    el("div", { class: "card-title" }, icon("cpu", 17), "E1 DSA Conflict & Alternative Inspector"),
    el("p", { class: "muted" }, "Run an availability check or attempt a concurrent booking to inspect E1 interval overlaps and ranked alternative slots.")
  );

  function getPayload() {
    return {
      application_id: Number(appSel.value),
      interviewer_id: Number(ivSel.value),
      room_id: Number(roomSel.value),
      start_time: toDateTimeStr(dateIn.value, startIn.value),
      end_time: toDateTimeStr(dateIn.value, endIn.value),
      interview_type: typeSel.value
    };
  }

  function applyAltToForm(alt) {
    roomSel.value = String(alt.room_id);
    dateIn.value = alt.start_time.slice(0, 10);
    startIn.value = alt.start_time.slice(11, 16);
    endIn.value = alt.end_time.slice(11, 16);
    toast(`Loaded Rank #${alt.rank} (${alt.room_name} @ ${alt.start_time.slice(11, 16)})`, "info");
  }

  function renderAnalysis({ available, conflicts = [], problems = [], alternatives = [], bookedSchedule = null }) {
    inspector.innerHTML = "";
    inspector.appendChild(el("div", { class: "card-title" }, icon("cpu", 17), "E1 DSA & E3 OS Execution Result"));

    if (bookedSchedule) {
      inspector.appendChild(el("div", { class: "alert-box ok" },
        el("strong", {}, `Booking Confirmed (#${bookedSchedule.schedule_id})`),
        el("div", { class: "small muted", style: { marginTop: "4px" } },
          `${bookedSchedule.student_name} with ${bookedSchedule.interviewer_name} in ${bookedSchedule.room_name} (${fmtDateTime(bookedSchedule.start_time)} – ${fmtDateTime(bookedSchedule.end_time).slice(11, 16)})`
        )
      ));
      return;
    }

    if (available) {
      inspector.appendChild(el("div", { class: "alert-box ok" },
        el("strong", {}, "Slot Available (No Conflicts Detected)"),
        el("div", { class: "small muted", style: { marginTop: "4px" } }, "E1 IntervalIndex confirmed student, interviewer, and room are free. Click 'Confirm & Book (E3 OS)' to reserve transactionally.")
      ));
      return;
    }

    inspector.appendChild(el("div", { class: "alert-box bad" },
      el("strong", {}, `Conflicts / Issues Detected (${conflicts.length + problems.length})`),
      ...problems.map((p) => el("div", { class: "conflict-item" }, el("strong", {}, p.type), `: ${p.message}`)),
      ...conflicts.map((c) => el("div", { class: "conflict-item" },
        el("div", { class: "row", style: { justifyContent: "space-between", marginBottom: "4px" } },
          el("span", {}, el("strong", {}, c.type.toUpperCase()), " Conflict"),
          c.overlap_type ? badge(c.overlap_type) : null
        ),
        el("div", {}, c.message),
        c.overlap_minutes ? el("div", { class: "small muted" }, `Overlap duration: ${c.overlap_minutes} min`) : null
      ))
    ));

    if (alternatives.length) {
      inspector.appendChild(el("div", { class: "card-title", style: { marginTop: "16px" } }, icon("sparkles", 16), `Ranked Alternative Slots (Merge Sort, ${alternatives.length})`));
      for (const alt of alternatives) {
        inspector.appendChild(el("div", { class: "alt-card" },
          el("div", { class: "alt-rank" }, alt.rank),
          el("div", { style: { flex: 1 } },
            el("div", {}, el("strong", {}, alt.room_name), " · ", el("span", { class: "mono" }, `${alt.start_time.slice(0, 16)} → ${alt.end_time.slice(11, 16)}`)),
            el("div", { class: "small muted" }, `${alt.reason} · Penalty score: ${alt.score}`)
          ),
          el("button", { class: "btn sm", type: "button", onclick: () => applyAltToForm(alt) }, "Use Slot"),
          el("button", {
            class: "btn sm primary",
            type: "button",
            onclick: async () => {
              try {
                const payload = { ...getPayload(), room_id: alt.room_id, start_time: alt.start_time, end_time: alt.end_time };
                const s = await api.post("/schedules", payload);
                toast(`Booked #${s.schedule_id}!`, "success");
                renderAnalysis({ available: true, bookedSchedule: s });
              } catch (err) {
                toast(err.message, "error");
              }
            }
          }, "Book Now")
        ));
      }
    }
  }

  const checkBtn = el("button", {
    class: "btn",
    type: "button",
    onclick: async () => {
      if (!applications.length) return toast("No applications available to schedule", "error");
      checkBtn.disabled = true;
      try {
        const res = await api.post("/schedules/check", getPayload());
        renderAnalysis(res);
      } catch (err) {
        toast(err.message, "error");
      } finally {
        checkBtn.disabled = false;
      }
    }
  }, icon("search", 16), "Check Availability (E1 DSA)");

  const bookBtn = el("button", {
    class: "btn primary",
    type: "submit"
  }, icon("lock", 16), "Confirm & Book (E3 OS)");

  const formCard = el("form", {
    class: "card",
    onsubmit: async (e) => {
      e.preventDefault();
      if (!applications.length) return toast("No applications available to schedule", "error");
      bookBtn.disabled = true;
      try {
        const s = await api.post("/schedules", getPayload());
        toast(`Interview #${s.schedule_id} booked transactionally!`, "success");
        renderAnalysis({ available: true, bookedSchedule: s });
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          toast("Booking conflict detected — see E1 alternatives", "error");
          renderAnalysis({ available: false, conflicts: err.conflicts, problems: err.problems, alternatives: err.alternatives });
        } else {
          toast(err.message, "error");
        }
      } finally {
        bookBtn.disabled = false;
      }
    }
  },
  el("div", { class: "card-title" }, icon("calendar-plus", 17), "Schedule Interview Request"),
  el("div", { class: "form-grid" },
    el("label", { class: "field full" }, "Application", appSel),
    el("label", { class: "field full" }, "Interviewer", ivSel),
    el("label", { class: "field full" }, "Room", roomSel),
    el("label", { class: "field" }, "Date", dateIn),
    el("label", { class: "field" }, "Interview Type", typeSel),
    el("label", { class: "field" }, "Start Time", startIn),
    el("label", { class: "field" }, "End Time", endIn),
    el("div", { class: "full row", style: { marginTop: "6px" } }, checkBtn, bookBtn)
  ));

  function openBatchModal() {
    if (!applications.length || !interviewers.length || !rooms.length) {
      return toast("Need at least one application, active interviewer, and available room", "error");
    }
    const modeSel = el("select", { class: "input", style: { width: "180px" } },
      el("option", { value: "ordered" }, "Ordered (sequential)"),
      el("option", { value: "parallel" }, "Parallel (concurrent E3)")
    );
    const rowsHost = el("div", { class: "grid", style: { gap: "10px", marginTop: "12px" } });
    const resultHost = el("div", { style: { marginTop: "14px" } });
    const batchRows = [];

    function addRow() {
      const aS = el("select", { class: "input" }, applications.map((a) => el("option", { value: a.application_id }, `#${a.application_id} ${a.student_name}`)));
      const iS = el("select", { class: "input" }, interviewers.map((i) => el("option", { value: i.interviewer_id }, i.name)));
      const rS = el("select", { class: "input" }, rooms.map((r) => el("option", { value: r.room_id }, r.room_name)));
      const tS = el("select", { class: "input" }, ["Technical", "HR", "Managerial", "Aptitude", "Group Discussion"].map((t) => el("option", { value: t }, t)));
      const dI = el("input", { class: "input", type: "date", value: defaultDate, required: true });
      const sI = el("input", { class: "input", type: "time", value: "10:00", required: true });
      const eI = el("input", { class: "input", type: "time", value: "11:00", required: true });
      const rowObj = { aS, iS, rS, tS, dI, sI, eI, wrap: null };
      const removeBtn = el("button", {
        class: "btn sm danger",
        type: "button",
        onclick: () => {
          if (batchRows.length <= 1) return toast("At least one row is required", "error");
          const idx = batchRows.indexOf(rowObj);
          if (idx >= 0) batchRows.splice(idx, 1);
          rowObj.wrap.remove();
        }
      }, "Remove Row");
      const wrap = el("div", { class: "card", style: { padding: "12px" } },
        el("div", { class: "row", style: { justifyContent: "space-between", marginBottom: "8px" } },
          el("strong", { class: "small" }, "Batch Item"),
          removeBtn
        ),
        el("div", { class: "form-grid" },
          el("label", { class: "field" }, "Application", aS),
          el("label", { class: "field" }, "Interviewer", iS),
          el("label", { class: "field" }, "Room", rS),
          el("label", { class: "field" }, "Interview Type", tS),
          el("label", { class: "field" }, "Date", dI),
          el("div", { class: "row", style: { gap: "8px" } },
            el("label", { class: "field", style: { flex: 1 } }, "Start", sI),
            el("label", { class: "field", style: { flex: 1 } }, "End", eI)
          )
        )
      );
      rowObj.wrap = wrap;
      batchRows.push(rowObj);
      rowsHost.appendChild(wrap);
    }
    addRow();

    openModal({
      title: "Batch Interview Scheduling (E1 + E3)",
      body: el("div", {},
        el("div", { class: "row", style: { justifyContent: "space-between" } },
          el("label", { class: "field" }, "Execution Mode", modeSel),
          el("button", { class: "btn sm", type: "button", onclick: addRow }, icon("plus", 14), "Add Row")
        ),
        rowsHost,
        resultHost
      ),
      footer: (close) => [
        el("button", { class: "btn", type: "button", onclick: close }, "Close"),
        el("button", {
          class: "btn primary",
          type: "button",
          onclick: async () => {
            const requests = [];
            for (let idx = 0; idx < batchRows.length; idx++) {
              const b = batchRows[idx];
              if (!b.dI.value || !b.sI.value || !b.eI.value) {
                return toast(`Row #${idx + 1}: date, start time, and end time are required`, "error");
              }
              if (b.eI.value <= b.sI.value) {
                return toast(`Row #${idx + 1}: end time must be after start time`, "error");
              }
              requests.push({
                application_id: Number(b.aS.value),
                interviewer_id: Number(b.iS.value),
                room_id: Number(b.rS.value),
                start_time: toDateTimeStr(b.dI.value, b.sI.value),
                end_time: toDateTimeStr(b.dI.value, b.eI.value),
                interview_type: b.tS.value
              });
            }
            try {
              const out = await api.post("/schedules/batch", { requests, mode: modeSel.value });
              resultHost.innerHTML = "";
              resultHost.appendChild(el("div", { class: "alert-box ok" },
                el("strong", {}, `Batch Summary: ${out.summary?.booked ?? 0} booked, ${out.summary?.conflicts ?? 0} conflicts, ${out.summary?.invalid ?? 0} invalid`)
              ));
              for (const r of out.results || []) {
                resultHost.appendChild(el("div", { class: "small", style: { padding: "4px 0" } },
                  `Row #${r.index + 1}: `, badge(r.status), r.schedule ? ` Schedule #${r.schedule.schedule_id}` : ` ${r.error?.message || r.error || ""}`
                ));
              }
              toast("Batch scheduling finished", "success");
            } catch (err) { toast(err.message, "error"); }
          }
        }, "Run Batch Booking")
      ]
    });
  }

  container.innerHTML = "";
  container.appendChild(el("div", { class: "page-header" },
    el("div", {},
      el("h2", {}, "Interview Scheduler"),
      el("p", {}, "E1 checks interval conflicts & ranks alternatives; E3 locks resources & commits atomically via E2.")
    ),
    el("button", { class: "btn", type: "button", onclick: openBatchModal }, icon("layers", 16), "Batch Schedule")
  ));
  container.appendChild(el("div", { class: "grid grid-sched" }, formCard, inspector));
}

export async function renderSchedulesList(container, user) {
  const isStaff = user.role === "Admin" || user.role === "PlacementOfficer";
  const isInterviewer = user.role === "Interviewer";

  const statusSel = el("select", { class: "input", style: { width: "160px" }, onchange: () => load() },
    el("option", { value: "" }, "All Statuses"),
    ["Scheduled", "Confirmed", "Completed", "Cancelled", "No Show", "Rejected"].map((s) => el("option", { value: s }, s))
  );
  const fromIn = el("input", { class: "input", type: "date", title: "From date", style: { width: "155px" }, onchange: () => load() });
  const toIn = el("input", { class: "input", type: "date", title: "To date", style: { width: "155px" }, onchange: () => load() });

  let stuSel = null, ivSel = null, coSel = null;
  if (isStaff) {
    const [stus, ivs, cos] = await Promise.all([
      api.get("/students?limit=100"),
      api.get("/interviewers?limit=100"),
      api.get("/companies?limit=100")
    ]);
    stuSel = el("select", { class: "input", style: { width: "170px" }, onchange: () => load() },
      el("option", { value: "" }, "All Students"),
      (stus.data || []).map((s) => el("option", { value: s.student_id }, s.name))
    );
    ivSel = el("select", { class: "input", style: { width: "170px" }, onchange: () => load() },
      el("option", { value: "" }, "All Interviewers"),
      (ivs.data || []).map((i) => el("option", { value: i.interviewer_id }, i.name))
    );
    coSel = el("select", { class: "input", style: { width: "170px" }, onchange: () => load() },
      el("option", { value: "" }, "All Companies"),
      (cos.data || []).map((c) => el("option", { value: c.company_id }, c.company_name))
    );
  }

  const resetBtn = el("button", {
    class: "btn sm",
    type: "button",
    onclick: () => {
      statusSel.value = "";
      fromIn.value = "";
      toIn.value = "";
      if (stuSel) stuSel.value = "";
      if (ivSel) ivSel.value = "";
      if (coSel) coSel.value = "";
      load();
    }
  }, "Reset Filters");

  const tableHost = el("div");

  async function openDetails(s) {
    const bodyHost = el("div", { class: "muted" }, "Loading schedule details...");
    openModal({ title: `Schedule #${s.schedule_id} Details`, body: bodyHost });
    try {
      const [detail, altsRes] = await Promise.all([
        api.get(`/schedules/${s.schedule_id}`),
        isStaff ? api.get(`/schedules/${s.schedule_id}/alternatives`).catch(() => ({ data: [] })) : Promise.resolve(null)
      ]);
      const alts = altsRes?.data || [];
      const rowItem = (lbl, val) => el("div", { class: "row", style: { justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid var(--border)" } },
        el("span", { class: "muted small" }, lbl),
        el("span", { style: { textAlign: "right" } }, val ?? "—")
      );
      bodyHost.innerHTML = "";
      bodyHost.append(
        rowItem("Student", `${detail.student_name || "—"} (${detail.student_email || "—"})`),
        rowItem("Company & Role", `${detail.company_name || "—"} · ${detail.job_title || "—"}`),
        rowItem("Interviewer", detail.interviewer_name),
        rowItem("Room", detail.room_name),
        rowItem("Date & Time", `${fmtDateTime(detail.start_time)} → ${fmtDateTime(detail.end_time).slice(11, 16)}`),
        rowItem("Interview Type", detail.interview_type),
        rowItem("Status", badge(detail.status))
      );

      if (user.role !== "Student") {
        bodyHost.append(
          el("div", { class: "card-title", style: { marginTop: "14px" } }, "Evaluation"),
          rowItem("Result", detail.result ? badge(detail.result) : "Pending"),
          rowItem("Rating", detail.rating != null ? `${detail.rating} / 5` : "—"),
          el("div", { class: "small muted", style: { paddingTop: "8px" } }, detail.feedback || "No feedback recorded yet.")
        );
      }

      if (isStaff) {
        bodyHost.append(el("div", { class: "card-title", style: { marginTop: "16px" } }, `Saved Alternative Slots (${alts.length})`));
        if (!alts.length) {
          bodyHost.appendChild(el("div", { class: "small muted" }, "No saved alternative slots for this schedule."));
        } else {
          for (const a of alts) {
            bodyHost.appendChild(el("div", { class: "alt-card" },
              el("div", { style: { flex: 1 } },
                el("div", {}, el("strong", {}, a.room_name || `Room #${a.suggested_room_id}`), " · ", fmtDateTime(a.suggested_start_time)),
                el("div", { class: "small muted" }, `End: ${fmtDateTime(a.suggested_end_time).slice(11, 16)}`)
              ),
              badge(a.recommendation_status)
            ));
          }
        }
      }
    } catch (err) {
      bodyHost.innerHTML = "";
      bodyHost.appendChild(el("div", { class: "alert-box bad" }, err.message));
    }
  }

  function openReschedule(s) {
    const dIn = el("input", { class: "input", type: "date", value: String(s.start_time).slice(0, 10), required: true });
    const stIn = el("input", { class: "input", type: "time", value: String(s.start_time).slice(11, 16), required: true });
    const enIn = el("input", { class: "input", type: "time", value: String(s.end_time).slice(11, 16), required: true });
    const altHost = el("div", { style: { marginTop: "14px" } });

    openModal({
      title: `Reschedule #${s.schedule_id} (${s.student_name})`,
      body: el("div", {},
        el("div", { class: "form-grid" },
          el("label", { class: "field full" }, "New Date", dIn),
          el("label", { class: "field" }, "Start Time", stIn),
          el("label", { class: "field" }, "End Time", enIn)
        ),
        el("div", { class: "row", style: { marginTop: "12px" } },
          el("button", {
            class: "btn sm",
            type: "button",
            onclick: async () => {
              altHost.textContent = "Generating E1 alternatives...";
              try {
                const res = await api.post(`/schedules/${s.schedule_id}/alternatives/generate`, {});
                altHost.innerHTML = "";
                if (!res.data?.length) { altHost.textContent = "No alternative slots found."; return; }
                for (const a of res.data) {
                  altHost.appendChild(el("div", { class: "alt-card" },
                    el("div", { class: "alt-rank" }, a.rank),
                    el("div", { style: { flex: 1 } },
                      el("div", {}, el("strong", {}, a.room_name), " · ", fmtDateTime(a.start_time)),
                      el("div", { class: "small muted" }, a.reason)
                    ),
                    el("button", {
                      class: "btn sm primary",
                      type: "button",
                      onclick: async () => {
                        await api.post(`/schedules/${s.schedule_id}/alternatives/${a.alternative_id}/accept`, {});
                        toast("Alternative accepted and rescheduled!", "success");
                        document.getElementById("modal-root").innerHTML = "";
                        load();
                      }
                    }, "Accept")
                  ));
                }
              } catch (err) {
                altHost.textContent = err.message;
              }
            }
          }, "Generate E1 Alternatives")
        ),
        altHost
      ),
      footer: (close) => [
        el("button", { class: "btn", type: "button", onclick: close }, "Cancel"),
        el("button", {
          class: "btn primary",
          type: "button",
          onclick: async () => {
            try {
              await api.patch(`/schedules/${s.schedule_id}/reschedule`, {
                start_time: toDateTimeStr(dIn.value, stIn.value),
                end_time: toDateTimeStr(dIn.value, enIn.value)
              });
              toast("Schedule updated via E3!", "success");
              close();
              load();
            } catch (err) {
              toast(err.message, "error");
            }
          }
        }, "Save Reschedule")
      ]
    });
  }

  function openFeedback(s) {
    const resSel = el("select", { class: "input" }, ["Pass", "Fail", "On Hold"].map((v) => el("option", { value: v }, v)));
    const ratIn = el("input", { class: "input", type: "number", min: 1, max: 5, value: 4, required: true });
    const fbIn = el("textarea", { class: "input", placeholder: "Technical & communication assessment..." });
    openModal({
      title: `Evaluation Feedback — ${s.student_name}`,
      body: el("div", { class: "form-grid" },
        el("label", { class: "field" }, "Result", resSel),
        el("label", { class: "field" }, "Rating (1-5)", ratIn),
        el("label", { class: "field full" }, "Feedback", fbIn)
      ),
      footer: (close) => [
        el("button", { class: "btn", type: "button", onclick: close }, "Cancel"),
        el("button", {
          class: "btn primary",
          type: "button",
          onclick: async () => {
            try {
              await api.post(`/schedules/${s.schedule_id}/feedback`, {
                result: resSel.value, rating: Number(ratIn.value), feedback: fbIn.value
              });
              toast("Evaluation recorded!", "success");
              close();
              load();
            } catch (err) {
              toast(err.message, "error");
            }
          }
        }, "Submit Evaluation")
      ]
    });
  }

  async function changeStatus(s, status) {
    try {
      await api.patch(`/schedules/${s.schedule_id}/status`, { status });
      toast(`Schedule #${s.schedule_id} marked ${status}`, "success");
      load();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function load() {
    const sp = new URLSearchParams();
    if (statusSel.value) sp.set("status", statusSel.value);
    if (fromIn.value) sp.set("from", `${fromIn.value} 00:00:00`);
    if (toIn.value) sp.set("to", `${toIn.value} 23:59:59`);
    if (stuSel && stuSel.value) sp.set("student_id", stuSel.value);
    if (ivSel && ivSel.value) sp.set("interviewer_id", ivSel.value);
    if (coSel && coSel.value) sp.set("company_id", coSel.value);
    const qs = sp.toString() ? `?${sp.toString()}` : "";
    const res = await api.get(`/schedules${qs}`);
    const cols = [
      { label: "ID", render: (r) => `#${r.schedule_id}` },
      { label: "Student", render: (r) => el("div", {}, el("strong", {}, r.student_name), el("div", { class: "small muted" }, `${r.company_name} · ${r.job_title}`)) },
      { label: "Interviewer", key: "interviewer_name" },
      { label: "Room", key: "room_name" },
      { label: "Slot", render: (r) => el("span", { class: "mono" }, `${fmtDateTime(r.start_time)}–${fmtDateTime(r.end_time).slice(11, 16)}`) },
      { label: "Type", key: "interview_type" },
      { label: "Status", render: (r) => badge(r.status) },
      {
        label: "Actions",
        class: "actions",
        render: (r) => {
          const btns = [
            el("button", { class: "btn sm", onclick: () => openDetails(r) }, "Details")
          ];
          if ((isStaff || isInterviewer) && r.status === "Scheduled") {
            btns.push(el("button", { class: "btn sm success", onclick: () => changeStatus(r, "Confirmed") }, "Confirm"));
          }
          if ((isStaff || isInterviewer) && ["Scheduled", "Confirmed"].includes(r.status)) {
            btns.push(el("button", { class: "btn sm", onclick: () => openFeedback(r) }, "Evaluate"));
          }
          if (isStaff && ["Scheduled", "Confirmed"].includes(r.status)) {
            btns.push(el("button", { class: "btn sm", onclick: () => openReschedule(r) }, "Reschedule"));
            btns.push(el("button", {
              class: "btn sm danger",
              onclick: () => confirmDialog({
                title: `Cancel Interview #${r.schedule_id}`,
                message: `Are you sure you want to cancel ${r.student_name}'s interview (${fmtDateTime(r.start_time)})? This will free the room, interviewer, and student slot.`,
                confirmLabel: "Cancel Interview",
                onConfirm: () => changeStatus(r, "Cancelled")
              })
            }, "Cancel"));
          }
          return el("div", { class: "row", style: { justifyContent: "flex-end" } }, btns);
        }
      }
    ];
    tableHost.innerHTML = "";
    tableHost.appendChild(renderTable(cols, res.data || [], "No interview schedules found."));
  }

  container.innerHTML = "";
  container.appendChild(el("div", { class: "page-header" },
    el("div", {}, el("h2", {}, "Interview Schedules"), el("p", {}, "Manage bookings, rescheduling, status transitions, and evaluations."))
  ));
  container.appendChild(el("div", { class: "toolbar" }, statusSel, fromIn, toIn, stuSel, ivSel, coSel, resetBtn));
  container.appendChild(tableHost);
  await load();
}
