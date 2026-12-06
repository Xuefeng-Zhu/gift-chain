import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { renderImage } from './netlify/server/keepsake.ts'
import { injectSocial, siteDescription, siteTitle, socialTags } from './src/social.ts'

const proxy = {
  '/api': { target: `http://127.0.0.1:${process.env.GIFT_CHAIN_PORT ?? 8787}`, ws: true },
}

export default defineConfig({
  plugins: [react(), {
    name: 'gift-chain-social-card',
    apply: 'build',
    transformIndexHtml(html) {
      const envOrigin = process.env.DEPLOY_PRIME_URL || process.env.URL
      const origin = envOrigin && !envOrigin.includes('site-name') ? envOrigin : 'https://gift-chain-unwrapped.netlify.app'
      const image = origin ? new URL('/gift-chain-og.png', origin).href : '/gift-chain-og.png'
      return injectSocial(html, socialTags(siteTitle, siteDescription, image))
    },
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'gift-chain-og.png', source: await renderImage() })
    },
  }],
  server: { proxy },
  preview: { proxy },
})
