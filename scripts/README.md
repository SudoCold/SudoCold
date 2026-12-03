# Language card

`update-languages.mjs` discovers every language returned by GitHub's repository languages API for SudoCold's public, owned, non-fork repositories. Archived repositories are included. The profile repository is excluded so the generator does not count its own code. Private repositories are never included.

The horizontal bar graph ranks languages by total code bytes across these repositories, including secondary languages. Each percentage is that language's bytes divided by the combined bytes of all detected languages. Bar lengths share the same 0–100% scale. These are code-volume statistics, not time spent or proficiency scores. GitHub's language detection determines which files count. There is no top-language limit: every detected language gets a bar, with separate desktop and mobile SVG layouts and a text alternative in the profile README.

The **Update language card** action runs every six hours (at minute 23), on changes to its inputs, or manually from the Actions tab. A new repository with committed, detectable source files appears after GitHub processes its languages and the next successful refresh runs. Scheduled jobs can be delayed by GitHub, and GitHub disables scheduled workflows after 60 days without repository activity; re-enable the workflow from Actions if needed.

The workflow uses its built-in `GITHUB_TOKEN` with `contents: write`; no personal access token or additional secrets are required. Failed API requests abort the update so a partial language list is never published. The bot commits only when the card or text list changes.

To run locally with Node.js 24 or later:

```sh
node --test scripts/update-languages.test.mjs
node scripts/update-languages.mjs
```

Set `GITHUB_TOKEN` for a higher API rate limit. Do not commit tokens.
