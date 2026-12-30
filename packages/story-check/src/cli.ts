import { run } from './run';

// npm runs scripts from the repository root: folders are meant from where the command was typed.
const cwd = process.env.INIT_CWD ?? process.cwd();

process.exitCode = run(process.argv.slice(2), cwd, (line) => console.log(line));
