import { defineConfig } from 'vite'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { studyApiPlugin } from './server/study-api.mjs'
import { openBciProductionCompatibility } from './build/openbci-production-compatibility.mjs'

function serveGameModels() {
  const modelsDir = path.resolve(__dirname, 'game/models')

  const handler = (req, res, next) => {
    const pathname = decodeURIComponent((req.url ?? '/').split('?')[0])
    const relativePath = pathname.replace(/^\/models\//, '').replace(/^\//, '')
    if (!relativePath) {
      next()
      return
    }

    const filePath = path.resolve(modelsDir, relativePath)
    const relativeToModels = path.relative(modelsDir, filePath)
    if (relativeToModels.startsWith('..') || path.isAbsolute(relativeToModels)) {
      next()
      return
    }

    fs.stat(filePath, (error, stat) => {
      if (error || !stat.isFile()) {
        next()
        return
      }

      res.statusCode = 200
      const contentType = filePath.toLowerCase().endsWith('.png')
        ? 'image/png'
        : 'model/gltf-binary';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', stat.size)
      fs.createReadStream(filePath).pipe(res)
    })
  }

  return {
    name: 'serve-game-models',
    configureServer(server) {
      server.middlewares.use('/models', handler)
    },
    configurePreviewServer(server) {
      server.middlewares.use('/models', handler)
    },
  }
}


function figmaAssetResolver() {
  return {
    name: 'figma-asset-resolver',
    resolveId(id) {
      if (id.startsWith('figma:asset/')) {
        const filename = id.replace('figma:asset/', '')
        return path.resolve(__dirname, 'src/assets', filename)
      }
    },
  }
}

// Embedded so every saved classroom run names the exact source it was built from.
function buildInfo() {
  try {
    const git = (args: string[]) => execFileSync('git', args, { cwd: __dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim()
    return { commit: git(['rev-parse', 'HEAD']), dirty: git(['status', '--porcelain', '--untracked-files=no']).length > 0, source: 'git-at-build' }
  } catch {
    return { commit: 'unknown', dirty: null, source: 'git-unavailable' }
  }
}

export default defineConfig({
  define: { __EMG_BUILD__: JSON.stringify(buildInfo()) },
  plugins: [
    studyApiPlugin(path.resolve(__dirname, 'data')),
    serveGameModels(),
    figmaAssetResolver(),
    // The React and Tailwind plugins are both required for Make, even if
    // Tailwind is not being actively used – do not remove them
    react(),
    tailwindcss(),
    openBciProductionCompatibility(),
  ],
  resolve: {
    alias: {
      // Alias @ to the src directory
      '@': path.resolve(__dirname, './src'),
    },
  },

  // File types to support raw imports. Never add .css, .tsx, or .ts files to this.
  assetsInclude: ['**/*.svg', '**/*.csv'],
})
