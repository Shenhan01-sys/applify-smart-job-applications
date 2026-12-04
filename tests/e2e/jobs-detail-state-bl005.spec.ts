import { readFileSync } from "node:fs";
import { expect, test } from "./helpers/test";
import type { Page } from "@playwright/test";

const fixture = JSON.parse(readFileSync(new URL("../fixtures/dealls-detail-state-bl005.json", import.meta.url), "utf8")) as
  typeof import("../fixtures/dealls-detail-state-bl005.json");
const [dexa, bitHealth] = fixture.jobs;
const skills = ["PHP", "JavaScript", "MySQL", "Java", "SQL", "PostgreSQL"];
const cards = (app: Page) => app.getByRole("list", { name: "Daftar lowongan" }).getByRole("listitem");
const cardFor = (app: Page, title: string) => cards(app).filter({ has: app.getByRole("heading", { name: title, exact: true }) });

async function serveJobs(app: Page, jobs: object[]) {
  await app.route("**/mock-supabase/rest/v1/jobs?*", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    // Skema lama hanya boleh menerima select("*"), tanpa nama kolom baru dalam kueri.
    const url = new URL(route.request().url());
    expect(url.searchParams.get("select")).toBe("*");
    expect(url.searchParams.has("detail_state")).toBe(false);
    await route.fulfill({ json: jobs });
  });
}

test("BL-005: kedua kartu menunggu detail lalu menunjukkan skor setelah detail diterima", async ({ app, backend }) => {
  backend.state.userSkills = skills.map((name) => ({ name }));
  await serveJobs(app, fixture.jobs.map(({ summary }) => ({ ...summary, detail_state: "pending" })));

  for (const { summary, detail } of fixture.jobs) {
    await app.route(`**/mock-api/api/jobs/${summary.id}/enrich`, (route) =>
      route.fulfill({ json: { job: { ...summary, ...detail, detail_state: "complete" }, enriched: true } }),
    );
    await app.route(`**/mock-api/api/jobs/${summary.id}/salary-benchmark`, (route) => route.fulfill({ json: null }));
  }

  await app.goto("/jobs");
  await expect(cards(app)).toHaveCount(2);
  for (const [entry, score, caption] of [[dexa, "80%", "4 dari 5 skill cocok"], [bitHealth, "29%", "2 dari 7 skill cocok"]] as const) {
    const card = cardFor(app, entry.summary.title);
    await expect(card.getByRole("status").filter({ hasText: "Skor menunggu detail" })).toBeVisible();
    await expect(card.getByText(/^(0%|—|Cocok)$/)).toHaveCount(0);
    await card.getByRole("button", { name: "Lihat detail", exact: true }).click();
    await expect(card.getByText(score, { exact: true })).toBeVisible();
    await expect(card.getByText(caption, { exact: true })).toBeVisible();
    await expect(card.getByText("Skor menunggu detail", { exact: true })).toHaveCount(0);
  }
});

test("BL-005: skema lama dan status unavailable memakai tampilan lama", async ({ app, backend }) => {
  backend.state.userSkills = skills.map((name) => ({ name }));
  await serveJobs(app, [dexa.summary, { ...bitHealth.summary, detail_state: "pending" }]);
  await app.route(`**/mock-api/api/jobs/${bitHealth.summary.id}/enrich`, (route) =>
    route.fulfill({ json: { job: { ...bitHealth.summary, detail_state: "unavailable" }, enriched: false, reason: "detail tidak ditemukan" } }),
  );
  await app.route(`**/mock-api/api/jobs/${bitHealth.summary.id}/salary-benchmark`, (route) => route.fulfill({ json: null }));
  await app.goto("/jobs");
  await expect(cards(app)).toHaveCount(2);
  await expect(cardFor(app, dexa.summary.title).getByText("0%", { exact: true })).toBeVisible();
  const analyst = cardFor(app, bitHealth.summary.title);
  await expect(analyst.getByText("Skor menunggu detail")).toBeVisible();
  await analyst.getByRole("button", { name: "Lihat detail", exact: true }).click();
  await expect(analyst.getByText("—", { exact: true })).toBeVisible();
  await expect(analyst.getByText("Skill yang diminta lowongan ini belum terbaca")).toBeVisible();
  await expect(app.getByText("Skor menunggu detail", { exact: true })).toHaveCount(0);
});
