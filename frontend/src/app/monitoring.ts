// Error monitoring is loaded only when a DSN is configured. No request bodies, breadcrumbs from the
// editor, or user-entered text are sent.
import type * as SentryModule from '@sentry/react';

const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
let sentry: Promise<typeof SentryModule> | null = null;

export function initMonitoring() {
  if (!dsn) return;
  sentry = import('@sentry/react').then((Sentry) => {
    Sentry.init({
      dsn,
      environment: import.meta.env.MODE,
      // The SDK collects bodies, headers and variables by default; manuscripts must never leave with a report.
      dataCollection: {
        userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false,
        databaseQueryData: false, stackFrameVariables: false, genAI: { inputs: false, outputs: false },
      },
      tracesSampleRate: 0.1,
      beforeBreadcrumb: (crumb) => (crumb.category === 'console' || crumb.category?.startsWith('ui.') ? null : crumb),
      beforeSend: (event) => {
        if (event.request) { delete event.request.data; delete event.request.query_string; event.request.url = event.request.url?.split(/[?#]/)[0]; }
        return event;
      },
    });
    return Sentry;
  });
}

export function reportError(error: unknown, componentStack?: string) {
  if (sentry) void sentry.then((Sentry) => Sentry.captureException(error, { extra: { componentStack } }));
  else console.error(error);
}
