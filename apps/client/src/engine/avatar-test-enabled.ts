/** [TEST] Local appearance fixture, never enabled in shipped builds. */
export const localWastelandFixture = typeof window !== 'undefined' && import.meta.env.DEV &&
  ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
  new URLSearchParams(window.location.search).get('avatar-test') === '1';
