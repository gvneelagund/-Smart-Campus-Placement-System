// Creates a login for the placement office. Usage (from the Smart folder):
//   node scripts/create-admin.js <username> <email> <password> [Admin|PlacementOfficer]
// Password: 8+ characters with a letter and a digit.
require("dotenv").config();
const E1 = require("../E2_Database_Engine");

(async () => {
    const [username, email, password, role = "Admin"] = process.argv.slice(2);
    if (!username || !email || !password) {
        console.error("Usage: node scripts/create-admin.js <username> <email> <password> [Admin|PlacementOfficer]");
        process.exitCode = 1;
        return;
    }
    try {
        const user = await E1.registration.registerStaff({ username, email, role }, password);
        console.log(`Created ${user.role} account "${user.username}". You can now sign in.`);
    } catch (err) {
        console.error(`Could not create the account: ${err.message}`);
        process.exitCode = 1;
    } finally {
        await E1.pool.end();
    }
})();
