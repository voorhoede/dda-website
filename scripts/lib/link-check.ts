export type LinkVerdict = 'alive' | 'dead' | 'redirected' | 'unknown';

export type LinkResult = {
  verdict: LinkVerdict;
  /** What the last request returned: a status code, the redirect target, or the network error. */
  detail: string;
};

type Options = {
  /** How many times in a row a link must be gone before it counts as dead. */
  attempts?: number;
  /** Milliseconds between two attempts. */
  pauseBetweenAttempts?: number;
  /** Milliseconds between two requests to the same host. */
  pauseBetweenRequestsToHost?: number;
  onAttempt?: (attempt: number, urlCount: number) => void;
};

const goneStatuses = new Set([404, 410]);
const requestTimeout = 20_000;
const concurrentHosts = 10;
const userAgent = 'dda-vacancy-link-check (+https://dutchdigitalagencies.com)';

const wait = (milliseconds: number) =>
  milliseconds > 0
    ? new Promise((resolve) => setTimeout(resolve, milliseconds))
    : Promise.resolve();

const isWebUrl = (url: string) =>
  URL.canParse(url) && /^https?:$/.test(new URL(url).protocol);

/** A redirect that only changes protocol, `www.`, a trailing slash or the query still serves the same page. */
function isSamePage(requestedUrl: string, finalUrl: string) {
  const page = (url: string) => {
    const { host, pathname } = new URL(url);
    return host.replace(/^www\./, '') + pathname.replace(/\/$/, '');
  };
  return page(requestedUrl) === page(finalUrl);
}

async function probe(url: string): Promise<LinkResult> {
  if (!isWebUrl(url)) {
    return { verdict: 'unknown', detail: 'invalid URL' };
  }
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': userAgent },
      redirect: 'follow',
      signal: AbortSignal.timeout(requestTimeout),
    });
    await response.body?.cancel();

    if (goneStatuses.has(response.status)) {
      return { verdict: 'dead', detail: String(response.status) };
    }
    if (!response.ok) {
      return { verdict: 'unknown', detail: String(response.status) };
    }
    if (response.url && !isSamePage(url, response.url)) {
      return { verdict: 'redirected', detail: response.url };
    }
    return { verdict: 'alive', detail: String(response.status) };
  } catch (error) {
    const { cause, name } = error as Error & { cause?: { code?: string } };
    return { verdict: 'unknown', detail: cause?.code ?? name };
  }
}

/** Probes hosts side by side, but the URLs of one host one at a time, so no site gets a burst of requests. */
async function probeAll(urls: string[], pauseBetweenRequestsToHost: number) {
  const urlsByHost = new Map<string, string[]>();
  for (const url of urls) {
    const host = isWebUrl(url) ? new URL(url).host : '';
    urlsByHost.set(host, [...(urlsByHost.get(host) ?? []), url]);
  }

  const results = new Map<string, LinkResult>();
  const queue = [...urlsByHost.values()];
  const worker = async () => {
    for (let hostUrls = queue.shift(); hostUrls; hostUrls = queue.shift()) {
      for (const [index, url] of hostUrls.entries()) {
        if (index > 0) await wait(pauseBetweenRequestsToHost);
        results.set(url, await probe(url));
      }
    }
  };
  await Promise.all(Array.from({ length: concurrentHosts }, worker));

  return results;
}

/**
 * Checks which URLs still lead somewhere.
 *
 * A URL is only `dead` when it answered 404 or 410 on every attempt. Anything
 * that might be the site refusing the checker (403, 429, a server error, a
 * timeout) is `unknown`, and a page that redirects elsewhere is `redirected`.
 */
export async function checkLinks(
  urls: string[],
  {
    attempts = 3,
    pauseBetweenAttempts = 5 * 60_000,
    pauseBetweenRequestsToHost = 1_000,
    onAttempt,
  }: Options = {},
) {
  const results = new Map<string, LinkResult>();
  let candidates = [...new Set(urls)];

  for (let attempt = 1; attempt <= attempts && candidates.length > 0; attempt++) {
    if (attempt > 1) await wait(pauseBetweenAttempts);
    onAttempt?.(attempt, candidates.length);

    for (const [url, result] of await probeAll(candidates, pauseBetweenRequestsToHost)) {
      results.set(url, result);
    }
    candidates = candidates.filter((url) => results.get(url)?.verdict === 'dead');
  }

  return results;
}
