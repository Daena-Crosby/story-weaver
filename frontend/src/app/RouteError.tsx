import { useEffect } from 'react';
import { useRouteError } from 'react-router';
import { ErrorState } from '../components/ui';
import { reportError } from './monitoring';

/** The router catches errors on pages outside the app shells; they must be reported too. */
export function RouteError() {
  const error = useRouteError();
  useEffect(() => { reportError(error); }, [error]);
  return <ErrorState error={error} onRetry={() => window.location.reload()} />;
}
