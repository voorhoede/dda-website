/**
 * Takes vacancies offline when the page they link to on the agency's site is gone.
 *
 * Prints a Markdown report to stdout and progress to stderr. It only reports,
 * unless it is run with `--unpublish`.
 */
import { buildClient } from '@datocms/cma-client-node';
import { datocmsEnvironment } from '../datocms-environment';
import { checkLinks } from './lib/link-check';
import { renderReport, type CheckedVacancy } from './lib/vacancy-link-report';

if (!process.env.DATOCMS_API_TOKEN) {
  throw new Error('DATOCMS_API_TOKEN is not set');
}

const shouldUnpublish = process.argv.includes('--unpublish');
const client = buildClient({
  apiToken: process.env.DATOCMS_API_TOKEN,
  environment: datocmsEnvironment,
});

type Vacancy = Omit<CheckedVacancy, 'verdict' | 'detail'>;

/** The CMS returns a localized field as one value per locale, and the site has a single locale. */
const localizedText = (value: unknown) =>
  typeof value === 'string' ? value : String(Object.values(value ?? {})[0] ?? '');

async function fetchPublishedVacancies() {
  const { internal_domain: adminDomain } = await client.site.find();

  const companyByVacancyId = new Map<string, string>();
  for await (const member of client.items.listPagedIterator({
    filter: { type: 'member' },
    version: 'published',
  })) {
    for (const vacancyId of (member.vacancies ?? []) as string[]) {
      companyByVacancyId.set(vacancyId, localizedText(member.name));
    }
  }

  const vacancies: Vacancy[] = [];
  for await (const item of client.items.listPagedIterator({
    filter: { type: 'vacancy' },
    version: 'published',
  })) {
    if (item.meta.status === 'draft') continue;
    vacancies.push({
      id: item.id,
      title: localizedText(item.title),
      url: localizedText(item.url).trim(),
      company: companyByVacancyId.get(item.id) ?? '',
      editUrl: `https://${adminDomain}/editor/item_types/${item.item_type.id}/items/${item.id}/edit`,
    });
  }
  return vacancies;
}

async function unpublish(vacancies: CheckedVacancy[]) {
  const failed: CheckedVacancy[] = [];
  for (const vacancy of vacancies) {
    try {
      await client.items.unpublish(vacancy.id);
      // logged one by one, so there is a record even when the run stops halfway
      console.error(`Unpublished ${vacancy.id} (${vacancy.url})`);
    } catch (error) {
      console.error(`Could not unpublish vacancy ${vacancy.id}`, error);
      failed.push(vacancy);
    }
  }
  return failed;
}

/**
 * The CMS webhook only rebuilds the site when a vacancy is created or deleted,
 * and the home page and the list filters read vacancies at build time.
 */
async function rebuildProductionSite() {
  const triggers = await client.buildTriggers.list();
  const production = triggers.find((trigger) => {
    const payload = trigger.adapter_settings?.payload as { branch?: string } | undefined;
    return payload?.branch === 'main';
  });
  if (!production) {
    throw new Error('No DatoCMS build trigger found for branch \'main\'');
  }
  await client.buildTriggers.trigger(production.id);
}

async function checkVacancyLinks() {
  const vacancies = await fetchPublishedVacancies();
  console.error(`Found ${vacancies.length} published vacancies`);

  const results = await checkLinks(
    vacancies.map((vacancy) => vacancy.url),
    { onAttempt: (attempt, urlCount) => console.error(`Attempt ${attempt}: checking ${urlCount} links`) },
  );
  const checked = vacancies.map((vacancy) => ({ ...vacancy, ...results.get(vacancy.url)! }));
  const dead = checked.filter((vacancy) => vacancy.verdict === 'dead');

  let failedToUnpublish: CheckedVacancy[] = [];
  if (shouldUnpublish && dead.length > 0) {
    failedToUnpublish = await unpublish(dead);
    console.error(`Unpublished ${dead.length - failedToUnpublish.length} vacancies`);
    if (failedToUnpublish.length < dead.length) {
      await rebuildProductionSite();
      console.error('Triggered a production build');
    }
  }

  console.log(renderReport(checked, { unpublished: shouldUnpublish, failedToUnpublish }));
  if (failedToUnpublish.length > 0) {
    process.exitCode = 1;
  }
}

checkVacancyLinks();
