# Your Respondo repository

This repository holds public metadata and direct-response records for your
posts. It does not host copies of your posts.

## Get started

1. Replace this README title and author details with your own.
2. Add one JSON file per original post under `records/posts/`.
3. Ask a Respondo maintainer to register this public repository by opening a
   pull request to `nibl/respondo` that adds `owner/repository` to
   [`registry.json`](https://github.com/nibl/respondo/blob/main/registry.json).
4. Review response proposals submitted as pull requests to this repository.
   Merging a response record approves the relationship.

You can add a file using GitHub's **Add file → Create new file** menu. For
example, enter `records/posts/my-post.json` as the filename. The folders are
created when you add a file; the README files here keep the locations visible
until then.

## Add a post

Copy [`examples/original-post.json`](examples/original-post.json) and update
the URL, title, author, content type, ID, and timestamps. The filename must be
the record ID followed by `.json`.

## Respond to a post

The response record belongs in the **original post author's repository**,
under `records/responses/`. A responder can fork this repository, add a
response record, and open a pull request back here. Copy
[`examples/direct-response.json`](examples/direct-response.json) as a starting
point. Use the original author's details in `originalPost`, and the responder's
details and a 1–100-word plain-text excerpt in `responsePost`.

Only records merged to this repository's default branch are eligible for
indexing. Pending pull requests are public on GitHub but are not yet shown by
Respondo.

## Validate

The GitHub Actions check validates records on pushes and pull requests. It
uses the current validator from the public
[`nibl/respondo`](https://github.com/nibl/respondo) repository. You can also
clone Respondo and run:

```sh
npm run validate -- /path/to/this/repository/records
```
