// Next.js calls this once when the server starts.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.JOBS_ENABLED === "false") return;
    const { startJobs } = await import("./lib/jobs/boss");
    await startJobs().catch((err) => console.error("jobs did not start:", err instanceof Error ? err.message : "unknown"));
  }
}
