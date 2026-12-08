import { defineMiddleware } from 'astro:middleware';
import { resolveLocaleRedirectPath } from './middleware-locale';

export const onRequest = defineMiddleware(async (context, next) => {
  const { url, request, redirect } = context;
  const targetPath = resolveLocaleRedirectPath(url, request);
  if (targetPath !== null) {
    return redirect(targetPath, 302);
  }
  return next();
});
