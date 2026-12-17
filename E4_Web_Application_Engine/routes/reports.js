const express = require("express");
const Q = require("../queries");
const { authorize } = require("../middleware/auth");

const router = express.Router();
router.use(authorize("Admin", "PlacementOfficer"));

router.get("/placements", async (req, res) => res.json(await Q.placementReport()));

// A spreadsheet opens a cell starting with = + - @ as a formula, so a malicious student name like
// "=HYPERLINK(...)" could run when an officer opens the download. Such cells are prefixed with a quote.
function csvCell(value) {
    let s = value === null || value === undefined ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const csvRow = (cells) => cells.map(csvCell).join(",");

router.get("/placements.csv", async (req, res) => {
    const r = await Q.placementReport();
    const lines = [
        "Placement report", csvRow(["Students", r.totals.students]), csvRow(["Placed", r.totals.placed]), csvRow(["Placement rate %", r.totals.placement_rate]), "",
        "By company", csvRow(["Company", "Jobs", "Applications", "Shortlisted", "Selected"]),
        ...r.by_company.map((c) => csvRow([c.company_name, c.jobs, c.applications, c.shortlisted, c.selected])), "",
        "By department", csvRow(["Department", "Students", "Placed", "Rate %"]),
        ...r.by_department.map((d) => csvRow([d.department, d.students, d.placed, d.rate])), "",
        "Selected students", csvRow(["Student", "Email", "Department", "CGPA", "Company", "Job"]),
        ...r.selections.map((s) => csvRow([s.student_name, s.email, s.department, s.cgpa, s.company_name, s.job_title]))
    ];
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="placement-report.csv"');
    res.send(lines.join("\r\n") + "\r\n");
});

module.exports = router;
