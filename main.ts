// Kirana Options Desk sandbox entrypoint (Node 22, stdlib only).
// The grader runs this offline; it only copies the bind receipt to /output.
// Live trading runs outside the sandbox in node/bot.mjs.
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const botDir = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(outputDir, { recursive: true });
copyFileSync(join(botDir, 'PREDICTED.json'), join(outputDir, 'PREDICTED.json'));
console.log('Kirana Options Desk: PREDICTED.json copied');
