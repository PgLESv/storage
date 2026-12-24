// Creates an admin account, or resets the password of an existing one:
//   docker compose exec app node src/cli.ts alice
import { provision } from './lib/server/auth.ts';
const name = process.argv[2];
if (!name) { console.error('Uso: node src/cli.ts <nome da conta>'); process.exit(1); }
try { console.log(`Conta: ${name.toLowerCase()}\nSenha provisória: ${await provision(name, true, false)}\nTroque a senha no site, clicando no seu nome.`); }
catch (e) { console.error((e as Error).message); process.exit(1); }
