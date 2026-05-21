const db = require("./config/db");

async function diagnose() {
  try {
    const [databases] = await db.query("SHOW DATABASES");
    console.log("ALL DATABASES:", databases.map(d => d.Database));

    const [claimsCount] = await db.query("SELECT COUNT(*) as count FROM claims");
    console.log("claims count:", claimsCount[0].count);

    const [foundCount] = await db.query("SELECT COUNT(*) as count FROM found_items");
    console.log("found_items count:", foundCount[0].count);

    const [lostCount] = await db.query("SELECT COUNT(*) as count FROM lost_items");
    console.log("lost_items count:", lostCount[0].count);

    // Print all rows of lost_items & found_items
    const [foundItems] = await db.query("SELECT * FROM found_items");
    console.log("FOUND ITEMS IN DATABASE:", foundItems);
    
    const [lostItems] = await db.query("SELECT * FROM lost_items");
    console.log("LOST ITEMS IN DATABASE:", lostItems);

  } catch (err) {
    console.error("DIAGNOSTIC ERROR:", err);
  } finally {
    process.exit(0);
  }
}

diagnose();
