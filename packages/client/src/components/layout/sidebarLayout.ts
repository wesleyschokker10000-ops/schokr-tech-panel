export function hasSidebar(pathname: string) {
  return /^\/(server\/|team(?:\/|$)|billing(?:\/|$)|admin(?:\/|$))/.test(pathname);
}
