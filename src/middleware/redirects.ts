import { defineMiddleware } from 'astro:middleware';
import { setCacheControl } from '@lib/cache-control';
import { createRedirectMatcher } from '@lib/routing/redirects';
import rules from '@lib/routing/redirects.json';

const findRedirect = createRedirectMatcher(rules);

/**
 * Applies the DatoCMS redirect rules to requests that reach the worker and have no page.
 *
 * Constraint: the _redirects file handles all other paths, but Cloudflare skips it for the
 * paths in _routes.json that go to the worker (such as /leden/*). Without this middleware,
 * a redirect for a renamed member or publication slug returns a 404.
 */
export const redirects = defineMiddleware(async ({ request, redirect, locals }, next) => {
  const response = await next();
  if (response.status !== 404) return response;

  const target = findRedirect(new URL(request.url).pathname);
  if (!target) return response;

  const redirectResponse = redirect(target.url, target.status);
  if (!locals.isPreview) setCacheControl(redirectResponse, 0, 3600);
  return redirectResponse;
});
