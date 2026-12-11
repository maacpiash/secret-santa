// `bun test` lands here (bunfig.toml): it can't run our tests itself, as they need workerd, so this
// runs them with Vitest (`bun run test`) and passes or fails with them. Plain JS, so `tsc` (which has
// no Bun types) skips it; vitest.config.ts leaves this folder out.
import { expect, test } from 'bun:test'

test(
	'the whole suite, in workerd (Vitest)',
	() => {
		const run = Bun.spawnSync(['bun', 'run', 'test', '--run'], {
			cwd: `${import.meta.dir}/../..`,
			stdio: ['inherit', 'inherit', 'inherit'],
		})
		expect(run.exitCode).toBe(0)
	},
	10 * 60_000
)
