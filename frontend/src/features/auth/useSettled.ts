import { useEffect, useState } from 'react';

/** Gives the SDK time to exchange the code in the address before deciding there is no session. */
export function useSettled(ms: number) {
  const [settled, setSettled] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setSettled(true), ms); return () => clearTimeout(timer); }, [ms]);
  return settled;
}
