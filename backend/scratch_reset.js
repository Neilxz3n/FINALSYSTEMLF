const db = require("./config/db");
const bcrypt = require("bcryptjs");

async function run() {
  try {
    const hashed = await bcrypt.hash("password123", 10);
    await db.query("UPDATE users SET password = ? WHERE email IN (?, ?)", [
      hashed,
      "testuser@example.com",
      "marjunamitgwapo@gmail.com"
    ]);
    console.log("Passwords for testuser@example.com and marjunamitgwapo@gmail.com reset successfully!");
  } catch (err) {
    console.error("Error resetting passwords:", err);
  } finally {
    process.exit(0);
  }
}

run();
