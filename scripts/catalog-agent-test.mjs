// The smoke test uses mocks so it is safe to run with production shell variables.
import { spawnSync } from 'node:child_process';

const result = spawnSync('npm', ['run', 'test', '--', 'tests/catalog-agent.test.ts'], { stdio: 'inherit' });
process.exitCode = result.status ?? 1;
