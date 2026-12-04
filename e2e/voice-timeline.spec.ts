// Voice consent, recording, read-back and the Timeline. The voice reply is stubbed, so no paid call is made.
import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.use({
  permissions: ["microphone"],
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});

test.beforeEach(async ({ page }) => {
  const email = `e2e-${randomUUID()}@example.test`;
  const r = await page.request.post("/api/auth/signup", {
    data: { name: "E2E parent", email, password: "E2e-test-pass-1", language: "en", consent: true },
  });
  expect(r.status()).toBe(201);
  await page.request.post("/api/children", { data: { firstName: "Meera" } });
});

test.afterEach(async ({ page }) => {
  await page.request.delete("/api/me", { data: { confirm: true } });
});

test("asks for voice consent, records, reads back unclear words; consent can be withdrawn", async ({ page }) => {
  await page.route("**/api/chat/voice", (route) =>
    route.fulfill({ contentType: "text/event-stream", body: 'event: readback\ndata: {"text":"He played outside"}\n\n' }),
  );
  await page.goto("/chat");
  const mic = page.getByRole("button", { name: "Record a voice note" });
  test.skip((await mic.count()) === 0, "ELEVEN_API_KEY is not set");
  await mic.click();
  await page.getByRole("button", { name: "I agree" }).click();
  const stop = page.getByRole("button", { name: "Stop and send" });
  await expect(stop).toContainText("1s");
  await stop.click();
  const box = page.getByRole("textbox", { name: /Check the words/ });
  await expect(box).toHaveValue("He played outside");
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(box).toHaveCount(0);

  await page.goto("/settings");
  await page.getByRole("button", { name: "Turn voice off" }).click();
  await expect(page.getByText("Voice is off.")).toBeVisible();
});

test("the Timeline shows what was logged", async ({ page }) => {
  await page.goto("/timeline");
  await expect(page.getByText("Nothing logged yet")).toBeVisible();
  const child = (await (await page.request.get("/api/children")).json()).children[0];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  await page.request.post("/api/track/entries", {
    data: { childId: child.id, clientMessageId: randomUUID(), newBehaviour: { name: "Tantrums", area: "emotions", direction: "want_less" }, date: today, count: 3 },
  });
  await page.reload();
  await expect(page.getByText("Tantrums ×3")).toBeVisible();
});
