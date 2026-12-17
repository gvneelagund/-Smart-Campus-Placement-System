// DBMS contribution (academic Engine 2). Folder name follows academic Engine 2.
const pool = require("./pool");

module.exports = {
    pool,
    ...require("./transaction"),
    errors: require("./errors"),
    constants: require("./constants"),
    validators: require("./validators"),
    students: require("./studentRepository"),
    companies: require("./companyRepository"),
    jobs: require("./jobRepository"),
    applications: require("./applicationRepository"),
    interviewers: require("./interviewerRepository"),
    rooms: require("./roomRepository"),
    users: require("./userRepository"),
    schedules: require("./scheduleRepository"),
    alternativeSlots: require("./alternativeSlotRepository"),
    conflictLog: require("./conflictLogRepository"),
    notifications: require("./notificationRepository"),
    registration: require("./registrationService"),
    stats: require("./statsRepository")
};
