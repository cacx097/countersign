import { existsSync, readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

// Local-only builds do not ship the auth screens or SDK.
export default defineConfig({
  build: { license: { fileName: 'licenses.txt' } },
  plugins: [{
    name: 'font-notices',
    generateBundle() {
      for (const font of ['dm-sans', 'source-serif-4']) {
        this.emitFile({ type: 'asset', fileName: font + '-license.txt',
          source: readFileSync('node_modules/@fontsource-variable/' + font + '/LICENSE', 'utf8') })
      }
    },
  }],
  define: {
    'import.meta.env.AMPLIFY_CONFIGURED': JSON.stringify(existsSync('amplify_outputs.json')),
  },
})
