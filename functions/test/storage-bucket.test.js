"use strict";

// اختبارات اختيار باكت التخزين (#85 شريحة 1) — بيئات وهمية بالكامل.
// الهدف: نفس الكود على مشروع تجربة لا يلمس باكت الإنتاج أبدًا،
// والإنتاج يفضل يختار باكته الصح.

const test = require("node:test");
const assert = require("node:assert");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { resolveStorageBucket } = require("../storage-bucket");

test("production deploy env resolves the production bucket", () => {
  const env = {
    FIREBASE_CONFIG: JSON.stringify({
      projectId: "sugar-kids-tracker",
      storageBucket: "sugar-kids-tracker.firebasestorage.app",
    }),
    GCLOUD_PROJECT: "sugar-kids-tracker",
  };
  assert.equal(
    resolveStorageBucket(env),
    "sugar-kids-tracker.firebasestorage.app"
  );
});

test("staging deploy env resolves the staging bucket, never production", () => {
  const env = {
    FIREBASE_CONFIG: JSON.stringify({
      projectId: "aseel-staging",
      storageBucket: "aseel-staging.firebasestorage.app",
    }),
    GCLOUD_PROJECT: "aseel-staging",
  };
  const bucket = resolveStorageBucket(env);
  assert.equal(bucket, "aseel-staging.firebasestorage.app");
  assert.ok(!bucket.includes("sugar-kids-tracker"));
});

test("explicit STORAGE_BUCKET wins over project config", () => {
  const env = {
    STORAGE_BUCKET: "dummy-explicit-bucket",
    FIREBASE_CONFIG: JSON.stringify({ storageBucket: "other-bucket" }),
    GCLOUD_PROJECT: "dummy-project",
  };
  assert.equal(resolveStorageBucket(env), "dummy-explicit-bucket");
});

test("falls back to deriving from the current project id", () => {
  assert.equal(
    resolveStorageBucket({ GCLOUD_PROJECT: "aseel-staging" }),
    "aseel-staging.firebasestorage.app"
  );
  assert.equal(
    resolveStorageBucket({ GOOGLE_CLOUD_PROJECT: "dummy-project" }),
    "dummy-project.firebasestorage.app"
  );
});

test("malformed FIREBASE_CONFIG does not crash; project fallback applies", () => {
  const env = { FIREBASE_CONFIG: "{not json", GCLOUD_PROJECT: "aseel-staging" };
  assert.equal(resolveStorageBucket(env), "aseel-staging.firebasestorage.app");
});

test("no source at all: clear error instead of guessing another project", () => {
  assert.throws(() => resolveStorageBucket({}), /storage bucket unknown/);
  assert.throws(
    () => resolveStorageBucket({ STORAGE_BUCKET: "  ", FIREBASE_CONFIG: "{}" }),
    /storage bucket unknown/
  );
});

test("functions code carries no hardcoded production bucket name", () => {
  for (const file of ["index.js", "storage-bucket.js", "delete-child.js",
                      "delete-account.js", "delete-doctor-account.js"]) {
    const src = readFileSync(join(__dirname, "..", file), "utf8");
    assert.ok(
      !src.includes("sugar-kids-tracker.firebasestorage.app"),
      `${file} must not hardcode the production bucket`
    );
  }
  const index = readFileSync(join(__dirname, "..", "index.js"), "utf8");
  assert.match(index, /resolveStorageBucket\(\)/);
});
