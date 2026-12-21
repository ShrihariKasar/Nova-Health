// Is this browser signed in to the hospital server? (the demo sign-in uses local- tokens and has no server). The same
// rule as opdApiMode in opdService.ts, without its api client, so pure modules and their tests can use it.
export const signedInToServer = (): boolean => {
  try {
    const token = localStorage.getItem('token');
    return !!token && !token.startsWith('local-');
  } catch {
    return false;
  }
};
