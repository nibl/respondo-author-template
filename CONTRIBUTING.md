# Contributing a response

To propose a direct response to a post recorded here, use the Respondo
response builder linked from that post. Submit the prefilled issue on GitHub;
Actions will validate it and open a pull request for you.

If you are submitting manually:

1. Fork this repository.
2. Add a JSON response record under `records/responses/`.
3. Set `originalPost` to the post this responds to and `responsePost` to your
   post. Include a plain-text excerpt of no more than 100 words.
4. Name the file `<id>.json`, matching its `id` value.
5. Open a pull request back to this repository.

The post author reviews and merges the pull request to approve the
relationship. The workflow never merges proposals. Do not copy the linked
posts or include material you are not permitted to share.

If proposal automation is unavailable, the repository owner must check that
GitHub Actions is allowed to create pull requests in the repository settings.
