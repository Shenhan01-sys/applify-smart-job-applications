import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyJobChannel, approvalDispatchTarget } from "../src/lib/applyChannel.ts";
import { approveRouteFor, afterApproveText } from "../src/lib/approveOutcome.ts";
import { isSupportedJobSource, isVisibleJob, SUPPORTED_PORTAL_SOURCES } from "../src/lib/jobFilters.ts";
import { platformLabel } from "../src/lib/platforms.ts";

/**
 * REQ-059: Teamtailor dan Manatal (careers-page.com) sebagai sumber lowongan yang bisa dicari dan dilamar. URL di bawah URL nyata
 * dari feed publik dan halaman formulir (GET 3 Des 2026). Aturannya harus sama dengan backend/services/apply-channel.ts
 * (tests/apply-channel-req059.test.ts di repo backend).
 */

const TT_FORM = "https://sdg.teamtailor.com/jobs/8819526-head-of-ai-hub/applications/new";
const MN_FORM = "https://www.careers-page.com/mamikos/job/5WW994R/apply";

test("klasifikasi kanal: Teamtailor dan Manatal ATS publik, agen server lebih dulu, ekstensi cadangan", () => {
  for (const [platform, url] of [
    ["teamtailor", TT_FORM],
    ["manatal", MN_FORM],
    ["other", TT_FORM],
    ["other", MN_FORM],
  ] as const) {
    const c = classifyJobChannel({ platform_source: platform, external_url: url });
    assert.equal(c.channel, "public_ats", `${platform} ${url}`);
    assert.equal(c.autoWorkerSupported, true);
    assert.equal(c.extensionSupported, true);
    assert.equal(c.manualOnly, false);
    assert.equal(approvalDispatchTarget(c), "worker");
    assert.equal(c.badgeTone, "ats");
  }
  const lookalike = classifyJobChannel({ platform_source: "other", external_url: "https://careers-page.com.evil.example/mamikos/job/5WW994R" });
  assert.equal(lookalike.channel, "external_web");
  assert.equal(lookalike.autoWorkerSupported, false);
});

test("teks sesudah Setujui: Teamtailor dan Manatal dikerjakan agen server", () => {
  for (const p of ["teamtailor", "manatal", "TeamTailor"]) {
    assert.equal(approveRouteFor(p), "server_agent", p);
    assert.match(afterApproveText(p), /agen Applify membuka formulir lowongan ini di server/);
  }
});

test("halaman Lowongan menampilkan lowongan Teamtailor dan Manatal yang punya tautan formulir", () => {
  for (const src of ["teamtailor", "manatal"]) {
    assert.equal(isSupportedJobSource(src), true, src);
    assert.equal(isVisibleJob({ status: "active", platform_source: src, external_url: src === "manatal" ? MN_FORM : TT_FORM }), true, src);
    assert.ok((SUPPORTED_PORTAL_SOURCES as readonly string[]).includes(src), src);
  }
});

test("nama sumber di kartu: Teamtailor dan Manatal", () => {
  assert.equal(platformLabel("teamtailor"), "Teamtailor");
  assert.equal(platformLabel("Manatal"), "Manatal");
});

test("pemindai menawarkan dan memilih Teamtailor dan Manatal secara bawaan, id sama dengan nama sumber di backend", () => {
  const scanner = readFileSync(new URL("../src/components/AIJobScanner.tsx", import.meta.url), "utf8");
  assert.match(scanner, /id: 'teamtailor'/);
  assert.match(scanner, /id: 'manatal'/);
  assert.match(scanner, /DEFAULT_PLATFORMS = \[[^\]]*'teamtailor', 'manatal'\]/);
});
