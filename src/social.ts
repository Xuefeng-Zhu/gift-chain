export const siteTitle = 'Gift Chain · A little good goes around'
export const siteDescription = 'Start a Gift Chain, grant a wish, and watch a little kindness go around.'

export function publicArtworkText(value: string) {
  return value.replace(/(?:#rejoin=)?[a-f0-9]{64}/gi, '[redacted]')
}

export function escapeMarkup(value: string) {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu, '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]!)
}

export function socialTags(title: string, description: string, image: string) {
  const fields = [['og:type', 'website'], ['og:title', title], ['og:description', description], ['og:image', image],
    ['og:image:width', '1200'], ['og:image:height', '630'],
    ['twitter:card', 'summary_large_image'], ['twitter:title', title], ['twitter:description', description], ['twitter:image', image]]
  return [
    `<title>${escapeMarkup(title)}</title>`,
    `<meta name="description" content="${escapeMarkup(description)}" />`,
    ...fields.map(([key, value]) => `<meta ${key.startsWith('og:') ? 'property' : 'name'}="${key}" content="${escapeMarkup(value)}" />`),
  ].join('\n    ')
}

export function injectSocial(html: string, tags: string) {
  // A callback keeps user strings like "$&" literal in the replacement.
  return html.replace(/<!-- social:start -->[\s\S]*?<!-- social:end -->/, () => `<!-- social:start -->\n    ${tags}\n    <!-- social:end -->`)
}
