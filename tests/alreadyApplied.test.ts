import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, describeApiError } from "../src/lib/apiErrors.ts";

test("409 already_applied menampilkan pesan backend (perusahaan, tanggal) plus langkah Tolak", () => {
  const body = JSON.stringify({
    code: "already_applied",
    error: "Kamu sudah mengirim lamaran ke Ajaia pada 28 Nov 2026. Lamaran tidak dikirim lagi agar tidak dobel.",
  });
  const text = describeApiError(new ApiError(409, body));
  assert.match(text, /Ajaia pada 28 Nov 2026/);
  assert.match(text, /Tolak persetujuan ini/);
});

test("409 already_applied tanpa pesan backend yang dikenal memakai teks bawaan", () => {
  const body = JSON.stringify({ code: "already_applied", error: "something else" });
  const text = describeApiError(new ApiError(409, body));
  assert.match(text, /sudah pernah mengirim lamaran/);
  assert.doesNotMatch(text, /something else/);
});
