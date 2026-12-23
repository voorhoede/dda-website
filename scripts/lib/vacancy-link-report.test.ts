import { describe, expect, it } from 'vitest';
import { renderReport, type CheckedVacancy } from './vacancy-link-report';

const vacancy = (overrides: Partial<CheckedVacancy>): CheckedVacancy => ({
  id: 'vacancy-id',
  title: 'Designer',
  url: 'https://agency.example/jobs/designer',
  company: 'Agency',
  editUrl: 'https://cms.example/items/vacancy-id/edit',
  verdict: 'alive',
  detail: '200',
  ...overrides,
});

describe('renderReport', () => {
  it('should count the vacancies per outcome', () => {
    const report = renderReport([
      vacancy({ verdict: 'dead', detail: '404' }),
      vacancy({ verdict: 'dead', detail: '410' }),
      vacancy({ verdict: 'redirected', detail: 'https://agency.example/jobs' }),
      vacancy({ verdict: 'unknown', detail: '403' }),
      vacancy({}),
    ], { unpublished: false });

    expect(report).toContain('5 gepubliceerde vacatures gecontroleerd');
    expect(report).toContain('| Zou offline gaan: de link gaf drie keer een 404 of 410 | 2 |');
    expect(report).toContain('| Blijft online: de link stuurt door naar een andere pagina | 1 |');
    expect(report).toContain('| Blijft online: de link kon niet gecontroleerd worden | 1 |');
    expect(report).toContain('| Werkt | 1 |');
  });

  it('should say that a dry run changed nothing', () => {
    const report = renderReport([vacancy({ verdict: 'dead' })], { unpublished: false });

    expect(report).toContain('proefrun, er is niets gewijzigd');
    expect(report).toContain('## Zou offline gaan (1)');
    expect(report).not.toContain('Offline gehaald');
  });

  it('should list a dead vacancy with its agency, CMS link, URL and answer', () => {
    const report = renderReport([vacancy({ verdict: 'dead', detail: '404' })], { unpublished: true });

    expect(report).toContain('## Offline gehaald (1)');
    expect(report).toContain(
      '| Agency | [Designer](https://cms.example/items/vacancy-id/edit) | https://agency.example/jobs/designer | 404 |',
    );
  });

  it('should list a vacancy that could not be unpublished apart from the ones that were', () => {
    const failed = vacancy({ title: 'Developer', verdict: 'dead', detail: '404' });
    const report = renderReport(
      [failed, vacancy({ verdict: 'dead', detail: '404' })],
      { unpublished: true, failedToUnpublish: [failed] },
    );

    expect(report).toContain('## Offline halen mislukt (1)');
    expect(report).toContain('## Offline gehaald (1)');
  });

  it('should keep a title with a pipe inside its table cell', () => {
    const report = renderReport(
      [vacancy({ title: 'Projectmanager | Studio', verdict: 'dead' })],
      { unpublished: false },
    );

    expect(report).toContain('[Projectmanager \\| Studio]');
  });

  it('should name a vacancy that no member links to', () => {
    const report = renderReport([vacancy({ company: '', verdict: 'dead' })], { unpublished: false });

    expect(report).toContain('| (geen bureau gekoppeld) |');
  });

  it('should leave out the sections that have no vacancies', () => {
    const report = renderReport([vacancy({})], { unpublished: false });

    expect(report).not.toContain('## ');
  });
});
