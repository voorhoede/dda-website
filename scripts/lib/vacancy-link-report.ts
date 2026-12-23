import type { LinkResult, LinkVerdict } from './link-check';

export type CheckedVacancy = LinkResult & {
  id: string;
  title: string;
  url: string;
  /** Name of the member the vacancy is linked from, empty when there is none. */
  company: string;
  editUrl: string;
};

type Outcome = {
  /** Whether the dead vacancies were unpublished, or only listed. */
  unpublished: boolean;
  failedToUnpublish?: CheckedVacancy[];
};

const cell = (text: string) => text.replaceAll('|', '\\|').replace(/\s+/g, ' ').trim();

function table(vacancies: CheckedVacancy[], detailHeading: string) {
  const rows = [...vacancies]
    .sort((a, b) => a.company.localeCompare(b.company) || a.title.localeCompare(b.title))
    .map(({ company, title, editUrl, url, detail }) =>
      `| ${cell(company) || '(geen bureau gekoppeld)'} | [${cell(title)}](${editUrl}) | ${cell(url)} | ${cell(detail)} |`);
  return [
    `| Bureau | Vacature | Link | ${detailHeading} |`,
    '| --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

/** Renders the outcome of a link check as a Markdown report for the DDA, in Dutch. */
export function renderReport(
  vacancies: CheckedVacancy[],
  { unpublished, failedToUnpublish = [] }: Outcome,
) {
  const withVerdict = (verdict: LinkVerdict) =>
    vacancies.filter((vacancy) => vacancy.verdict === verdict);
  const dead = withVerdict('dead').filter((vacancy) => !failedToUnpublish.includes(vacancy));
  const redirected = withVerdict('redirected');
  const unknown = withVerdict('unknown');
  const deadLabel = unpublished ? 'Offline gehaald' : 'Zou offline gaan';

  const sections = [
    `# Linkcheck vacatures${unpublished ? '' : ' (proefrun, er is niets gewijzigd)'}`,
    `${vacancies.length} gepubliceerde vacatures gecontroleerd op ${new Date().toISOString().slice(0, 10)}.`,
    [
      '| Resultaat | Aantal |',
      '| --- | --- |',
      `| ${deadLabel}: de link gaf drie keer een 404 of 410 | ${dead.length} |`,
      `| Blijft online: de link stuurt door naar een andere pagina | ${redirected.length} |`,
      `| Blijft online: de link kon niet gecontroleerd worden | ${unknown.length} |`,
      `| Werkt | ${withVerdict('alive').length} |`,
    ].join('\n'),
  ];
  if (failedToUnpublish.length > 0) {
    sections.push(
      `## Offline halen mislukt (${failedToUnpublish.length})`,
      table(failedToUnpublish, 'Antwoord'),
    );
  }
  if (dead.length > 0) {
    sections.push(`## ${deadLabel} (${dead.length})`, table(dead, 'Antwoord'));
  }
  if (redirected.length > 0) {
    sections.push(
      `## Stuurt door naar een andere pagina (${redirected.length})`,
      'Vaak is dit de vacature-overzichtspagina van het bureau en is de vacature ingevuld. Deze vacatures blijven online.',
      table(redirected, 'Komt uit op'),
    );
  }
  if (unknown.length > 0) {
    sections.push(
      `## Kon niet gecontroleerd worden (${unknown.length})`,
      'De site van het bureau weigerde de controle of was onbereikbaar. Deze vacatures blijven online.',
      table(unknown, 'Antwoord'),
    );
  }
  return sections.join('\n\n');
}
