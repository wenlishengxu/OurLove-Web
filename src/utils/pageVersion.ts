export function readPageVersion(value: unknown) {
  if (!value || typeof value !== 'object' || !('version' in value)) return ''
  return typeof value.version === 'string' &&
    /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(value.version)
    ? value.version
    : ''
}

export function freshPageUrl(href: string, version: string, now = Date.now()) {
  const url = new URL(href)
  // Change the document URL while retaining the current Hash route and other parameters.
  url.searchParams.set('v', `${version || 'refresh'}-${now.toString(36)}`)
  return url.href
}
