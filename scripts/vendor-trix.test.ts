/// <reference types="vite/client" />
// The Trix the editor page serves (public/vendor/trix/, not in git) is exactly the version
// package.json pins: `bun install` copies it there (scripts/vendor-trix.ts). Vite reads both files
// as text when it builds the test, so this runs in workerd like the other tests.
import { describe, expect, it } from 'vitest'
import served from '../public/vendor/trix/trix.umd.min.js?raw'
import servedLicense from '../public/vendor/trix/LICENSE?raw'
import packaged from '../node_modules/trix/dist/trix.umd.min.js?raw'
import packagedLicense from '../node_modules/trix/LICENSE?raw'
import pkg from '../package.json'

describe('the vendored Trix', () => {
  it('is the pinned version, byte for byte', () => {
    expect(pkg.devDependencies.trix).toMatch(/^\d+\.\d+\.\d+$/) // exact, so an install can't move it
    expect(served).toContain(`Trix ${pkg.devDependencies.trix}`)
    expect(served === packaged, 'run `bun install`, or `bun run vendor:trix`').toBe(true)
    expect(servedLicense).toBe(packagedLicense)
  })
})
