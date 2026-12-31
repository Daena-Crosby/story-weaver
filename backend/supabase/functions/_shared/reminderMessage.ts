// The reminder wording, shared by the push sender and the in-app banner. It never includes manuscript text.
export function reminderMessage(remaining: number) {
  const words = remaining.toLocaleString('en');
  return {
    title: 'Your story is waiting',
    body: remaining <= 200
      ? `You are only ${words} ${remaining === 1 ? 'word' : 'words'} away from today’s writing goal.`
      : `${words} words remain for today’s goal. A few lines will do to begin.`,
    url: '/library',
  };
}

/** Browser vendors' push services; the database enforces the same rule. */
export const isPushEndpoint = (endpoint: string) =>
  endpoint.length <= 2000 && /^https:\/\/([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)(:443)?\//.test(endpoint);
