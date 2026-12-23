import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkLinks } from './link-check';

type Answer = number | { redirectTo: string } | Error;

const noPauses = { pauseBetweenAttempts: 0, pauseBetweenRequestsToHost: 0 };

/** Answers each request to a URL with the next entry of its list, repeating the last one. */
const stubSites = (sites: Record<string, Answer[]>) => {
  const requestCounts = new Map<string, number>();
  const fetchMock = vi.fn(async (url: string) => {
    const count = requestCounts.get(url) ?? 0;
    requestCounts.set(url, count + 1);
    const answers = sites[url];
    const answer = answers[Math.min(count, answers.length - 1)];

    if (answer instanceof Error) throw answer;
    const response = new Response(null, { status: typeof answer === 'number' ? answer : 200 });
    Object.defineProperty(response, 'url', {
      value: typeof answer === 'number' ? url : answer.redirectTo,
    });
    return response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const check = async (url: string, answers: Answer[]) => {
  const fetchMock = stubSites({ [url]: answers });
  const results = await checkLinks([url], noPauses);
  return { result: results.get(url), requests: fetchMock.mock.calls.length };
};

describe('checkLinks', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should call a link dead when it is gone on all three attempts', async () => {
    const { result, requests } = await check('https://agency.example/job', [404, 404, 404]);

    expect(result).toEqual({ verdict: 'dead', detail: '404' });
    expect(requests).toBe(3);
  });

  it('should treat 410 Gone like 404', async () => {
    const { result } = await check('https://agency.example/job', [410]);

    expect(result?.verdict).toBe('dead');
  });

  it('should keep a link that comes back on a later attempt', async () => {
    const { result } = await check('https://agency.example/job', [404, 404, 200]);

    expect(result).toEqual({ verdict: 'alive', detail: '200' });
  });

  it('should not call a link dead when a later attempt is blocked', async () => {
    const { result } = await check('https://agency.example/job', [404, 429]);

    expect(result).toEqual({ verdict: 'unknown', detail: '429' });
  });

  it.each([403, 429, 500, 503])(
    'should not call a link dead when the site answers %i, which may only be the checker being refused',
    async (status) => {
      const { result, requests } = await check('https://agency.example/job', [status]);

      expect(result).toEqual({ verdict: 'unknown', detail: String(status) });
      expect(requests).toBe(1);
    },
  );

  it('should not call a link dead when the request fails', async () => {
    const dnsFailure = Object.assign(new TypeError('fetch failed'), {
      cause: { code: 'ENOTFOUND' },
    });
    const { result } = await check('https://agency.example/job', [dnsFailure]);

    expect(result).toEqual({ verdict: 'unknown', detail: 'ENOTFOUND' });
  });

  it('should report a link that redirects to another page instead of calling it alive', async () => {
    const { result } = await check('https://agency.example/jobs/designer', [
      { redirectTo: 'https://agency.example/jobs' },
    ]);

    expect(result).toEqual({ verdict: 'redirected', detail: 'https://agency.example/jobs' });
  });

  it('should call a link alive when the redirect only normalizes the URL', async () => {
    const { result } = await check('http://agency.example/jobs/designer', [
      { redirectTo: 'https://www.agency.example/jobs/designer/?utm_source=dda' },
    ]);

    expect(result?.verdict).toBe('alive');
  });

  it('should not request something that is not a web URL', async () => {
    const { result, requests } = await check('mailto:jobs@agency.example', [200]);

    expect(result).toEqual({ verdict: 'unknown', detail: 'invalid URL' });
    expect(requests).toBe(0);
  });

  it('should request a URL once per attempt when it is listed more than once', async () => {
    const fetchMock = stubSites({ 'https://agency.example/job': [200] });

    await checkLinks(['https://agency.example/job', 'https://agency.example/job'], noPauses);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('should never send two requests to the same host at once', async () => {
    let openRequests = 0;
    let mostOpenRequests = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      mostOpenRequests = Math.max(mostOpenRequests, ++openRequests);
      await new Promise((resolve) => setTimeout(resolve, 5));
      openRequests--;
      return new Response(null, { status: 200 });
    }));

    await checkLinks(
      ['https://agency.example/a', 'https://agency.example/b', 'https://agency.example/c'],
      noPauses,
    );

    expect(mostOpenRequests).toBe(1);
  });
});
