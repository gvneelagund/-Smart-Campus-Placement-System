// Fills an EMPTY database with demo data so every screen has something to show.
//   node scripts/seed.js
// Refuses to run if students, companies or users already exist, so it is safe and idempotent.
// Everything is created through the same engines the application uses (E2 registration, E3 booking).
require("dotenv").config();
const E2 = require("../E2_Database_Engine");

const PASSWORD = process.env.SEED_PASSWORD || "Campus@123";
let seed = 20260101;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };

const COMPANIES = [
    ["Infosys Technologies", "hr@infosys-demo.com", "Bengaluru"],
    ["Tata Consultancy", "campus@tcs-demo.com", "Mumbai"],
    ["Wipro Digital", "talent@wipro-demo.com", "Hyderabad"],
    ["Bosch Engineering", "recruit@bosch-demo.com", "Pune"],
    ["L&T Infotech", "jobs@lnt-demo.com", "Chennai"]
];
const ROLES = ["Software Engineer", "Data Analyst", "Systems Engineer", "Graduate Trainee"];
const ROOMS = [
    ["Interview Room A", "Admin Block, Floor 1", 6, "Interview"],
    ["Interview Room B", "Admin Block, Floor 1", 6, "Interview"],
    ["Interview Room C", "Admin Block, Floor 2", 4, "Interview"],
    ["Seminar Hall", "Main Building", 40, "Group Discussion"],
    ["Online Lab", "CS Block", 12, "Online"]
];

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function workingDay(offset) {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    let left = offset;
    while (left > 0 || d.getDay() === 0 || d.getDay() === 6) {
        if (d.getDay() !== 0 && d.getDay() !== 6) left--;
        d.setDate(d.getDate() + 1);
    }
    return iso(d);
}

(async () => {
    const [[{ n }]] = await E2.pool.query(
        "SELECT (SELECT COUNT(*) FROM students) + (SELECT COUNT(*) FROM companies) + (SELECT COUNT(*) FROM users) AS n"
    );
    if (Number(n) > 0) {
        console.log("Database already contains data; seed skipped (idempotent).");
        return E2.pool.end();
    }

    await E2.registration.registerStaff({ username: "admin", email: "admin@campus.edu", role: "Admin" }, PASSWORD);
    await E2.registration.registerStaff({ username: "officer", email: "officer@campus.edu", role: "PlacementOfficer" }, PASSWORD);

    const companies = [], jobs = [];
    for (const [i, [name, email, city]] of COMPANIES.entries()) {
        const { company } = await E2.registration.registerCompany(
            { company_name: name, email, address: city, phone: `98${10000000 + rnd(89999999)}`, status: "Active" },
            { username: i === 0 ? "recruiter" : `recruiter${i + 1}`, email },
            PASSWORD
        );
        companies.push(company);
        for (let j = 0; j < 2; j++) {
            jobs.push(await E2.jobs.create({
                company_id: company.company_id,
                job_title: `${ROLES[(i + j) % ROLES.length]}`,
                minimum_cgpa: 6 + (j % 2),
                application_deadline: workingDay(20 + j * 5),
                eligibility_criteria: "B.E./B.Tech, no active backlogs",
                description: `Join ${name} as a ${ROLES[(i + j) % ROLES.length]}. Work on real projects with mentorship from senior engineers.`
            }));
        }
    }

    const interviewers = [];
    for (const [i, [name, dept]] of [
        ["Dr. Suresh Menon", "Computer Science"],
        ["Ms. Lakshmi Pillai", "HR"],
        ["Mr. Anand Verma", "Electronics"],
        ["Dr. Farah Khan", "Mechanical"]
    ].entries()) {
        const { interviewer } = await E2.registration.registerInterviewer(
            { name, email: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@campus.edu`, department: dept, username: i === 0 ? "interviewer" : undefined },
            PASSWORD
        );
        interviewers.push(interviewer);
    }

    const rooms = [];
    for (const [room_name, location, capacity, room_type] of ROOMS) {
        rooms.push(await E2.rooms.create({ room_name, location, capacity, room_type }));
    }

    // Single genuine demo student: Kartik Ganiger (SRN: 02FE24BCS169)
    const { student, user } = await E2.registration.registerStudent({
        name: "Kartik Ganiger",
        email: "02fe24bcs169@kletech.ac.in",
        department: "Computer Science",
        semester: 5,
        cgpa: 6.9,
        username: "02FE24BCS169"
    }, PASSWORD);

    console.log(`Seeded: 1 student (${student.name}, username=${user.username}), ${companies.length} companies, ${jobs.length} jobs, ${interviewers.length} interviewers, ${rooms.length} rooms.`);
    console.log(`\nDemo logins (password for all: ${PASSWORD})\n  admin        username: admin\n  officer      username: officer\n  recruiter    username: recruiter\n  interviewer  username: interviewer\n  student      username: ${user.username} (or ${student.email})`);
    await E2.pool.end();
})().catch(async (err) => {
    console.error("Seed failed:", err);
    await E2.pool.end();
    process.exitCode = 1;
});
