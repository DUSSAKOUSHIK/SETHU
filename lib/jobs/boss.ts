// pg-boss: a job queue on the same PostgreSQL database. Started once per server process.
import { PgBoss } from "pg-boss";
import { runDailySnapshots } from "./snapshot";

const QUEUE = "daily-snapshot";

export async function startJobs() {
  const url = process.env.DATABASE_URL;
  if (!url) return;
  const boss = new PgBoss(url);
  boss.on("error", (err) => console.error("job queue error:", err.message));
  await boss.start();
  await boss.createQueue(QUEUE);
  await boss.work(QUEUE, async () => {
    console.log(`daily snapshot: ${await runDailySnapshots()} written`);
  });
  await boss.schedule(QUEUE, "30 0 * * *", null, { tz: "Asia/Kolkata" });
  // Catch up if the server was off at the scheduled time.
  await boss.send(QUEUE, null, { singletonKey: "startup", singletonSeconds: 3600 });
}
