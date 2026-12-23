# Vacancy link check

Vacancies have no page of their own. Each one links to the vacancy on the agency's own site, and agencies rarely remove a vacancy here once it is filled. The link check takes a vacancy offline when that page is gone.

## What it does

1. Requests the link of every published vacancy.
2. Requests the links that answered `404` or `410` two more times, a few minutes apart.
3. Unpublishes the vacancies whose link was gone all three times, and starts one production build.
4. Writes a report of what went offline and what it could not judge.

Only a `404` or `410` counts as gone. A link stays online when the site refuses the checker (`403`, `429`), fails (`5xx`, timeout, unknown domain) or redirects to another page. Those are listed in the report so they can be checked by hand.

An unpublished vacancy is a draft again. The agency still finds it in the CMS and can publish it again. DatoCMS removes an unpublished vacancy from the "Vacancies" field of its member, so the agency has to add it there again as well.

## Running it

```bash
npm run --silent check-vacancy-links > report.md
```

This is a dry run: it reports and changes nothing. Add `-- --unpublish` to take the dead vacancies offline. It reads `DATOCMS_API_TOKEN` from `.env` and takes a little over ten minutes.

The [Check vacancy links workflow](../.github/workflows/check-vacancy-links.yml) runs it with `--unpublish` on the first day of every month. It can also be started by hand from the Actions tab, as a dry run unless "unpublish" is ticked. The report is on the summary page of the workflow run.

The checking rules live in [`scripts/lib/link-check.ts`](../scripts/lib/link-check.ts).
