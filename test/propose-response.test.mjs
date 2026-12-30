import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  parseProposalBody,
  validateResponseProposal,
} from "../scripts/propose-response.mjs";

const originalPost = {
  url: "https://alice.example/posts/hello",
  title: "Hello from Alice",
  author: { name: "Alice", url: "https://alice.example/about" },
  contentType: "article",
};

function responseRecord(id = "bob-response") {
  return {
    schemaVersion: 1,
    id,
    type: "response",
    createdAt: "2026-12-30T12:00:00Z",
    updatedAt: "2026-12-30T12:00:00Z",
    originalPost: {
      ...originalPost,
      author: { ...originalPost.author },
    },
    responsePost: {
      url: "https://bob.example/posts/reply",
      title: "A response",
      author: { name: "Bob", url: "https://bob.example/about" },
      contentType: "blog",
      excerpt: "A short response.",
    },
  };
}

async function createRepository(t, records = [], { includePost = true } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "respondo-proposal-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const postsDirectory = path.join(root, "records", "posts");
  const responsesDirectory = path.join(root, "records", "responses");
  await mkdir(postsDirectory, { recursive: true });
  await mkdir(responsesDirectory, { recursive: true });
  if (includePost) {
    const postRecord = {
      schemaVersion: 1,
      id: "alice-original",
      type: "post",
      createdAt: "2026-12-30T12:00:00Z",
      updatedAt: "2026-12-30T12:00:00Z",
      post: originalPost,
    };
    await writeFile(
      path.join(postsDirectory, "alice-original.json"),
      JSON.stringify(postRecord),
    );
  }
  for (const record of records) {
    await writeFile(
      path.join(responsesDirectory, `${record.id}.json`),
      JSON.stringify(record),
    );
  }
  return root;
}

test("parses a response proposal from the marked issue body", () => {
  const record = { schemaVersion: 1, id: "a-response", type: "response" };
  const body =
    `<!-- respondo-response-proposal:v1 -->\n${JSON.stringify(record)}`;
  assert.deepEqual(parseProposalBody(body), record);
});

test("rejects issue bodies without the proposal marker or valid JSON", () => {
  assert.throws(() => parseProposalBody("untrusted issue text"), /does not contain/);
  assert.throws(
    () => parseProposalBody("<!-- respondo-response-proposal:v1 -->\nnot-json"),
    /not valid JSON/,
  );
});

test("validates proposals against repository ownership and existing relationships", async (t) => {
  const root = await createRepository(t);
  assert.equal(
    await validateResponseProposal(responseRecord(), root),
    path.join("records", "responses", "bob-response.json"),
  );

  const responseOnlyRoot = await createRepository(
    t,
    [responseRecord("existing-response")],
    { includePost: false },
  );
  const responseToKnownOriginal = responseRecord("new-response");
  responseToKnownOriginal.responsePost.url =
    "https://bob.example/posts/another-reply";
  assert.equal(
    await validateResponseProposal(responseToKnownOriginal, responseOnlyRoot),
    path.join("records", "responses", "new-response.json"),
  );

  const duplicateRoot = await createRepository(t, [
    responseRecord("already-recorded"),
  ]);
  await assert.rejects(
    validateResponseProposal(responseRecord("new-id"), duplicateRoot),
    /duplicate original and response URL pair/,
  );

  const wrongOriginal = responseRecord("wrong-original");
  wrongOriginal.originalPost.url = "https://elsewhere.example/post";
  await assert.rejects(
    validateResponseProposal(wrongOriginal, root),
    /not recorded in this repository/,
  );
});
