import { test } from "node:test";
import assert from "node:assert/strict";
import { CODING_PROMPT, CODING_TERMS, applyCodingVocabulary } from "./voice-vocab.js";

test("coding vocabulary loads terms from the keyboard dictionary", () => {
  assert.ok(CODING_TERMS.length > 500);
  assert.ok(CODING_TERMS.includes("docker"));
  assert.ok(CODING_TERMS.includes("ngoding"));
  assert.ok(CODING_PROMPT.includes("Kubernetes"));
});

test("applyCodingVocabulary joins split coding keywords", () => {
  assert.equal(
    applyCodingVocabulary("pakai git hub dan type script lalu deploy docker file"),
    "pakai GitHub dan TypeScript lalu deploy Dockerfile",
  );
  assert.equal(applyCodingVocabulary("buka node js terus next js"), "buka Node.js terus Next.js");
  assert.equal(applyCodingVocabulary("post gres sama mongo db"), "Postgres sama MongoDB");
});

test("applyCodingVocabulary canonicalizes keyword spelling", () => {
  assert.equal(applyCodingVocabulary("panggil api lewat https"), "panggil API lewat HTTPS");
  assert.equal(applyCodingVocabulary("commit ke github pakai docker"), "commit ke GitHub pakai Docker");
});

test("applyCodingVocabulary leaves normal text alone", () => {
  assert.equal(applyCodingVocabulary("kode saya error di halaman ini"), "kode saya error di halaman ini");
  assert.equal(applyCodingVocabulary("a b c d"), "a b c d");
});
