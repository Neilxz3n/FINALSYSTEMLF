const db = require("./config/db");

async function run() {
  try {
    const [users] = await db.query("SELECT id, name, email, role FROM users");
    console.log("REGISTERED USERS:", users);
  } catch (err) {
    console.error("Error reading users:", err);
  } finally {
    process.exit(0);
  }
}

run();
