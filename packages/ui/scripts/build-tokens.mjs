// Escribe src/tokens/tokens.css desde tokens.ts. Node 24 lee TypeScript sin compilar.
import { writeFileSync } from 'node:fs';
import { URL } from 'node:url';
import { tokensToCss } from '../src/tokens/tokens.ts';

writeFileSync(new URL('../src/tokens/tokens.css', import.meta.url), tokensToCss());
